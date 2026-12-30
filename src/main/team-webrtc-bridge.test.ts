import { generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { EventEmitter } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  decodeTeamProtocolV2AuthFrame,
  decodeTeamProtocolV2RpcFrame,
  encodeTeamProtocolV2Frame,
  teamProtocolV2AuthenticationTranscript,
} from "@openbot/contracts/team-protocol/webrtc-framing";
import { Effect, Exit } from "effect";
import { afterEach, expect, it, vi } from "vitest";
import { flushMainLog, startMainLog } from "./provider-log";
import { TeamStore } from "./team-store";
import { TeamWebRtcBridge } from "./team-webrtc-bridge";
import { TeamWebRtcClientTransport } from "./team-webrtc-client-transport";
import { hostNetworkCommands, TeamWebRtcHostGateway } from "./team-webrtc-host-gateway";
import { TeamWebRtcHostPeer } from "./team-webrtc-host-peer";
import { TraceFile } from "./trace-file";

interface Command {
  commandId: string;
  peerId: string;
  data?: string;
  channel?: string;
  type: string;
  preferredLanOnly?: boolean;
  preferredLanAddresses?: string[];
}

const renderer = vi.hoisted(() => ({
  dispatch: vi.fn<(data: unknown) => void>(),
  commands: Array.of<Command>(),
  destroy: vi.fn(),
  receive: vi.fn<(command: Command) => void>(),
  acknowledge: vi.fn<(command: Command) => void>(),
}));

vi.mock("electron", () => {
  let port: EventEmitter;
  return {
    BrowserWindow: class {
      loadURL = async () => {};
      destroy = renderer.destroy;
      webContents = {
        setWindowOpenHandler: vi.fn(),
        on: vi.fn(),
        postMessage: () => port.emit("message", { data: { type: "bridge-ready" } }),
      };
    },
    MessageChannelMain: class {
      port1 = Object.assign(new EventEmitter(), {
        start: vi.fn(),
        close: vi.fn(),
        postMessage: (command: Command) => {
          renderer.commands.push(command);
          renderer.receive(command);
        },
      });
      port2 = {};
      constructor() {
        port = this.port1;
        renderer.dispatch.mockImplementation((data) => {
          port.emit("message", { data });
        });
        renderer.acknowledge.mockImplementation(({ commandId }) => {
          this.port1.emit("message", { data: { type: "command-complete", commandId } });
        });
      }
    },
  };
});

afterEach(() => {
  vi.useRealTimers();
  renderer.commands.length = 0;
  renderer.destroy.mockClear();
  renderer.receive.mockReset();
});

function setup(strict: boolean) {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  const bridge = new TeamWebRtcBridge();
  const policy = { strict };
  const network = hostNetworkCommands(
    bridge,
    () => false,
    () => (policy.strict ? ["192.168.1.2"] : ["192.168.1.1"]),
    () => policy.strict,
  );
  const connect = () => Effect.runPromiseExit(network.connect("host", "wss://example.invalid", "ticket"));
  return { bridge, policy, network, connect };
}

it.each([true, false])(
  "holds a queued strict save through registration timeout with disconnect confirmation %s",
  async (confirmed) => {
    const { bridge, policy, network, connect } = setup(false);
    const dispatched = Promise.withResolvers<Command>();
    const recovering = Promise.withResolvers<Command>();
    renderer.receive.mockImplementation((command) => {
      if (command.type === "connect") dispatched.resolve(command);
      if (command.type === "disconnect") recovering.resolve(command);
    });
    const started = connect();
    const late = await dispatched.promise;
    policy.strict = true;
    const saved = vi.fn();
    const applying = Effect.runPromise(network.apply("host")).then(saved);
    await vi.advanceTimersByTimeAsync(15001);
    const disconnect = await recovering.promise;
    renderer.acknowledge(late);
    await vi.advanceTimersByTimeAsync(0);
    expect(saved).not.toHaveBeenCalled();
    if (confirmed) renderer.acknowledge(disconnect);
    else await vi.advanceTimersByTimeAsync(15001);
    expect(Exit.isFailure(await started)).toBe(true);
    await applying;
    expect(renderer.destroy).toHaveBeenCalledTimes(confirmed ? 0 : 1);
    expect(renderer.commands.filter((command) => command.type !== "ping").map((command) => command.type)).toEqual([
      "connect",
      "disconnect",
    ]);
    renderer.receive.mockImplementation(renderer.acknowledge);
    expect(Exit.isSuccess(await connect())).toBe(true);
    expect(renderer.commands.at(-1)).toMatchObject({ preferredLanOnly: true, preferredLanAddresses: ["192.168.1.2"] });
    await Effect.runPromise(bridge.stop());
  },
);

it.each([true, false])("recovers a timed-out strict disable with restore confirmation %s", async (confirmed) => {
  const { bridge, policy, network, connect } = setup(true);
  renderer.receive.mockImplementation(renderer.acknowledge);
  expect(Exit.isSuccess(await connect())).toBe(true);
  const dispatched = Promise.withResolvers<Command>();
  const recovering = Promise.withResolvers<Command>();
  renderer.receive.mockImplementation((command) => {
    if (command.type === "ping") renderer.acknowledge(command);
    else if (command.preferredLanOnly) recovering.resolve(command);
    else dispatched.resolve(command);
  });
  policy.strict = false;
  const result = Effect.runPromiseExit(network.apply("host"));
  const late = await dispatched.promise;
  await vi.advanceTimersByTimeAsync(15001);
  const restore = await recovering.promise;
  expect(restore).toMatchObject({
    type: "set-private-network",
    preferredLanOnly: true,
    preferredLanAddresses: ["192.168.1.2"],
  });
  renderer.acknowledge(late);
  if (confirmed) renderer.acknowledge(restore);
  else await vi.advanceTimersByTimeAsync(15001);
  expect(Exit.isFailure(await result)).toBe(true);
  expect(renderer.destroy).toHaveBeenCalledTimes(confirmed ? 0 : 1);
  renderer.acknowledge(late);
  renderer.receive.mockImplementation(renderer.acknowledge);
  await Effect.runPromise(bridge.stop());
});

function sharedClient(bridge: TeamWebRtcBridge) {
  const keys = generateKeyPairSync("ed25519", {
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
  const unused = () => Effect.die(new Error("Unexpected client operation"));
  const binding = { localFingerprint: "client-fingerprint", remoteFingerprint: "host-fingerprint" };
  const hostId = "remote";
  const sessionId = "remote-session";
  const reply = (frame: Parameters<typeof encodeTeamProtocolV2Frame>[0]) => {
    const data = encodeTeamProtocolV2Frame(frame);
    queueMicrotask(() => bridge.emit("data", hostId, "rpc", data));
  };
  const receive = (command: Command) => {
    renderer.acknowledge(command);
    if (command.type === "connect") {
      bridge.emit("signalReady", command.peerId);
      if (command.peerId === hostId) bridge.emit("connected", hostId, binding);
    }
    if (command.channel !== "rpc" || !command.data) return;
    if (!command.data.includes('"type":"auth-')) {
      const request = decodeTeamProtocolV2RpcFrame(command.data);
      if (request.type === "request")
        reply({
          version: 2,
          type: "response",
          requestId: request.requestId,
          error: { code: "not_found", message: "Unavailable", retryable: false, status: 404 },
        });
      return;
    }
    const frame = decodeTeamProtocolV2AuthFrame(command.data);
    if (frame.type === "auth-init") {
      const hostNonce = randomBytes(32).toString("base64url");
      const transcript = teamProtocolV2AuthenticationTranscript({
        hostId,
        sessionId,
        ticket: frame.ticket,
        clientPublicKey: frame.clientPublicKey,
        clientNonce: frame.clientNonce,
        hostNonce,
        clientFingerprint: binding.localFingerprint,
        hostFingerprint: binding.remoteFingerprint,
      });
      reply({
        version: 2,
        type: "auth-ready",
        clientNonce: frame.clientNonce,
        hostNonce,
        signature: sign(null, Buffer.from(transcript), keys.privateKey).toString("base64url"),
      });
    } else if (frame.type === "auth-complete")
      reply({ version: 2, type: "auth-confirmed", clientNonce: frame.clientNonce, hostNonce: frame.hostNonce });
  };
  const transport = new TeamWebRtcClientTransport({
    bridge,
    listHosts: () =>
      Effect.succeed([
        {
          hostId,
          name: "Remote",
          logoKey: null,
          devicePublicKey: keys.publicKey,
          keyHandovers: [],
          authEpoch: 1,
          membershipId: "member",
          role: "owner" as const,
        },
      ]),
    startSession: () => Effect.succeed({ hostId, sessionId, expiresAt: Date.now() + 86400000 }),
    issueTicket: () =>
      Effect.succeed({ ticket: "remote-ticket", expiresAt: Date.now() + 180000, signalUrl: "wss://remote.invalid" }),
    endSession: () => Effect.void,
    createInvite: unused,
    listInvites: unused,
    previewInvite: unused,
    acceptInvite: unused,
    revokeInvite: unused,
    listMembers: unused,
    updateMember: unused,
    removeMember: unused,
    removeOwnedHost: unused,
    setHostHidden: unused,
    getPrincipalId: () => "account",
    controlPlaneUrl: "https://account.invalid/",
    downloadHostLogo: unused,
    transferDirectory: "unused",
  });
  transport.pinHostKey(hostId, keys.publicKey);
  return { transport, receive };
}

it("disconnects the published host and authenticated client after both policy commands time out", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
  const bridge = new TeamWebRtcBridge();
  const { transport, receive } = sharedClient(bridge);
  renderer.receive.mockImplementation(receive);
  const failure = vi.fn();
  let strict = true;
  const gateway = new TeamWebRtcHostGateway({
    bridge,
    store: new TeamStore("unused"),
    appVersion: "0.93.0",
    transferDirectory: "unused",
    preferredLanAddresses: () => ["192.168.1.2"],
    preferredLanOnly: () => strict,
    onSignalRecoveryFailure: failure,
  });
  const publish = () =>
    Effect.runPromise(
      gateway.start({ hostId: "host", signalUrl: "wss://example.invalid", ticket: "host-ticket", localApiPort: 1 }),
    );
  await publish();
  await Effect.runPromise(transport.connect("remote"));
  vi.spyOn(TeamWebRtcHostPeer.prototype, "activeSessionId", "get").mockReturnValue("incoming-session");
  bridge.emit("incoming", "inbound", {
    hostId: "host",
    connectionId: "connection",
    sessionId: "incoming-session",
    membershipId: "member",
    userId: "user",
    role: "member",
    sessionExpiresAt: Date.now() + 60000,
  });
  bridge.emit("incomingRoute", "inbound", {
    policy: "preferred-only",
    status: "selected",
    path: "p2p",
    preferred: true,
    hostAddress: "192.168.1.2",
    deviceAddress: "192.168.1.3",
  });
  expect(gateway.getIncomingConnections()).toHaveLength(1);
  expect(gateway.isPublished()).toBe(true);
  expect(transport.isConnected("remote")).toBe(true);
  const disconnected: string[] = [];
  bridge.on("disconnected", (id) => disconnected.push(id));
  const dispatched = Promise.withResolvers<void>();
  renderer.receive.mockImplementation((command) => {
    if (command.type === "set-private-network") dispatched.resolve();
    else receive(command);
  });
  strict = false;
  const result = Effect.runPromiseExit(gateway.applyNetworkRoute());
  await dispatched.promise;
  await vi.advanceTimersByTimeAsync(30002);
  expect(Exit.isFailure(await result)).toBe(true);
  expect(renderer.destroy).toHaveBeenCalledOnce();
  expect(disconnected.sort()).toEqual(["host", "remote"]);
  expect(failure).toHaveBeenCalledOnce();
  expect(gateway.isPublished()).toBe(false);
  expect(gateway.getIncomingConnections()).toEqual([]);
  expect(transport.isConnected("remote")).toBe(false);
  strict = true;
  renderer.receive.mockImplementation(receive);
  await Effect.runPromise(transport.connect("remote"));
  await Effect.runPromise(gateway.stop());
  await publish();
  expect(gateway.isPublished()).toBe(true);
  expect(transport.isConnected("remote")).toBe(true);
  expect(renderer.commands.filter((command) => command.type === "connect" && command.peerId === "host")).toHaveLength(
    2,
  );
  await Effect.runPromise(transport.stop());
  await Effect.runPromise(gateway.dispose());
  await Effect.runPromise(bridge.stop());
});

it("writes validated session counters to the main log and bounded trace", async () => {
  const directory = await mkdtemp(join(tmpdir(), "openbot-ice-"));
  const trace = new TraceFile({ directory });
  startMainLog(directory);
  const bridge = new TeamWebRtcBridge({
    recordIceTrace: (span) => trace.record(span),
    directOnly: (id) => id === "target",
  });
  renderer.receive.mockImplementation((command) => renderer.acknowledge(command));
  try {
    for (const id of ["target", "other"]) await Effect.runPromise(bridge.prepareSignal(id, "wss://example.invalid"));
    expect(renderer.commands.filter((c) => c.type === "prepare-signal").map((c) => "directOnly" in c)).toEqual([
      true,
      false,
    ]);
    const message = {
      type: "ice-metrics",
      side: "client",
      iceStage: "failed",
      iceSession: crypto.randomUUID(),
      iceMetrics: { requestsSent: 7 },
    };
    renderer.dispatch(message);
    expect(() => renderer.dispatch({ ...message, iceMetrics: { unsafe: 1 } })).toThrow();
    await Effect.runPromise(flushMainLog());
    await Effect.runPromise(trace.flush());
    for (const file of ["main/main.log", "trace.ndjson"]) {
      const content = await readFile(join(directory, file), "utf8");
      expect(content).toContain("requestsSent");
      expect(content).not.toContain("unsafe");
    }
  } finally {
    await Effect.runPromise(bridge.stop());
    await Effect.runPromise(trace.close());
    await rm(directory, { recursive: true, force: true });
  }
});
