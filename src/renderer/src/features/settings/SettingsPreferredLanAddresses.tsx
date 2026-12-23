import {
  type IncomingDeviceConnection,
  MAX_PREFERRED_LAN_ADDRESSES,
  type MobileConnectedDevice,
  preferredLanAddressKey,
  type RemoteNetworkRouteState,
} from "@openbot/contracts/ipc";
import {
  Button,
  Dialog,
  Field,
  IconButton,
  Input,
  MonitorSmartphone,
  Plus,
  Server,
  SettingsSection,
  SwitchField,
  Text,
  Trash2,
} from "@openbot/ui";
import { useText } from "@openbot/ui/text";
import { createEffect, createSignal, createStore, For, reconcile, Show } from "solid-js";

interface SettingsPreferredLanAddressesProps {
  serverId?: string | undefined;
  remote?: boolean | undefined;
  remoteReconnectNote?: string | undefined;
  load: () => Promise<RemoteNetworkRouteState>;
  devices: readonly MobileConnectedDevice[];
  save: (addresses: string[], only: boolean) => Promise<RemoteNetworkRouteState>;
}

interface LanSettings {
  addresses: string[];
  only: boolean;
}

export function SettingsPreferredLanAddresses(props: SettingsPreferredLanAddressesProps) {
  const { t, errorMessage } = useText();
  const [live, setLive] = createStore<{ connections: IncomingDeviceConnection[] }>({ connections: [] });
  const [form, setForm] = createStore<{
    saved: LanSettings | null;
    draft: LanSettings;
    saving: boolean;
    error: string | null;
  }>({ saved: null, draft: { addresses: [], only: false }, saving: false, error: null });
  const [refreshFailed, setRefreshFailed] = createSignal(false);
  const [retry, setRetry] = createSignal(0);
  const [adding, setAdding] = createSignal(false);
  let lastFailedApplyVersion = 0;
  let pendingApplyVersion: number | null = null;
  let loadGeneration = 0;

  const unchanged = () =>
    form.saved?.only === form.draft.only &&
    form.saved.addresses.length === form.draft.addresses.length &&
    form.saved.addresses.every((address, index) => address === form.draft.addresses[index]);

  function readSaved(state: RemoteNetworkRouteState) {
    const addresses = state.preferredLanAddresses ?? [];
    const only = state.preferredLanOnly === true;
    setForm((current) => {
      current.saved = { addresses: [...addresses], only };
      current.draft = { addresses: [...addresses], only };
    });
  }

  function observeApplyStatus(state: RemoteNetworkRouteState, fromSave = false) {
    const status = state.applyStatus;
    if (!status) return;
    if (status.state === "idle" && status.version === 0) {
      lastFailedApplyVersion = 0;
      pendingApplyVersion = null;
      return;
    }
    if (status.state === "pending") {
      pendingApplyVersion = status.version;
      return;
    }
    if (status.state === "applied" && pendingApplyVersion !== null && status.version >= pendingApplyVersion) {
      pendingApplyVersion = null;
      readSaved(state);
      return;
    }
    if (
      status.state === "failed" &&
      (fromSave ||
        (status.version > lastFailedApplyVersion &&
          (pendingApplyVersion === null || status.version >= pendingApplyVersion)))
    ) {
      lastFailedApplyVersion = status.version;
      pendingApplyVersion = null;
      readSaved(state);
      setForm((current) => {
        current.error = status.error || t("settings.mobileConnect.route.error.save");
      });
    }
  }

  createEffect(
    () => [props.serverId, props.load, retry()] as const,
    ([, get]) => {
      let active = true;
      let pending = false;
      let settingsLoaded = false;
      loadGeneration += 1;
      lastFailedApplyVersion = 0;
      pendingApplyVersion = null;
      setForm((current) => {
        current.saved = null;
        current.draft = { addresses: [], only: false };
        current.saving = false;
        current.error = null;
      });
      setLive((current) => {
        current.connections = [];
      });
      setRefreshFailed(false);
      async function refresh() {
        if (pending) return;
        pending = true;
        try {
          const state = await get();
          if (!active) return;
          if (!settingsLoaded) {
            readSaved(state);
            settingsLoaded = true;
          }
          observeApplyStatus(state);
          setLive(reconcile({ connections: state.incomingConnections ?? [] }, "id"));
          setRefreshFailed(false);
        } catch {
          if (active) setRefreshFailed(true);
        } finally {
          pending = false;
        }
      }
      void refresh();
      const timer = setInterval(() => void refresh(), 2_000);
      return () => {
        active = false;
        loadGeneration += 1;
        clearInterval(timer);
      };
    },
  );

  async function save() {
    if (form.saving || unchanged()) return;
    const { addresses, only } = form.draft;
    if (only && !addresses.length) {
      setForm((current) => {
        current.error = t("settings.mobileConnect.preferredLan.only.empty");
      });
      return;
    }
    const gen = loadGeneration;
    setForm((current) => {
      current.saving = true;
      current.error = null;
    });
    try {
      const savedState = await props.save([...addresses], only);
      if (gen !== loadGeneration) return;
      if (savedState.applyStatus?.state !== "pending") {
        readSaved(savedState);
      }
      observeApplyStatus(savedState, true);
    } catch (cause) {
      if (gen !== loadGeneration) return;
      const saveError = errorMessage(cause, t("settings.mobileConnect.route.error.save"));
      setForm((current) => {
        current.error = saveError;
      });
      try {
        const refreshed = await props.load();
        if (gen !== loadGeneration) return;
        readSaved(refreshed);
        observeApplyStatus(refreshed);
        setLive(reconcile({ connections: refreshed.incomingConnections ?? [] }, "id"));
        setRefreshFailed(false);
        setForm((current) => {
          current.error = current.error || saveError;
        });
      } catch {
        // Keep the original save error displayed if refresh also fails.
      }
    } finally {
      if (gen === loadGeneration) {
        setForm((current) => {
          current.saving = false;
        });
      }
    }
  }

  return (
    <SettingsSection title={t("settings.mobileConnect.preferredLan.section")}>
      <Show
        when={form.saved}
        fallback={
          <Show when={refreshFailed()} fallback={<Text variant="caption">{t("common.loading")}</Text>}>
            <Text variant="caption" role="alert">
              {t("settings.mobileConnect.route.error.load")}
            </Text>
            <Button variant="secondary" onClick={() => setRetry((value) => value + 1)}>
              {t("common.retry")}
            </Button>
          </Show>
        }
      >
        <SettingsSection
          title={t("settings.mobileConnect.preferredLan.title")}
          description={t("settings.mobileConnect.preferredLan.description")}
          data-settings-row="settings.mobileConnect.preferredLan.title"
          actions={
            <Button
              type="button"
              size="sm"
              disabled={form.saving || form.draft.addresses.length >= MAX_PREFERRED_LAN_ADDRESSES}
              onClick={() => setAdding(true)}
            >
              <Plus aria-hidden="true" />
              {t("settings.mobileConnect.preferredLan.add")}
            </Button>
          }
        >
          <Show when={form.draft.addresses.length}>
            <ul class="settings-mobile-phones">
              <For each={form.draft.addresses}>
                {(address) => (
                  <li class="settings-mobile-phone-card settings-mobile-lan-address">
                    <span class="settings-mobile-phone-icon">
                      <Server aria-hidden="true" />
                    </span>
                    <div class="settings-mobile-phone-copy">
                      <Text variant="body-sm" class="settings-mobile-phone-name">
                        {address}
                      </Text>
                    </div>
                    <IconButton
                      type="button"
                      variant="destructive-ghost"
                      size="icon-xs"
                      label={t("settings.mobileConnect.preferredLan.remove", { address })}
                      disabled={form.saving}
                      onClick={() =>
                        setForm((current) => {
                          current.draft.addresses = current.draft.addresses.filter((item) => item !== address);
                          current.error = null;
                        })
                      }
                    >
                      <Trash2 aria-hidden="true" />
                    </IconButton>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </SettingsSection>
        <Show when={adding()}>
          <AddAddressDialog
            addresses={form.draft.addresses}
            onClose={() => setAdding(false)}
            onAdd={(address) => {
              setForm((current) => {
                current.draft.addresses.push(address);
                current.error = null;
              });
              setAdding(false);
            }}
          />
        </Show>
        <SwitchField
          data-settings-row="settings.mobileConnect.preferredLan.only.title"
          checked={form.draft.only}
          onChange={(checked) =>
            setForm((current) => {
              current.draft.only = checked;
              current.error = null;
            })
          }
          disabled={form.saving}
          label={t("settings.mobileConnect.preferredLan.only.title")}
          description={t("settings.mobileConnect.preferredLan.only.description")}
        />
        <Show when={form.error}>
          <Text variant="caption" role="alert" class="settings-modal-error">
            {form.error}
          </Text>
        </Show>
        <div>
          <Button type="button" variant="secondary" disabled={form.saving || unchanged()} onClick={() => void save()}>
            {form.saving ? t("common.saving") : t("common.save")}
          </Button>
        </div>
        <Show when={props.remote && props.remoteReconnectNote}>
          {(note) => (
            <Text variant="caption" tone="muted">
              {note()}
            </Text>
          )}
        </Show>
      </Show>
      <SettingsSection title={t("settings.mobileConnect.incoming.title")}>
        <Show when={form.saved && refreshFailed()}>
          <Text variant="caption" role="alert">
            {t("settings.mobileConnect.incoming.error")}
          </Text>
        </Show>
        <Show when={form.saved && !live.connections.length && !refreshFailed()}>
          <Text variant="caption" tone="muted">
            {t("settings.mobileConnect.incoming.empty")}
          </Text>
        </Show>
        <Show when={live.connections.length}>
          <ul class="settings-mobile-phones">
            <For each={live.connections}>
              {(connection) => (
                <li class="settings-mobile-phone-card">
                  <span class="settings-mobile-phone-icon">
                    <MonitorSmartphone aria-hidden="true" />
                  </span>
                  <div class="settings-mobile-phone-copy settings-mobile-lan-endpoints">
                    <Text variant="body-sm" class="settings-mobile-phone-name">
                      {connection.deviceName ||
                        props.devices.find((device) => device.sessionId === connection.sessionId)?.name ||
                        t("settings.mobileConnect.incoming.device")}
                    </Text>
                    <Text variant="caption" tone="muted">
                      {t("settings.mobileConnect.incoming.client", {
                        address: connection.deviceAddress ?? t("settings.mobileConnect.incoming.unknown"),
                      })}
                    </Text>
                    <Text variant="caption" tone="muted">
                      {t("settings.mobileConnect.incoming.server", {
                        address: connection.hostAddress ?? t("settings.mobileConnect.incoming.unknown"),
                      })}
                    </Text>
                    <Text variant="caption" class="settings-mobile-phone-via">
                      {connection.path === "relay"
                        ? t("settings.mobileConnect.incoming.relay")
                        : connection.preferred
                          ? t("settings.mobileConnect.incoming.preferred")
                          : t("settings.mobileConnect.incoming.direct")}
                    </Text>
                  </div>
                </li>
              )}
            </For>
          </ul>
          <Show when={live.connections.some((connection) => !connection.deviceAddress)}>
            <Text variant="caption" tone="muted">
              {t("settings.mobileConnect.incoming.hiddenHint")}
            </Text>
          </Show>
        </Show>
      </SettingsSection>
    </SettingsSection>
  );
}

function AddAddressDialog(props: {
  addresses: readonly string[];
  onClose: () => void;
  onAdd: (address: string) => void;
}) {
  const { t } = useText();
  const [value, setValue] = createSignal("");
  const [error, setError] = createSignal<string | null>(null);

  function add() {
    const address = preferredLanAddressKey(value());
    if (!address) {
      setError(t("settings.mobileConnect.preferredLan.invalid"));
    } else if (props.addresses.includes(address)) {
      setError(t("settings.mobileConnect.preferredLan.duplicate"));
    } else {
      props.onAdd(address);
    }
  }

  return (
    <Dialog.Root open onOpenChange={(open) => !open && props.onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay class="ui-confirm-dialog-overlay">
          <Dialog.Content class="settings-mobile-dialog">
            <header class="settings-mobile-dialog-header">
              <Dialog.Title as="h2" class="settings-mobile-dialog-title">
                {t("settings.mobileConnect.preferredLan.add")}
              </Dialog.Title>
            </header>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                add();
              }}
            >
              <div class="settings-mobile-lan-dialog-body">
                <Field label={t("settings.mobileConnect.preferredLan.address")} error={error()}>
                  <Input
                    value={value()}
                    placeholder="192.168.1.10"
                    maxlength={255}
                    autocomplete="off"
                    spellcheck={false}
                    onValueChange={(next) => {
                      setValue(next);
                      setError(null);
                    }}
                  />
                </Field>
              </div>
              <footer class="settings-mobile-dialog-footer settings-mobile-lan-dialog-footer">
                <Button type="button" variant="secondary" onClick={() => props.onClose()}>
                  {t("common.cancel")}
                </Button>
                <Button type="submit" disabled={!value().trim()}>
                  {t("common.add")}
                </Button>
              </footer>
            </form>
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
