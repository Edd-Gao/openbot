import type { OpenBotDesktopApi } from "@openbot/contracts/ipc";
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemTitle, Switch } from "@openbot/ui";
import { useText } from "@openbot/ui/text";
import { createEffect, createSignal, Show } from "solid-js";

export type DirectOnlyCalls = Pick<OpenBotDesktopApi["servers"], "getClientDirectOnly" | "setClientDirectOnly">;

export function ServerDirectOnlySetting(props: {
  serverId: string;
  calls: DirectOnlyCalls;
  disabled: boolean;
  run: (key: string, action: () => Promise<void>) => Promise<boolean>;
}) {
  const { t } = useText();
  const [setting, setSetting] = createSignal<{ serverId: string; enabled: boolean } | null>(null);
  const [saving, setSaving] = createSignal(false);
  createEffect(
    () => props.serverId,
    (serverId) => {
      let active = true;
      setSetting(null);
      void props.calls.getClientDirectOnly(serverId).then(
        (enabled) => {
          if (active && enabled !== null) setSetting({ serverId, enabled });
        },
        () => undefined,
      );
      return () => {
        active = false;
      };
    },
  );
  const change = (enabled: boolean) => {
    const serverId = props.serverId;
    if (saving() || setting()?.serverId !== serverId) return;
    setSaving(true);
    void props
      .run("direct-only", async () => {
        const saved = await props.calls.setClientDirectOnly({ serverId, enabled });
        if (props.serverId === serverId) setSetting(saved === null ? null : { serverId, enabled: saved });
      })
      .finally(() => setSaving(false));
  };
  return (
    <Show when={setting()?.serverId === props.serverId}>
      <ItemGroup class="settings-modal-card">
        <Item>
          <ItemContent>
            <ItemTitle id="server-direct-only">{t("server.settings.directOnly")}</ItemTitle>
            <ItemDescription>{t("server.settings.directOnlyDescription")}</ItemDescription>
          </ItemContent>
          <ItemActions>
            <Switch
              checked={setting()?.enabled === true}
              disabled={props.disabled || saving()}
              onChange={change}
              aria-labelledby="server-direct-only"
            />
          </ItemActions>
        </Item>
      </ItemGroup>
    </Show>
  );
}
