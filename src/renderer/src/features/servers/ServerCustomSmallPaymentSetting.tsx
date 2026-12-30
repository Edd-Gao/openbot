import {
  isValidSmallPaymentCny,
  isValidSmallPaymentPriceIncreasePct,
  type OpenBotDesktopApi,
  type SmallPaymentPolicy,
  type SmallPaymentPolicyUpdate,
} from "@openbot/contracts/ipc";
import {
  Button,
  Input,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
  SettingsSection,
  Switch,
  Text,
} from "@openbot/ui";
import { useText } from "@openbot/ui/text";
import { createEffect, createSignal, Show, untrack } from "solid-js";
import { customLanCopy } from "./custom-lan-copy";
import { ServerSmallPaymentAgentsPicker, type SmallPaymentAgentChoice } from "./ServerSmallPaymentAgentsPicker";

export type HostSmallPaymentCalls = Pick<
  OpenBotDesktopApi["hostAdmin"],
  "getSmallPaymentPolicy" | "setSmallPaymentPolicy"
>;

function parseNumericDraft(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+(?:\.\d{1,2})?$/u.test(trimmed)) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function ServerSmallPaymentSetting(props: {
  serverId: string;
  disabled: boolean;
  calls?: HostSmallPaymentCalls | undefined;
  listAgents: () => Promise<readonly SmallPaymentAgentChoice[]>;
}) {
  const { t, locale, errorMessage } = useText();
  const copy = () => customLanCopy(locale());
  const calls = (): HostSmallPaymentCalls => props.calls ?? window.openbot.hostAdmin;

  const [policy, setPolicy] = createSignal<SmallPaymentPolicy | null>(null);
  const [agents, setAgents] = createSignal<readonly SmallPaymentAgentChoice[]>([]);
  const [agentsLoaded, setAgentsLoaded] = createSignal(false);
  const [loadError, setLoadError] = createSignal<string | null>(null);
  const [saveError, setSaveError] = createSignal<string | null>(null);
  const [saving, setSaving] = createSignal(false);
  const [retry, setRetry] = createSignal(0);

  const [maxCnyDraft, setMaxCnyDraft] = createSignal<string | null>(null);
  const [pricePctDraft, setPricePctDraft] = createSignal<string | null>(null);

  let generation = 0;

  createEffect(
    () => [props.serverId, retry()] as const,
    ([serverId]) => {
      const current = ++generation;
      setPolicy(null);
      setAgents([]);
      setAgentsLoaded(false);
      setLoadError(null);
      setSaveError(null);
      setMaxCnyDraft(null);
      setPricePctDraft(null);

      void untrack(calls)
        .getSmallPaymentPolicy(serverId)
        .then(
          (loaded) => {
            if (current !== generation) return;
            setPolicy(loaded);
          },
          (error: unknown) => {
            if (current !== generation) return;
            setLoadError(errorMessage(error, copy().smallPaymentLoadFailed));
          },
        );

      void untrack(() => props.listAgents()).then(
        (list) => {
          if (current !== generation) return;
          setAgents([...list]);
          setAgentsLoaded(true);
        },
        () => {
          if (current !== generation) return;
          setAgents([]);
          setAgentsLoaded(true);
        },
      );
    },
  );

  async function savePatch(patch: SmallPaymentPolicyUpdate): Promise<void> {
    if (saving() || props.disabled) return;
    const currentPolicy = policy();
    const targetServerId = props.serverId;
    const reqGen = generation;
    setSaving(true);
    setSaveError(null);
    try {
      const patchWithRevision: SmallPaymentPolicyUpdate =
        currentPolicy !== null && patch.expectedRevision === undefined
          ? { ...patch, expectedRevision: currentPolicy.revision }
          : patch;
      const saved = await calls().setSmallPaymentPolicy(patchWithRevision, targetServerId);
      if (reqGen !== generation) return;
      setPolicy(saved);
    } catch (error) {
      if (reqGen !== generation) return;
      setSaveError(errorMessage(error, copy().smallPaymentSaveFailed));
      // Reload latest server policy on failure (e.g. concurrent CLI/UI revocation conflict)
      try {
        const latest = await calls().getSmallPaymentPolicy(targetServerId);
        if (reqGen === generation) setPolicy(latest);
      } catch {
        // keep visible error
      }
    } finally {
      if (reqGen === generation) setSaving(false);
    }
  }

  const shownMaxCny = () => maxCnyDraft() ?? String(policy()?.maxSingleCny ?? "");
  const maxCnyValid = () => {
    const parsed = parseNumericDraft(shownMaxCny());
    return parsed !== null && isValidSmallPaymentCny(parsed);
  };

  function commitMaxCny(): void {
    const current = policy();
    const parsed = parseNumericDraft(shownMaxCny());
    setMaxCnyDraft(null);
    if (!current || parsed === null || !isValidSmallPaymentCny(parsed) || parsed === current.maxSingleCny) return;
    void savePatch({ maxSingleCny: parsed });
  }

  const shownPricePct = () => {
    const draft = pricePctDraft();
    if (draft !== null) return draft;
    const pct = policy()?.maxPriceIncreasePct;
    return pct === null || pct === undefined ? "" : String(pct);
  };
  const pricePctValid = () => {
    const current = policy();
    if (!current || current.maxPriceIncreasePct === null) return true;
    const parsed = parseNumericDraft(shownPricePct());
    return parsed !== null && isValidSmallPaymentPriceIncreasePct(parsed);
  };

  function commitPricePct(): void {
    const current = policy();
    const parsed = parseNumericDraft(shownPricePct());
    setPricePctDraft(null);
    if (
      !current ||
      parsed === null ||
      !isValidSmallPaymentPriceIncreasePct(parsed) ||
      parsed === current.maxPriceIncreasePct
    ) {
      return;
    }
    void savePatch({ maxPriceIncreasePct: parsed });
  }

  const busy = () => props.disabled || saving();

  return (
    <SettingsSection title={copy().smallPaymentSection}>
      <Show
        when={policy()}
        fallback={
          <Show when={loadError()} fallback={<Text variant="caption">{t("common.loading")}</Text>}>
            {(error) => (
              <>
                <Text variant="caption" role="alert">
                  {error()}
                </Text>
                <div>
                  <Button type="button" variant="secondary" size="sm" onClick={() => setRetry((n) => n + 1)}>
                    {t("common.retry")}
                  </Button>
                </div>
              </>
            )}
          </Show>
        }
      >
        {(current) => (
          <ItemGroup class="settings-modal-card">
            <Item class="settings-modal-row">
              <ItemContent>
                <ItemTitle id="server-custom-small-payment-enabled-label">{copy().enabledTitle}</ItemTitle>
                <ItemDescription>{copy().enabledDescription}</ItemDescription>
              </ItemContent>
              <ItemActions>
                <Switch
                  checked={current().enabled}
                  disabled={busy()}
                  aria-labelledby="server-custom-small-payment-enabled-label"
                  onChange={(enabled: boolean) => void savePatch({ enabled })}
                />
              </ItemActions>
            </Item>

            <Item class="settings-modal-row">
              <ItemContent>
                <ItemTitle id="server-custom-small-payment-max-cny-label">{copy().maxCnyTitle}</ItemTitle>
                <ItemDescription>{maxCnyValid() ? copy().maxCnyDescription : copy().maxCnyInvalid}</ItemDescription>
              </ItemContent>
              <ItemActions class="server-settings-credits-field">
                <Input
                  size="sm"
                  type="text"
                  inputmode="decimal"
                  class="server-settings-credits-input"
                  aria-labelledby="server-custom-small-payment-max-cny-label"
                  invalid={!maxCnyValid()}
                  disabled={busy()}
                  value={shownMaxCny()}
                  onValueChange={setMaxCnyDraft}
                  onBlur={commitMaxCny}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.currentTarget.blur();
                  }}
                />
                <span>{copy().maxCnyUnit}</span>
              </ItemActions>
            </Item>

            <Item class="settings-modal-row">
              <ItemContent>
                <ItemTitle id="server-custom-small-payment-fx-label">{copy().allowFxTitle}</ItemTitle>
                <ItemDescription>{copy().allowFxDescription(current().fxBufferPct)}</ItemDescription>
              </ItemContent>
              <ItemActions>
                <Switch
                  checked={current().allowForeignCurrency}
                  disabled={busy()}
                  aria-labelledby="server-custom-small-payment-fx-label"
                  onChange={(allowForeignCurrency: boolean) => void savePatch({ allowForeignCurrency })}
                />
              </ItemActions>
            </Item>

            <Item class="settings-modal-row">
              <ItemContent>
                <ItemTitle id="server-custom-small-payment-price-pct-label">{copy().priceThresholdTitle}</ItemTitle>
                <ItemDescription>
                  {pricePctValid() ? copy().priceThresholdDescription : copy().priceThresholdInvalid}
                </ItemDescription>
              </ItemContent>
              <ItemActions class="server-settings-credits-field">
                <Show
                  when={current().maxPriceIncreasePct !== null}
                  fallback={
                    <Text as="span" variant="caption" tone="muted">
                      {copy().priceThresholdUnlimited}
                    </Text>
                  }
                >
                  <Input
                    size="sm"
                    type="text"
                    inputmode="decimal"
                    class="server-settings-credits-input"
                    aria-labelledby="server-custom-small-payment-price-pct-label"
                    invalid={!pricePctValid()}
                    disabled={busy()}
                    value={shownPricePct()}
                    onValueChange={setPricePctDraft}
                    onBlur={commitPricePct}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") event.currentTarget.blur();
                    }}
                  />
                  <span>%</span>
                </Show>
                <Switch
                  checked={current().maxPriceIncreasePct !== null}
                  disabled={busy()}
                  aria-labelledby="server-custom-small-payment-price-pct-label"
                  onChange={(on: boolean) => {
                    setPricePctDraft(null);
                    void savePatch({ maxPriceIncreasePct: on ? 20 : null });
                  }}
                />
              </ItemActions>
            </Item>

            <Item class="settings-modal-row">
              <ItemContent>
                <ItemTitle id="server-custom-small-payment-direct-only-label">{copy().directOnlyTitle}</ItemTitle>
                <ItemDescription>{copy().directOnlyDescription}</ItemDescription>
              </ItemContent>
              <ItemActions>
                <Switch
                  checked={current().directUserChatOnly}
                  disabled={busy()}
                  aria-labelledby="server-custom-small-payment-direct-only-label"
                  onChange={(directUserChatOnly: boolean) => void savePatch({ directUserChatOnly })}
                />
              </ItemActions>
            </Item>

            <Item class="settings-modal-row">
              <ItemContent>
                <ItemTitle id="server-custom-small-payment-auto-renew-label">{copy().blockAutoRenewTitle}</ItemTitle>
                <ItemDescription>{copy().blockAutoRenewDescription}</ItemDescription>
              </ItemContent>
              <ItemActions>
                <Switch
                  checked={current().blockAutoRenew}
                  disabled={busy()}
                  aria-labelledby="server-custom-small-payment-auto-renew-label"
                  onChange={(blockAutoRenew: boolean) => void savePatch({ blockAutoRenew })}
                />
              </ItemActions>
            </Item>

            <ServerSmallPaymentAgentsPicker
              agents={agents()}
              agentsLoaded={agentsLoaded()}
              allowedAgentIds={current().allowedAgentIds}
              disabled={busy()}
              onChange={(allowedAgentIds) => savePatch({ allowedAgentIds })}
            />
          </ItemGroup>
        )}
      </Show>
      <Show when={saveError()}>
        {(error) => (
          <Text variant="caption" role="alert" class="settings-modal-error">
            {error()}
          </Text>
        )}
      </Show>
    </SettingsSection>
  );
}
