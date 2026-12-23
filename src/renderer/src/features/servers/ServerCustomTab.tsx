import type { MobileConnectedDevice, OpenBotDesktopApi } from "@openbot/contracts/ipc";
import { useText } from "@openbot/ui/text";
import { createEffect, createSignal, untrack } from "solid-js";
import { SettingsPreferredLanAddresses } from "../settings/SettingsPreferredLanAddresses";
import { customLanCopy } from "./custom-lan-copy";
import { ServerSmallPaymentSetting } from "./ServerCustomSmallPaymentSetting";
import type { SmallPaymentAgentChoice } from "./ServerSmallPaymentAgentsPicker";

export type HostCustomLanCalls = Pick<
  OpenBotDesktopApi["hostAdmin"],
  "getPreferredLanSettings" | "setPreferredLanSettings" | "getSmallPaymentPolicy" | "setSmallPaymentPolicy"
>;

export interface ServerCustomLanOptions {
  calls?: HostCustomLanCalls | undefined;
  listAgents: () => Promise<readonly SmallPaymentAgentChoice[]>;
  listDevices?: (() => Promise<readonly MobileConnectedDevice[]>) | undefined;
}

export function ServerCustomTab(
  props: ServerCustomLanOptions & {
    serverId: string;
    local: boolean;
    disabled: boolean;
  },
) {
  const { locale } = useText();
  const copy = () => customLanCopy(locale());
  const calls = (): HostCustomLanCalls => props.calls ?? window.openbot.hostAdmin;
  const [devices, setDevices] = createSignal<readonly MobileConnectedDevice[]>([]);

  createEffect(
    () => props.serverId,
    () => {
      let active = true;
      setDevices([]);
      const listDevices = untrack(() => props.listDevices);
      if (!listDevices) return;
      void listDevices().then(
        (list) => {
          if (active) setDevices([...list]);
        },
        () => {
          if (active) setDevices([]);
        },
      );
      return () => {
        active = false;
      };
    },
  );

  const loadLan = () => calls().getPreferredLanSettings(props.serverId);
  const saveLan = (preferredLanAddresses: string[], preferredLanOnly: boolean) =>
    calls().setPreferredLanSettings({ preferredLanAddresses, preferredLanOnly }, props.serverId);

  return (
    <>
      <SettingsPreferredLanAddresses
        serverId={props.serverId}
        remote={!props.local}
        remoteReconnectNote={copy().lanRemoteReconnectNote}
        load={loadLan}
        save={saveLan}
        devices={devices()}
      />
      <ServerSmallPaymentSetting
        serverId={props.serverId}
        disabled={props.disabled}
        calls={calls()}
        listAgents={props.listAgents}
      />
    </>
  );
}
