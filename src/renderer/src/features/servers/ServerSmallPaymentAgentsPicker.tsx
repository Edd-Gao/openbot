import { Button, Dialog, IconButton, Item, ItemActions, ItemContent, ItemDescription, ItemTitle, X } from "@openbot/ui";
import { AgentSearchList, AgentStack } from "@openbot/ui/features/marketplace/MarketplaceAgentsDialog";
import type { MarketplaceAgent } from "@openbot/ui/features/marketplace/marketplace-model";
import { useText } from "@openbot/ui/text";
import { createSignal, createStore, Show } from "solid-js";
import { customLanCopy } from "./custom-lan-copy";

export type SmallPaymentAgentChoice = MarketplaceAgent;

function SmallPaymentAgentsDialog(props: {
  agents: readonly SmallPaymentAgentChoice[];
  allowedAgentIds: readonly string[];
  onSave: (allowedAgentIds: string[]) => void;
  onClose: () => void;
}) {
  const { t, locale } = useText();
  const copy = () => customLanCopy(locale());
  const allowedSet = () => new Set(props.allowedAgentIds);
  const [draft, setDraft] = createStore<{ on: Record<string, boolean> }>({ on: {} });

  const checked = (agentId: string) => draft.on[agentId] ?? allowedSet().has(agentId);
  const chosenIds = () => props.agents.filter((agent) => checked(agent.id)).map((agent) => agent.id);
  const unchanged = () => props.agents.every((agent) => checked(agent.id) === allowedSet().has(agent.id));

  function save() {
    props.onSave(chosenIds());
    props.onClose();
  }

  let content: HTMLElement | undefined;
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay class="integration-dialog-backdrop" data-nested="" />
        <Dialog.Content
          class="integration-wizard integration-wizard-dialog marketplace-skill-agents-dialog"
          data-nested=""
          as="section"
          ref={(element) => {
            content = element;
          }}
          onOpenAutoFocus={(event) => {
            const search = content?.querySelector<HTMLElement>("input[type=search]");
            if (!search) return;
            event.preventDefault();
            search.focus({ preventScroll: true });
          }}
        >
          <header class="marketplace-skill-dialog-head">
            <Dialog.Title as="h2" class="ui-heading" data-size="md" data-tone="primary">
              {copy().agentsDialogTitle}
            </Dialog.Title>
            <IconButton label={t("common.close")} variant="ghost" data-cuelume-tap="close" onClick={props.onClose}>
              <X />
            </IconButton>
          </header>
          <form
            class="integration-wizard-form"
            onSubmit={(event) => {
              event.preventDefault();
              save();
            }}
          >
            <div class="integration-wizard-body">
              <AgentSearchList
                agents={props.agents}
                label={copy().agentsDialogListLabel}
                checked={checked}
                set={(chosen, on) =>
                  setDraft((state) => {
                    for (const agent of chosen) state.on[agent.id] = on;
                  })
                }
                blocked={() => false}
                note={() => undefined}
              />
            </div>
            <div class="integration-wizard-foot">
              <Button type="button" variant="ghost" onClick={props.onClose}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" class="marketplace-skill-dialog-submit" disabled={unchanged()}>
                {t("common.save")}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function ServerSmallPaymentAgentsPicker(props: {
  agents: readonly SmallPaymentAgentChoice[];
  agentsLoaded: boolean;
  allowedAgentIds: readonly string[];
  disabled?: boolean | undefined;
  onChange: (allowedAgentIds: string[]) => void | Promise<void>;
}) {
  const { locale } = useText();
  const copy = () => customLanCopy(locale());
  const [open, setOpen] = createSignal(false);

  const chosen = () => {
    const allow = new Set(props.allowedAgentIds);
    return props.agents.filter((agent) => allow.has(agent.id));
  };

  const countLabel = () => {
    if (!props.agentsLoaded) return copy().agentsLoading;
    if (props.agents.length === 0) return copy().agentsEmptyServer;
    return `${chosen().length}/${props.agents.length}`;
  };

  return (
    <>
      <Item class="settings-modal-row">
        <ItemContent>
          <ItemTitle>{copy().agentsRowTitle}</ItemTitle>
          <ItemDescription>{copy().agentsRowDescription}</ItemDescription>
        </ItemContent>
        <ItemActions>
          <Button
            type="button"
            size="sm"
            variant="outline"
            class="marketplace-skill-agents-trigger"
            aria-label={copy().agentsTriggerAria(chosen().length, props.agents.length)}
            disabled={props.disabled || !props.agentsLoaded || props.agents.length === 0}
            onClick={() => setOpen(true)}
          >
            <Show when={chosen().length > 0}>
              <AgentStack agents={chosen()} />
            </Show>
            <span>{countLabel()}</span>
          </Button>
        </ItemActions>
      </Item>
      <Show when={open()}>
        <SmallPaymentAgentsDialog
          agents={props.agents}
          allowedAgentIds={props.allowedAgentIds}
          onSave={(next) => void props.onChange(next)}
          onClose={() => setOpen(false)}
        />
      </Show>
    </>
  );
}
