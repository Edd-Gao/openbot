import {
  DEFAULT_SMALL_PAYMENT_POLICY,
  type RemoteNetworkRouteState,
  type SmallPaymentPolicy,
  type SmallPaymentPolicyUpdate,
} from "@openbot/contracts/ipc";
import { CUSTOM_LAN_SETTINGS_CAPABILITY } from "@openbot/contracts/team-protocol/custom-lan-settings-v1";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { STORY_HOST_STATUS, STORY_INVITES, STORY_PRESENCE, STORY_SERVERS } from "../../preview/fixtures";
import { type HostCustomLanCalls, ServerCustomTab } from "./ServerCustomTab";
import { ServerSettingsModal } from "./ServerSettingsModal";

const TEST_AGENTS = [
  {
    id: "agent-a",
    name: "Assistant Alpha",
    title: "Daily tasks & shopping",
    avatarSeed: "alpha",
    avatarHue: 30 as const,
    avatarUrl: null,
  },
  {
    id: "agent-b",
    name: "Assistant Beta",
    title: "Research & notes",
    avatarSeed: "beta",
    avatarHue: 150 as const,
    avatarUrl: null,
  },
  {
    id: "agent-c",
    name: "Assistant Gamma",
    title: "Code & ops",
    avatarSeed: "gamma",
    avatarHue: 245 as const,
    avatarUrl: null,
  },
];

function createStubCalls() {
  let lanState: RemoteNetworkRouteState = {
    route: "private",
    tailscaleConnected: true,
    preferredLanAddresses: ["192.168.31.86"],
    preferredLanOnly: false,
    incomingConnections: [
      {
        id: "peer-mbp",
        sessionId: "sess-1",
        path: "p2p",
        hostAddress: "192.168.31.86",
        deviceAddress: "192.168.31.10",
        preferred: true,
        deviceName: "MacBook Pro",
      },
    ],
  };
  let policyState: SmallPaymentPolicy = { ...DEFAULT_SMALL_PAYMENT_POLICY, allowedAgentIds: [], revision: 0 };

  const calls: HostCustomLanCalls = {
    getPreferredLanSettings: vi.fn(async () => structuredClone(lanState)),
    setPreferredLanSettings: vi.fn(async (input) => {
      lanState = {
        ...lanState,
        preferredLanAddresses: [...input.preferredLanAddresses],
        preferredLanOnly: input.preferredLanOnly,
      };
      return structuredClone(lanState);
    }),
    getSmallPaymentPolicy: vi.fn(async () => structuredClone(policyState)),
    setSmallPaymentPolicy: vi.fn(async (patch: SmallPaymentPolicyUpdate) => {
      if (patch.expectedRevision !== undefined && patch.expectedRevision !== policyState.revision) {
        throw new Error(
          `Small payment policy changed concurrently (expected revision ${patch.expectedRevision}, current revision ${policyState.revision}).`,
        );
      }
      policyState = {
        ...policyState,
        ...patch,
        allowedAgentIds: patch.allowedAgentIds ? [...patch.allowedAgentIds] : [...policyState.allowedAgentIds],
        revision: policyState.revision + 1,
        updatedAt: "2026-12-23T12:00:00.000Z",
      };
      return structuredClone(policyState);
    }),
  };
  return {
    calls,
    getPolicy: () => policyState,
    setServerPolicy: (next: SmallPaymentPolicy) => {
      policyState = structuredClone(next);
    },
    setServerLan: (next: RemoteNetworkRouteState) => {
      lanState = structuredClone(next);
    },
  };
}

afterEach(() => {
  cleanup();
});

describe("ServerCustomTab & ServerSettingsModal Custom tab", () => {
  it("renders LAN settings with remote reconnect note and native multi-agent picker supporting 0..N agents", async () => {
    const { calls } = createStubCalls();
    render(() => (
      <ServerCustomTab
        serverId="remote-mac-mini"
        local={false}
        disabled={false}
        calls={calls}
        listAgents={async () => TEST_AGENTS}
      />
    ));

    // Shows host-supplied device name & remote reconnect caution
    expect(await screen.findByText("MacBook Pro")).toBeInTheDocument();
    expect(screen.getByText(/briefly drops and reconnects/i)).toBeInTheDocument();

    // Default allowlist starts empty (0/3)
    const trigger = await screen.findByRole("button", { name: /Choose agents allowed to auto-approve \(0\/3\)/i });
    expect(trigger).toHaveTextContent("0/3");

    // Open native AgentSearchList dialog and select two agents
    fireEvent.click(trigger);
    const dialog = await screen.findByRole("dialog", { name: "Small-payment auto-approval" });
    const alphaBox = within(dialog).getByLabelText(/Assistant Alpha/i);
    const betaBox = within(dialog).getByLabelText(/Assistant Beta/i);
    fireEvent.click(alphaBox);
    fireEvent.click(betaBox);
    flush();
    const saveButton = within(dialog).getByRole("button", { name: "Save" });
    await waitFor(() => expect(saveButton).not.toBeDisabled());
    fireEvent.click(saveButton);
    flush();

    await waitFor(() =>
      expect(calls.setSmallPaymentPolicy).toHaveBeenCalledWith(
        { allowedAgentIds: ["agent-a", "agent-b"], expectedRevision: 0 },
        "remote-mac-mini",
      ),
    );
    const updatedTrigger = await screen.findByRole("button", {
      name: /Choose agents allowed to auto-approve \(2\/3\)/i,
    });
    expect(updatedTrigger).toHaveTextContent("2/3");
    await waitFor(() => expect(updatedTrigger).not.toBeDisabled());

    // Can also clear back to 0/3 (empty allowlist)
    fireEvent.click(updatedTrigger);
    const dialog2 = await screen.findByRole("dialog", { name: "Small-payment auto-approval" });
    fireEvent.click(within(dialog2).getByLabelText(/Assistant Alpha/i));
    fireEvent.click(within(dialog2).getByLabelText(/Assistant Beta/i));
    flush();
    const saveButton2 = within(dialog2).getByRole("button", { name: "Save" });
    await waitFor(() => expect(saveButton2).not.toBeDisabled());
    fireEvent.click(saveButton2);
    flush();

    await waitFor(() =>
      expect(calls.setSmallPaymentPolicy).toHaveBeenCalledWith(
        { allowedAgentIds: [], expectedRevision: 1 },
        "remote-mac-mini",
      ),
    );
  });

  it("updates small-payment switches, CNY cap, and price increase threshold with revision tracking", async () => {
    const { calls } = createStubCalls();
    render(() => (
      <ServerCustomTab
        serverId="local"
        local={true}
        disabled={false}
        calls={calls}
        listAgents={async () => TEST_AGENTS}
      />
    ));

    const enableSwitch = await screen.findByRole("switch", { name: "Enable small-payment auto-approval" });
    expect(enableSwitch).not.toBeChecked();
    fireEvent.click(enableSwitch);
    await waitFor(() => {
      expect(calls.setSmallPaymentPolicy).toHaveBeenCalledWith({ enabled: true, expectedRevision: 0 }, "local");
      expect(enableSwitch).toBeChecked();
      expect(enableSwitch).not.toBeDisabled();
    });

    const priceSwitch = screen.getByRole("switch", { name: "Cap price increase" });
    expect(priceSwitch).not.toBeChecked();
    fireEvent.click(priceSwitch);
    await waitFor(() => {
      expect(calls.setSmallPaymentPolicy).toHaveBeenCalledWith(
        { maxPriceIncreasePct: 20, expectedRevision: 1 },
        "local",
      );
      expect(priceSwitch).toBeChecked();
      expect(priceSwitch).not.toBeDisabled();
    });

    const limitInput = screen.getByRole("textbox", { name: "Auto-approval limit (CNY equivalent)" });
    fireEvent.input(limitInput, { target: { value: "150" } });
    flush();
    fireEvent.blur(limitInput);
    await waitFor(() =>
      expect(calls.setSmallPaymentPolicy).toHaveBeenCalledWith({ maxSingleCny: 150, expectedRevision: 2 }, "local"),
    );
  });

  it("surfaces conflict error and reloads latest policy when CLI concurrently revoked access", async () => {
    const { calls, setServerPolicy } = createStubCalls();
    setServerPolicy({
      ...DEFAULT_SMALL_PAYMENT_POLICY,
      enabled: true,
      allowedAgentIds: ["agent-a"],
      revision: 3,
    });
    render(() => (
      <ServerCustomTab
        serverId="local"
        local={true}
        disabled={false}
        calls={calls}
        listAgents={async () => TEST_AGENTS}
      />
    ));

    const enableSwitch = await screen.findByRole("switch", { name: "Enable small-payment auto-approval" });
    expect(enableSwitch).toBeChecked();

    // Simulate external CLI revoking access (bumping server revision from 3 -> 4)
    setServerPolicy({
      ...DEFAULT_SMALL_PAYMENT_POLICY,
      enabled: false,
      allowedAgentIds: [],
      revision: 4,
    });

    // User tries to change CNY cap from stale UI (revision 3)
    const limitInput = screen.getByRole("textbox", { name: "Auto-approval limit (CNY equivalent)" });
    fireEvent.input(limitInput, { target: { value: "180" } });
    flush();
    fireEvent.blur(limitInput);

    expect(await screen.findByText(/changed concurrently/i)).toBeInTheDocument();
    // UI automatically reloaded revision 4 showing revoked state
    await waitFor(() => expect(enableSwitch).not.toBeChecked());
  });

  it("surfaces deferred remote LAN apply failure and restores rolled-back addresses", async () => {
    const { calls, setServerLan } = createStubCalls();
    setServerLan({
      route: "private",
      tailscaleConnected: true,
      preferredLanAddresses: ["192.168.31.86"],
      preferredLanOnly: false,
      incomingConnections: [],
      applyStatus: { state: "failed", version: 2, error: "ICE restart failed" },
    });
    render(() => (
      <ServerCustomTab
        serverId="remote-mac-mini"
        local={false}
        disabled={false}
        calls={calls}
        listAgents={async () => TEST_AGENTS}
      />
    ));

    expect(await screen.findByText("ICE restart failed")).toBeInTheDocument();
    expect(screen.getByText("192.168.31.86")).toBeInTheDocument();
  });

  it.each(["poll", "save"])("shows a lower LAN failure version after restart via %s", async (source) => {
    vi.useFakeTimers();
    try {
      const { calls, setServerLan } = createStubCalls();
      const initial = await calls.getPreferredLanSettings("remote-mac-mini");
      setServerLan({ ...initial, applyStatus: { state: "failed", version: 2, error: "Previous failure" } });
      const failure: RemoteNetworkRouteState = {
        ...initial,
        applyStatus: { state: "failed", version: 1, error: "New failure" },
      };
      calls.setPreferredLanSettings = vi.fn(async () => failure);
      render(() => (
        <ServerCustomTab
          serverId="remote-mac-mini"
          local={false}
          disabled={false}
          calls={calls}
          listAgents={async () => TEST_AGENTS}
        />
      ));
      await vi.waitFor(() => expect(screen.getByText("Previous failure")).toBeInTheDocument());
      if (source === "poll") {
        setServerLan({ ...initial, applyStatus: { state: "idle", version: 0, error: null } });
        await vi.advanceTimersByTimeAsync(2000);
        setServerLan(failure);
        await vi.advanceTimersByTimeAsync(2000);
      } else {
        fireEvent.click(screen.getByRole("switch", { name: /use only these lan addresses/i }));
        flush();
        fireEvent.click(screen.getByRole("button", { name: "Save" }));
      }
      await vi.waitFor(() => expect(screen.getByText("New failure")).toBeInTheDocument());
    } finally {
      vi.useRealTimers();
    }
  });

  it("surfaces non-disconnect LAN save error and refreshes authoritative host state", async () => {
    const { calls, setServerLan } = createStubCalls();
    calls.setPreferredLanSettings = vi.fn(async () => {
      // Simulate host state diverging while /apply failed to decode
      setServerLan({
        route: "private",
        tailscaleConnected: true,
        preferredLanAddresses: ["10.0.0.88"],
        preferredLanOnly: false,
        incomingConnections: [],
        applyStatus: { state: "idle", version: 0, error: null },
      });
      throw new Error("Invalid preferred LAN response");
    });

    render(() => (
      <ServerCustomTab
        serverId="remote-mac-mini"
        local={false}
        disabled={false}
        calls={calls}
        listAgents={async () => TEST_AGENTS}
      />
    ));

    expect(await screen.findByText("192.168.31.86")).toBeInTheDocument();
    const strictSwitch = screen.getByRole("switch", { name: /use only these lan addresses/i });
    fireEvent.click(strictSwitch);
    flush();
    const saveButton = screen.getByRole("button", { name: "Save" });
    await waitFor(() => expect(saveButton).not.toBeDisabled());
    fireEvent.click(saveButton);

    expect(await screen.findByText("Invalid preferred LAN response")).toBeInTheDocument();
    expect(await screen.findByText("10.0.0.88")).toBeInTheDocument();
    expect(calls.getPreferredLanSettings).toHaveBeenCalledTimes(2);
  });

  it("updates saved LAN settings once polling observes applied status after pending disconnect", async () => {
    vi.useFakeTimers();
    try {
      const { calls, setServerLan } = createStubCalls();
      calls.setPreferredLanSettings = vi.fn(
        async (): Promise<RemoteNetworkRouteState> => ({
          route: "private",
          tailscaleConnected: true,
          preferredLanAddresses: ["192.168.31.86"],
          preferredLanOnly: false,
          incomingConnections: [],
          applyStatus: { state: "pending", version: 3, error: null },
        }),
      );

      render(() => (
        <ServerCustomTab
          serverId="remote-mac-mini"
          local={false}
          disabled={false}
          calls={calls}
          listAgents={async () => TEST_AGENTS}
        />
      ));

      await vi.waitFor(() => expect(screen.getByText("192.168.31.86")).toBeInTheDocument());
      const strictSwitch = screen.getByRole("switch", { name: /use only these lan addresses/i });
      expect(strictSwitch).not.toBeChecked();
      fireEvent.click(strictSwitch);
      flush();
      const saveButton = screen.getByRole("button", { name: "Save" });
      await vi.waitFor(() => expect(saveButton).not.toBeDisabled());
      fireEvent.click(saveButton);
      await vi.waitFor(() => expect(calls.setPreferredLanSettings).toHaveBeenCalledTimes(1));

      // Draft remains checked while pending; host then finishes applying version 3
      expect(strictSwitch).toBeChecked();
      setServerLan({
        route: "private",
        tailscaleConnected: true,
        preferredLanAddresses: ["192.168.31.86"],
        preferredLanOnly: true,
        incomingConnections: [],
        applyStatus: { state: "applied", version: 3, error: null },
      });
      await vi.advanceTimersByTimeAsync(2_100);

      await vi.waitFor(() => expect(saveButton).toBeDisabled());
      expect(strictSwitch).toBeChecked();
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows Custom tab in ServerSettingsModal only when capability is supported on remote servers", async () => {
    const { calls } = createStubCalls();
    const remoteBase = STORY_SERVERS.find((s) => s.kind === "remote");
    if (!remoteBase) throw new Error("Missing remote fixture server");
    const baseCompat = remoteBase.compatibility ?? {
      state: "compatible" as const,
      localAppVersion: "0.94.0",
      hostAppVersion: "0.94.0",
      localProtocol: { minimum: 1, maximum: 10 },
      hostProtocol: { minimum: 1, maximum: 10 },
      negotiatedProtocol: 10,
      capabilities: [],
    };

    const mountHost = document.createElement("div");
    const nav = document.createElement("div");
    const content = document.createElement("div");
    const path = document.createElement("div");
    mountHost.append(nav, content, path);
    document.body.append(mountHost);

    const baseProps = {
      open: true,
      platform: "darwin" as const,
      hostStatus: STORY_HOST_STATUS,
      members: STORY_PRESENCE.members,
      invites: STORY_INVITES,
      onRetry: async () => undefined,
      onSaveIdentity: async () => undefined,
      onSetPublished: async () => undefined,
      onCreateInvite: async () => ({
        id: "inv",
        inviteUrl: "https://example.com",
        expiresAt: "2026-12-31T00:00:00.000Z",
        role: "member" as const,
        usedAt: null,
        email: null,
        permanent: false,
        useCount: 0,
      }),
      onUpdateMember: async () => undefined,
      onRemoveMember: async () => undefined,
      onRevokeInvite: async () => undefined,
      onOpenScreenRecordingSettings: async () => undefined,
      onRecheckScreenRecording: async () => undefined,
      page: { nav, content, path },
      customLan: { calls, listAgents: async () => TEST_AGENTS },
    };

    try {
      // Remote server WITH custom-lan-settings-v1 capability shows Custom tab
      render(() => (
        <ServerSettingsModal
          {...baseProps}
          server={{
            ...remoteBase,
            role: "owner",
            state: "online",
            compatibility: {
              ...baseCompat,
              capabilities: [...baseCompat.capabilities, CUSTOM_LAN_SETTINGS_CAPABILITY],
            },
          }}
          initialSection="custom"
        />
      ));
      expect(await screen.findByRole("tab", { name: "Custom" })).toBeInTheDocument();
      expect(await screen.findByText("Small-payment auto-approval")).toBeInTheDocument();
      cleanup();

      // Remote server WITHOUT custom-lan-settings-v1 capability hides Custom tab
      render(() => (
        <ServerSettingsModal
          {...baseProps}
          server={{
            ...remoteBase,
            role: "owner",
            state: "online",
            compatibility: {
              ...baseCompat,
              capabilities: baseCompat.capabilities.filter((cap) => cap !== CUSTOM_LAN_SETTINGS_CAPABILITY),
            },
          }}
        />
      ));
      expect(screen.queryByRole("tab", { name: "Custom" })).not.toBeInTheDocument();
    } finally {
      mountHost.remove();
    }
  });
});
