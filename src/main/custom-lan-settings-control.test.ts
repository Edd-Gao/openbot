import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PreferredLanApplyStatus, RemoteNetworkRoutePreference, TeamMemberSummary } from "@openbot/contracts/ipc";
import { TEAM_BROWSER_VIEW_FRAME_SIZE_CAPABILITY } from "@openbot/contracts/team-protocol/browser-view-v1";
import { CHANNEL_STOPPED_WORK_CAPABILITY } from "@openbot/contracts/team-protocol/channel-stopped-work-v1";
import { SYNC_ONLY_RELOAD_CAPABILITY } from "@openbot/contracts/team-protocol/conditional-read-v1";
import {
  encodeTeamCapabilitiesV10,
  TEAM_HOST_CAPABILITIES,
  teamCapabilitiesForProtocol,
} from "@openbot/contracts/team-protocol/current";
import {
  CUSTOM_LAN_SETTINGS_CAPABILITY,
  CUSTOM_LAN_SETTINGS_CODECS,
  CUSTOM_LAN_SETTINGS_ROUTES,
  decodePreferredLanHostStateResponse,
  decodeSmallPaymentPolicyResponse,
} from "@openbot/contracts/team-protocol/custom-lan-settings-v1";
import { TEAM_CAPABILITIES_HEADER, TEAM_PROTOCOL_VERSION_HEADER } from "@openbot/contracts/team-protocol/v1";
import { TEAM_PROTOCOL_V10 } from "@openbot/contracts/team-protocol/v10";
import { Effect } from "effect";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  SMALL_PAYMENT_FX_CACHE_FILE,
  SMALL_PAYMENT_POLICY_FILE,
  SmallPaymentPolicyStore,
} from "../backend/agent/small-payment-policy";
import { type CustomLanSettingsControl, createCustomLanSettingsControl } from "./custom-lan-settings-control";
import { executeRemotePreferredLanUpdate, isExplicitRemoteDisconnectError } from "./ipc/host-admin-handlers";
import { PreferenceFileFailure } from "./preference-file";
import { createRemoteNetworkRoutePreferenceStore } from "./remote-network-route-preference-store";
import { RemoteProtocolError, RemoteRequestError } from "./remote-server-errors";
import { HttpError } from "./team-api/http-error";
import { routeCustomLanSettings } from "./team-api/route-custom-lan-settings";
import { TeamWebRtcRequestError } from "./team-webrtc-client-transport";

const tempDirs: string[] = [];
const openServers: Server[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "openbot-custom-lan-ctl-"));
  tempDirs.push(dir);
  return dir;
}

function makeMember(role: "owner" | "admin" | "member"): TeamMemberSummary {
  return {
    id: "member-1",
    name: "Test Admin",
    username: "admin",
    email: "admin@example.com",
    role,
    createdAt: "2026-12-23T00:00:00.000Z",
    disabled: false,
  };
}

async function postRoute(
  control: CustomLanSettingsControl,
  pathname: string,
  body: unknown,
  options: {
    role?: "owner" | "admin" | "member";
    hasCapability?: boolean;
    delayResponseFlushMs?: number;
    abortResponseMidStream?: boolean;
  } = {},
): Promise<{ status: number; body: unknown }> {
  const capabilities = new Set(options.hasCapability === false ? [] : [CUSTOM_LAN_SETTINGS_CAPABILITY]);
  const member = makeMember(options.role ?? "owner");

  const server = createServer((req: IncomingMessage, res) => {
    void (async () => {
      try {
        const outcome = await routeCustomLanSettings(
          {
            method: req.method ?? "POST",
            url: new URL(req.url ?? "/", "http://127.0.0.1"),
            capabilities,
            member,
            request: req,
            response: res,
            protocol: TEAM_PROTOCOL_V10,
            token: "test-token",
            sessionId: "sess-test",
            sessionExpiresAt: "2026-12-24T00:00:00.000Z",
            fromChrome: false,
            sentMessage: () => undefined,
            agentLevel: () => "manage",
            json: (status: number, payload: object | null) => {
              res.statusCode = status;
              res.setHeader("content-type", "application/json");
              const serialized = JSON.stringify(payload);
              if (options.abortResponseMidStream) {
                res.write(serialized.slice(0, 8));
                res.destroy();
              } else if (options.delayResponseFlushMs) {
                res.write(serialized.slice(0, 10));
                setTimeout(() => {
                  res.end(serialized.slice(10));
                }, options.delayResponseFlushMs);
              } else {
                res.end(serialized);
              }
              return "handled" as const;
            },
            empty: (status: number) => {
              res.statusCode = status;
              res.end();
              return "handled" as const;
            },
          },
          { customLanSettings: control },
        );
        if (outcome === "unmatched") {
          res.statusCode = 404;
          res.end(JSON.stringify({ error: "Not found" }));
        }
      } catch (error) {
        res.statusCode = error instanceof HttpError ? error.status : 500;
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
      }
    })();
  });
  openServers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : 0;

  try {
    const response = await fetch(`http://127.0.0.1:${port}${pathname}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        [TEAM_PROTOCOL_VERSION_HEADER]: String(TEAM_PROTOCOL_V10),
        ...(options.hasCapability === false ? {} : { [TEAM_CAPABILITIES_HEADER]: CUSTOM_LAN_SETTINGS_CAPABILITY }),
      },
      body: JSON.stringify(body),
    });
    return { status: response.status, body: await response.json() };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

afterEach(async () => {
  vi.useRealTimers();
  while (openServers.length > 0) {
    const srv = openServers.pop();
    if (srv?.listening) await new Promise<void>((resolve) => srv.close(() => resolve()));
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("CustomLanSettingsControl & routeCustomLanSettings", () => {
  it("keeps Custom settings within the protocol 10 host, desktop and web capability limits", () => {
    const client = teamCapabilitiesForProtocol(TEAM_PROTOCOL_V10);
    expect(client).toContain(CHANNEL_STOPPED_WORK_CAPABILITY);
    expect(TEAM_HOST_CAPABILITIES).toContain(TEAM_BROWSER_VIEW_FRAME_SIZE_CAPABILITY);
    for (const list of [TEAM_HOST_CAPABILITIES, client, [...client, SYNC_ONLY_RELOAD_CAPABILITY]]) {
      const encoded = encodeTeamCapabilitiesV10(list);
      expect(encoded.capabilities).toContain(CUSTOM_LAN_SETTINGS_CAPABILITY);
      expect(encoded.capabilities.length).toBeLessThanOrEqual(256);
    }
    expect(teamCapabilitiesForProtocol(9)).not.toContain(CUSTOM_LAN_SETTINGS_CAPABILITY);
  });

  it("binds remote network switching strictly to explicit client /apply confirmation (never localhost HTTP finish)", async () => {
    const dir = makeTempDir();
    const routeStore = createRemoteNetworkRoutePreferenceStore(join(dir, "route.json"));
    const policyStore = new SmallPaymentPolicyStore({
      policyPath: join(dir, SMALL_PAYMENT_POLICY_FILE),
      fxCachePath: join(dir, SMALL_PAYMENT_FX_CACHE_FILE),
    });
    const statuses: PreferredLanApplyStatus[] = [];
    const applyRoute = vi.fn(async () => undefined);
    const control = createCustomLanSettingsControl({
      remoteNetworkRoute: routeStore,
      smallPaymentPolicy: policyStore,
      applyRemoteNetworkRoute: applyRoute,
      getIncomingConnections: () => [
        {
          id: "peer-1",
          sessionId: "sess-mbp",
          path: "p2p",
          hostAddress: "192.168.31.86",
          deviceAddress: "192.168.31.10",
          preferred: true,
        },
      ],
      resolveDeviceName: (sid) => (sid === "sess-mbp" ? "Eddie's MacBook Pro" : null),
      isTailscaleConnected: () => true,
      remoteApplyConfirmTimeoutMs: 5_000,
      onApplyResult: (status) => statuses.push(status),
    });

    const updateBody = { preferredLanAddresses: ["192.168.31.86", "mac-mini.local"], preferredLanOnly: true };
    const updateCodec = CUSTOM_LAN_SETTINGS_CODECS.get(CUSTOM_LAN_SETTINGS_ROUTES.preferredLanUpdate);
    expect(updateCodec?.request(updateBody)).toEqual(updateBody);

    // Step 1: /preferred-lan/update finishes slowly — candidate is staged ONLY in memory;
    // active routeStore on disk MUST remain untouched and apply MUST NOT fire on HTTP finish
    const res = await postRoute(control, CUSTOM_LAN_SETTINGS_ROUTES.preferredLanUpdate, updateBody, {
      delayResponseFlushMs: 80,
    });
    expect(res.status).toBe(200);
    const staged = decodePreferredLanHostStateResponse(updateCodec?.response(200, res.body));
    expect(staged.preferredLanAddresses).toEqual([]);
    expect(staged.preferredLanOnly).toBe(false);
    expect(staged.applyStatus).toMatchObject({ state: "pending", version: 1, error: null });
    expect(staged.incomingConnections?.[0]?.deviceName).toBe("Eddie's MacBook Pro");
    expect(routeStore.get().preferredLanAddresses ?? []).toEqual([]);
    expect(routeStore.get().preferredLanOnly ?? false).toBe(false);

    // Read back via /preferred-lan without sending client /apply — network apply MUST STILL NOT have fired
    const checkPendingRes = await postRoute(control, CUSTOM_LAN_SETTINGS_ROUTES.preferredLanGet, {});
    expect(checkPendingRes.status).toBe(200);
    expect(decodePreferredLanHostStateResponse(checkPendingRes.body).applyStatus?.state).toBe("pending");
    expect(applyRoute).not.toHaveBeenCalled();

    // Step 2: client confirms receipt via /preferred-lan/apply({ version: 1 })
    const applyCodec = CUSTOM_LAN_SETTINGS_CODECS.get(CUSTOM_LAN_SETTINGS_ROUTES.preferredLanApply);
    expect(applyCodec?.request({ version: 1 })).toEqual({ version: 1 });
    const applyRes = await postRoute(control, CUSTOM_LAN_SETTINGS_ROUTES.preferredLanApply, { version: 1 });
    expect(applyRes.status).toBe(200);
    const applied = decodePreferredLanHostStateResponse(applyCodec?.response(200, applyRes.body));
    expect(applied.preferredLanAddresses).toEqual(["192.168.31.86", "mac-mini.local"]);
    expect(applied.preferredLanOnly).toBe(true);
    expect(applied.applyStatus).toMatchObject({ state: "applied", version: 1, error: null });
    expect(routeStore.get().preferredLanAddresses).toEqual(["192.168.31.86", "mac-mini.local"]);
    expect(routeStore.get().preferredLanOnly).toBe(true);
    expect(applyRoute).toHaveBeenCalledTimes(1);
    expect(statuses.map((s) => s.state)).toEqual(["pending", "applied"]);

    // Idempotent retry of already-applied version succeeds without re-running apply
    const retryRes = await postRoute(control, CUSTOM_LAN_SETTINGS_ROUTES.preferredLanApply, { version: 1 });
    expect(retryRes.status).toBe(200);
    expect(applyRoute).toHaveBeenCalledTimes(1);

    // Stale/wrong version rejected with HTTP 409
    const staleRes = await postRoute(control, CUSTOM_LAN_SETTINGS_ROUTES.preferredLanApply, { version: 99 });
    expect(staleRes.status).toBe(409);

    control.dispose();
  });

  it("isolates unconfirmed remote candidate from local partial route updates, peer reconnects, and host restarts", async () => {
    const dir = makeTempDir();
    const routeFile = join(dir, "route.json");
    const routeStore = createRemoteNetworkRoutePreferenceStore(routeFile);
    await Effect.runPromise(
      routeStore.set({
        route: "openbot",
        preferredLanAddresses: [],
        preferredLanOnly: false,
      }),
    );
    const policyStore = new SmallPaymentPolicyStore({
      policyPath: join(dir, SMALL_PAYMENT_POLICY_FILE),
      fxCachePath: join(dir, SMALL_PAYMENT_FX_CACHE_FILE),
    });
    const appliedSnapshots: Array<{ route: string; only: boolean; addresses: string[] }> = [];
    const control = createCustomLanSettingsControl({
      remoteNetworkRoute: routeStore,
      smallPaymentPolicy: policyStore,
      applyRemoteNetworkRoute: async () => {
        const cur = routeStore.get();
        appliedSnapshots.push({
          route: cur.route,
          only: cur.preferredLanOnly === true,
          addresses: [...(cur.preferredLanAddresses ?? [])],
        });
      },
      getIncomingConnections: () => [],
      isTailscaleConnected: () => true,
      remoteApplyConfirmTimeoutMs: 5_000,
    });

    // Step 1 stages strict LAN candidate in memory ONLY
    const staged = await Effect.runPromise(
      control.stageRemotePreferredLan({
        preferredLanAddresses: ["192.168.31.86"],
        preferredLanOnly: true,
      }),
    );
    expect(staged.version).toBe(1);
    expect(staged.state.applyStatus).toMatchObject({ state: "pending", version: 1 });

    // Regression 1 (peer reconnect while unconfirmed): active route store getters used by WebRTC host peer
    // (application-services.ts) still observe ONLY the confirmed baseline (strict LAN disabled).
    expect(routeStore.get().preferredLanOnly).toBe(false);
    expect(routeStore.get().preferredLanAddresses).toEqual([]);

    // Regression 2 (host restart while unconfirmed): reloading route.json from disk and creating a fresh
    // controller loads ONLY the confirmed baseline, never the unconfirmed strict LAN candidate.
    const reloadedStore = createRemoteNetworkRoutePreferenceStore(routeFile);
    await Effect.runPromise(reloadedStore.load());
    expect(reloadedStore.get().route).toBe("openbot");
    expect(reloadedStore.get().preferredLanOnly).toBe(false);
    expect(reloadedStore.get().preferredLanAddresses).toEqual([]);
    const restartedControl = createCustomLanSettingsControl({
      remoteNetworkRoute: reloadedStore,
      smallPaymentPolicy: policyStore,
      applyRemoteNetworkRoute: async () => undefined,
      getIncomingConnections: () => [],
      isTailscaleConnected: () => true,
    });
    expect(restartedControl.getPreferredLan().preferredLanOnly).toBe(false);
    expect(restartedControl.getPreferredLan().preferredLanAddresses).toEqual([]);
    expect(restartedControl.getPreferredLan().applyStatus).toMatchObject({ state: "idle", version: 0 });
    await expect(Effect.runPromise(restartedControl.confirmAndApplyRemotePreferredLan(1))).rejects.toBeDefined();
    restartedControl.dispose();

    // Regression 3 (local partial route update while unconfirmed): changing only `route` merges from
    // the active baseline and MUST NOT accidentally persist or apply the unconfirmed strict LAN candidate.
    const afterLocalRoute = await Effect.runPromise(control.setRemoteNetworkRoute({ route: "private" }));
    expect(afterLocalRoute.route).toBe("private");
    expect(afterLocalRoute.preferredLanOnly).toBe(false);
    expect(afterLocalRoute.preferredLanAddresses).toEqual([]);
    expect(afterLocalRoute.applyStatus).toMatchObject({ state: "applied", version: 2 });
    expect(appliedSnapshots).toEqual([{ route: "private", only: false, addresses: [] }]);

    // Late /apply for invalidated version 1 is rejected with 409 Conflict
    const lateApplyRes = await postRoute(control, CUSTOM_LAN_SETTINGS_ROUTES.preferredLanApply, { version: 1 });
    expect(lateApplyRes.status).toBe(409);

    control.dispose();
  });

  it("discards staged candidate and reports failure if remote client confirmation times out or response stream aborts mid-flight", async () => {
    const dir = makeTempDir();
    const routeStore = createRemoteNetworkRoutePreferenceStore(join(dir, "route.json"));
    const policyStore = new SmallPaymentPolicyStore({
      policyPath: join(dir, SMALL_PAYMENT_POLICY_FILE),
      fxCachePath: join(dir, SMALL_PAYMENT_FX_CACHE_FILE),
    });
    const applyRoute = vi.fn(async () => undefined);
    const control = createCustomLanSettingsControl({
      remoteNetworkRoute: routeStore,
      smallPaymentPolicy: policyStore,
      applyRemoteNetworkRoute: applyRoute,
      getIncomingConnections: () => [],
      isTailscaleConnected: () => true,
      remoteApplyConfirmTimeoutMs: 60,
    });

    // Case 1: Client never sends /apply -> active disk store was never written; timeout discards candidate
    const stagedRes = await postRoute(control, CUSTOM_LAN_SETTINGS_ROUTES.preferredLanUpdate, {
      preferredLanAddresses: ["192.168.31.99"],
      preferredLanOnly: true,
    });
    expect(stagedRes.status).toBe(200);
    expect(routeStore.get().preferredLanAddresses ?? []).toEqual([]);
    expect(routeStore.get().preferredLanOnly ?? false).toBe(false);

    await vi.waitFor(() => expect(control.getPreferredLan().applyStatus?.state).toBe("failed"));
    expect(applyRoute).not.toHaveBeenCalled();
    expect(routeStore.get().preferredLanAddresses ?? []).toEqual([]);
    expect(routeStore.get().preferredLanOnly ?? false).toBe(false);
    expect(control.getPreferredLan().applyStatus?.error).toMatch(/timeout/i);

    // Late /apply after timeout discard returns 409
    const lateApply = await postRoute(control, CUSTOM_LAN_SETTINGS_ROUTES.preferredLanApply, { version: 1 });
    expect(lateApply.status).toBe(409);

    // Case 2: Response stream aborts prematurely before writableFinished -> immediate discard
    await expect(
      postRoute(
        control,
        CUSTOM_LAN_SETTINGS_ROUTES.preferredLanUpdate,
        { preferredLanAddresses: ["10.1.1.1"], preferredLanOnly: true },
        { abortResponseMidStream: true },
      ),
    ).rejects.toThrow();

    await vi.waitFor(() => {
      const status = control.getPreferredLan().applyStatus;
      expect(status?.version).toBe(2);
      expect(status?.state).toBe("failed");
    });
    expect(routeStore.get().preferredLanAddresses ?? []).toEqual([]);
    expect(control.getPreferredLan().applyStatus?.error).toMatch(/closed before completion/i);
    control.dispose();
  });

  it("rolls back persisted settings and reports failure when confirmed remote /apply fails", async () => {
    const dir = makeTempDir();
    const routeStore = createRemoteNetworkRoutePreferenceStore(join(dir, "route.json"));
    const policyStore = new SmallPaymentPolicyStore({
      policyPath: join(dir, SMALL_PAYMENT_POLICY_FILE),
      fxCachePath: join(dir, SMALL_PAYMENT_FX_CACHE_FILE),
    });
    let calls = 0;
    const applyRoute = vi.fn(async () => {
      calls += 1;
      if (calls === 1) throw new Error("ICE restart failed");
    });
    const control = createCustomLanSettingsControl({
      remoteNetworkRoute: routeStore,
      smallPaymentPolicy: policyStore,
      applyRemoteNetworkRoute: applyRoute,
      getIncomingConnections: () => [],
      isTailscaleConnected: () => true,
      remoteApplyConfirmTimeoutMs: 5_000,
    });

    const stagedRes = await postRoute(control, CUSTOM_LAN_SETTINGS_ROUTES.preferredLanUpdate, {
      preferredLanAddresses: ["192.168.31.99"],
      preferredLanOnly: true,
    });
    expect(stagedRes.status).toBe(200);

    const applyRes = await postRoute(control, CUSTOM_LAN_SETTINGS_ROUTES.preferredLanApply, { version: 1 });
    expect(applyRes.status).toBe(200);
    const after = decodePreferredLanHostStateResponse(applyRes.body);
    expect(applyRoute).toHaveBeenCalledTimes(2); // failed apply + rollback re-apply
    expect(after.preferredLanAddresses ?? []).toEqual([]);
    expect(after.preferredLanOnly ?? false).toBe(false);
    expect(after.applyStatus?.state).toBe("failed");
    expect(after.applyStatus?.error).toContain("ICE restart failed");
    control.dispose();
  });

  it("preserves pending version 1 on invalid/failing writes, handles Step 2 disk write failure, and rolls back to active baseline A", async () => {
    const dir = makeTempDir();
    const baseStore = createRemoteNetworkRoutePreferenceStore(join(dir, "route.json"));
    await Effect.runPromise(
      baseStore.set({
        route: "private",
        preferredLanAddresses: ["10.0.0.10"],
        preferredLanOnly: true,
      }),
    );

    let failNextSet = false;
    const wrappedStore = {
      get: () => baseStore.get(),
      set: (pref: RemoteNetworkRoutePreference) => {
        if (failNextSet) {
          failNextSet = false;
          return Effect.fail(new PreferenceFileFailure({ cause: new Error("ENOSPC simulated disk failure") }));
        }
        return baseStore.set(pref);
      },
    };

    const policyStore = new SmallPaymentPolicyStore({
      policyPath: join(dir, SMALL_PAYMENT_POLICY_FILE),
      fxCachePath: join(dir, SMALL_PAYMENT_FX_CACHE_FILE),
    });
    let failApply = false;
    const applyRoute = vi.fn(async () => {
      if (failApply) {
        failApply = false;
        throw new Error("route apply failed");
      }
    });
    const control = createCustomLanSettingsControl({
      remoteNetworkRoute: wrappedStore,
      smallPaymentPolicy: policyStore,
      applyRemoteNetworkRoute: applyRoute,
      getIncomingConnections: () => [],
      isTailscaleConnected: () => true,
      remoteApplyConfirmTimeoutMs: 5_000,
    });

    // Save 1 stages B (version 1) in memory while active baseline on disk remains A (10.0.0.10)
    const v1 = await Effect.runPromise(
      control.stageRemotePreferredLan({ preferredLanAddresses: ["10.0.0.20"], preferredLanOnly: true }),
    );
    expect(v1.version).toBe(1);
    expect(v1.state.applyStatus).toMatchObject({ state: "pending", version: 1 });
    expect(wrappedStore.get().preferredLanAddresses).toEqual(["10.0.0.10"]);

    // Invalid second remote stage MUST NOT clear version 1 pending state
    await expect(
      Effect.runPromise(control.stageRemotePreferredLan({ preferredLanAddresses: [], preferredLanOnly: true })),
    ).rejects.toBeDefined();
    expect(control.getPreferredLan().applyStatus).toMatchObject({ state: "pending", version: 1 });

    // Local synchronous set failing on disk also preserves version 1 pending state!
    failNextSet = true;
    await expect(
      Effect.runPromise(control.setPreferredLan({ preferredLanAddresses: ["10.0.0.40"], preferredLanOnly: true })),
    ).rejects.toBeDefined();
    expect(control.getPreferredLan().applyStatus).toMatchObject({ state: "pending", version: 1 });

    // Save 2 replaces staged candidate with C (version 2); active baseline on disk is STILL A (10.0.0.10)
    const v2 = await Effect.runPromise(
      control.stageRemotePreferredLan({ preferredLanAddresses: ["10.0.0.30"], preferredLanOnly: true }),
    );
    expect(v2.version).toBe(2);
    expect(wrappedStore.get().preferredLanAddresses).toEqual(["10.0.0.10"]);

    // If v2 apply fails, it MUST roll back to active baseline A (10.0.0.10), NOT unapplied B (10.0.0.20)!
    failApply = true;
    const afterFail = await Effect.runPromise(control.confirmAndApplyRemotePreferredLan(2));
    expect(afterFail.applyStatus?.state).toBe("failed");
    expect(afterFail.preferredLanAddresses).toEqual(["10.0.0.10"]);
    expect(wrappedStore.get().preferredLanAddresses).toEqual(["10.0.0.10"]);

    // Step 2 disk write failure leaves baseline A intact without invoking applyRemoteNetworkRoute
    const v3 = await Effect.runPromise(
      control.stageRemotePreferredLan({ preferredLanAddresses: ["10.0.0.50"], preferredLanOnly: true }),
    );
    expect(v3.version).toBe(3);
    const applyCallsBefore = applyRoute.mock.calls.length;
    failNextSet = true;
    const afterDiskFail = await Effect.runPromise(control.confirmAndApplyRemotePreferredLan(3));
    expect(afterDiskFail.applyStatus?.state).toBe("failed");
    expect(afterDiskFail.applyStatus?.error).toContain("ENOSPC");
    expect(afterDiskFail.preferredLanAddresses).toEqual(["10.0.0.10"]);
    expect(applyRoute.mock.calls.length).toBe(applyCallsBefore);

    // Subsequent clean stage + confirm succeeds and writes to disk
    const v4 = await Effect.runPromise(
      control.stageRemotePreferredLan({ preferredLanAddresses: ["10.0.0.60"], preferredLanOnly: true }),
    );
    expect(v4.version).toBe(4);
    const v4Applied = await Effect.runPromise(control.confirmAndApplyRemotePreferredLan(4));
    expect(v4Applied.applyStatus).toMatchObject({ state: "applied", version: 4 });
    expect(v4Applied.preferredLanAddresses).toEqual(["10.0.0.60"]);
    expect(wrappedStore.get().preferredLanAddresses).toEqual(["10.0.0.60"]);

    control.dispose();
  });

  it("prevents stale staged version from clobbering a newer write via shared lock", async () => {
    vi.useFakeTimers();
    const dir = makeTempDir();
    const routeStore = createRemoteNetworkRoutePreferenceStore(join(dir, "route.json"));
    const policyStore = new SmallPaymentPolicyStore({
      policyPath: join(dir, SMALL_PAYMENT_POLICY_FILE),
      fxCachePath: join(dir, SMALL_PAYMENT_FX_CACHE_FILE),
    });
    const applyOrder: string[] = [];
    const control = createCustomLanSettingsControl({
      remoteNetworkRoute: routeStore,
      smallPaymentPolicy: policyStore,
      applyRemoteNetworkRoute: async () => {
        applyOrder.push((routeStore.get().preferredLanAddresses ?? []).join(",") || "empty");
      },
      getIncomingConnections: () => [],
      isTailscaleConnected: () => true,
      remoteApplyConfirmTimeoutMs: 100,
    });

    // Version 1 staged (100ms timeout)
    await Effect.runPromise(
      control.stageRemotePreferredLan({ preferredLanAddresses: ["10.0.0.1"], preferredLanOnly: true }),
    );

    // Version 2 immediately overwrites via legacy app.setRemoteNetworkRoute (shared lock!)
    const v2 = await Effect.runPromise(
      control.setRemoteNetworkRoute({
        route: "private",
        preferredLanAddresses: ["10.0.0.2"],
        preferredLanOnly: true,
      }),
    );
    expect(v2.preferredLanAddresses).toEqual(["10.0.0.2"]);
    expect(v2.applyStatus).toMatchObject({ state: "applied", version: 2 });

    // Advance fake clock past version 1's timeout: version 1 must NOT roll back version 2
    await vi.advanceTimersByTimeAsync(200);
    expect(applyOrder).toEqual(["10.0.0.2"]);
    expect(control.getPreferredLan().preferredLanAddresses).toEqual(["10.0.0.2"]);
    control.dispose();
  });

  it("applies local preferred LAN update synchronously and rolls back on failure", async () => {
    const dir = makeTempDir();
    const routeStore = createRemoteNetworkRoutePreferenceStore(join(dir, "route.json"));
    const policyStore = new SmallPaymentPolicyStore({
      policyPath: join(dir, SMALL_PAYMENT_POLICY_FILE),
      fxCachePath: join(dir, SMALL_PAYMENT_FX_CACHE_FILE),
    });
    let shouldFail = true;
    const applyRoute = vi.fn(async () => {
      if (shouldFail) {
        shouldFail = false;
        throw new Error("network apply failed");
      }
    });
    const control = createCustomLanSettingsControl({
      remoteNetworkRoute: routeStore,
      smallPaymentPolicy: policyStore,
      applyRemoteNetworkRoute: applyRoute,
      getIncomingConnections: () => [],
      isTailscaleConnected: () => false,
    });

    await expect(
      Effect.runPromise(control.setPreferredLan({ preferredLanAddresses: ["10.0.0.5"], preferredLanOnly: true })),
    ).rejects.toBeDefined();

    expect(routeStore.get().preferredLanOnly ?? false).toBe(false);
    expect(routeStore.get().preferredLanAddresses ?? []).toEqual([]);
    expect(control.getPreferredLan().applyStatus?.state).toBe("failed");
    control.dispose();
  });

  it("enforces admin role, capability presence, strict LAN validation, and HTTP 409 on stale revision", async () => {
    const dir = makeTempDir();
    const control = createCustomLanSettingsControl({
      remoteNetworkRoute: createRemoteNetworkRoutePreferenceStore(join(dir, "route.json")),
      smallPaymentPolicy: new SmallPaymentPolicyStore({
        policyPath: join(dir, SMALL_PAYMENT_POLICY_FILE),
        fxCachePath: join(dir, SMALL_PAYMENT_FX_CACHE_FILE),
      }),
      applyRemoteNetworkRoute: async () => undefined,
      getIncomingConnections: () => [],
    });

    // Non-admin rejected (403)
    const memberRes = await postRoute(control, CUSTOM_LAN_SETTINGS_ROUTES.smallPaymentGet, {}, { role: "member" });
    expect(memberRes.status).toBe(403);

    // Missing capability rejected (400)
    const noCapRes = await postRoute(control, CUSTOM_LAN_SETTINGS_ROUTES.smallPaymentGet, {}, { hasCapability: false });
    expect(noCapRes.status).toBe(400);

    // Strict LAN with empty addresses rejected with 400
    const badLan = await postRoute(control, CUSTOM_LAN_SETTINGS_ROUTES.preferredLanUpdate, {
      preferredLanAddresses: [],
      preferredLanOnly: true,
    });
    expect(badLan.status).toBe(400);
    expect(JSON.stringify(badLan.body)).toMatch(/at least one/i);

    // Small payment round-trip via remote route + real team-protocol v10 codecs
    const patch = {
      enabled: true,
      maxSingleCny: 300,
      maxPriceIncreasePct: 25,
      allowedAgentIds: ["agent-1"],
      expectedRevision: 0,
    };
    const spCodec = CUSTOM_LAN_SETTINGS_CODECS.get(CUSTOM_LAN_SETTINGS_ROUTES.smallPaymentUpdate);
    expect(spCodec?.request(patch)).toEqual(patch);
    const spRes = await postRoute(control, CUSTOM_LAN_SETTINGS_ROUTES.smallPaymentUpdate, patch);
    expect(spRes.status).toBe(200);
    const saved = decodeSmallPaymentPolicyResponse(spCodec?.response(200, spRes.body));
    expect(saved.enabled).toBe(true);
    expect(saved.maxSingleCny).toBe(300);
    expect(saved.maxPriceIncreasePct).toBe(25);
    expect(saved.allowedAgentIds).toEqual(["agent-1"]);
    expect(saved.revision).toBe(1);

    // Stale expectedRevision rejected with HTTP 409
    const staleRes = await postRoute(control, CUSTOM_LAN_SETTINGS_ROUTES.smallPaymentUpdate, {
      maxSingleCny: 500,
      expectedRevision: 0,
    });
    expect(staleRes.status).toBe(409);
    expect(control.getSmallPaymentPolicy().maxSingleCny).toBe(300);

    control.dispose();
  });

  it("drives 2-phase remote update -> apply in host-admin handler, returning pending ONLY on explicit disconnect errors", async () => {
    const calls: Array<{ route: string; body: unknown }> = [];
    const applied = await executeRemotePreferredLanUpdate(
      { preferredLanAddresses: ["192.168.31.86"], preferredLanOnly: true },
      async (route, body) => {
        calls.push({ route, body });
        if (route === CUSTOM_LAN_SETTINGS_ROUTES.preferredLanUpdate) {
          return {
            route: "private",
            tailscaleConnected: true,
            preferredLanAddresses: [],
            preferredLanOnly: false,
            applyStatus: { state: "pending", version: 4, error: null },
          };
        }
        return {
          route: "private",
          tailscaleConnected: true,
          preferredLanAddresses: ["192.168.31.86"],
          preferredLanOnly: true,
          applyStatus: { state: "applied", version: 4, error: null },
        };
      },
    );
    expect(calls).toEqual([
      {
        route: CUSTOM_LAN_SETTINGS_ROUTES.preferredLanUpdate,
        body: { preferredLanAddresses: ["192.168.31.86"], preferredLanOnly: true },
      },
      {
        route: CUSTOM_LAN_SETTINGS_ROUTES.preferredLanApply,
        body: { version: 4 },
      },
    ]);
    expect(applied.applyStatus?.state).toBe("applied");

    // Helper: run /apply with a given thrown error
    const runApplyError = (thrown: unknown, version = 5) =>
      executeRemotePreferredLanUpdate(
        { preferredLanAddresses: ["192.168.31.86"], preferredLanOnly: true },
        async (route) => {
          if (route === CUSTOM_LAN_SETTINGS_ROUTES.preferredLanUpdate) {
            return {
              route: "private",
              tailscaleConnected: true,
              preferredLanAddresses: [],
              preferredLanOnly: false,
              applyStatus: { state: "pending", version, error: null },
            };
          }
          throw thrown;
        },
      );

    // Non-disconnect errors MUST rethrow (never silently swallowed as pending):
    await expect(runApplyError(new RemoteRequestError(409, "Version conflict", "conflict"))).rejects.toThrow(
      /Version conflict/,
    );
    await expect(
      runApplyError(new RemoteProtocolError("protocol_error", "Invalid preferred LAN response")),
    ).rejects.toThrow(/Invalid preferred LAN response/);
    await expect(runApplyError(new Error("Unexpected decoder bug"))).rejects.toThrow(/Unexpected decoder bug/);
    await expect(runApplyError(new RemoteRequestError(503, "Host overloaded", null))).rejects.toThrow(
      /Host overloaded/,
    );
    await expect(runApplyError(new RemoteRequestError(504, "Request timeout", "remote_timeout"))).rejects.toThrow(
      /Request timeout/,
    );

    // Explicit disconnect errors return staged pending state for UI polling:
    const pendingAfterWebRtcDrop = await runApplyError(
      new RemoteRequestError(503, "Peer disconnected", "remote_disconnected"),
      6,
    );
    expect(pendingAfterWebRtcDrop.applyStatus).toMatchObject({ state: "pending", version: 6 });

    const pendingAfterRawWebRtcDrop = await runApplyError(
      new TeamWebRtcRequestError(503, "remote_disconnected", "Peer disconnected"),
      7,
    );
    expect(pendingAfterRawWebRtcDrop.applyStatus).toMatchObject({ state: "pending", version: 7 });

    const socketReset = new TypeError("fetch failed", {
      cause: Object.assign(new Error("socket hang up"), { code: "ECONNRESET" }),
    });
    expect(isExplicitRemoteDisconnectError(socketReset)).toBe(true);
    const pendingAfterSocketReset = await runApplyError(socketReset, 8);
    expect(pendingAfterSocketReset.applyStatus).toMatchObject({ state: "pending", version: 8 });
  });
});
