import { EventEmitter } from "node:events";
import { join } from "node:path";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { type IceServer, SIGNAL_HOME_WATCH_CAPABILITY } from "@openbot/contracts/signal-protocol/messages";
import type { RemoteMemberRole } from "@openbot/contracts/signal-protocol/ticket";
import { sourceText } from "@openbot/i18n/source";
import { createOpenBotLogger } from "@openbot/logging";
import {
  type IceCandidateTally,
  iceCandidateTallyText,
  iceServerErrorDetail,
  isIceMetricKey,
  knownIceCandidateRoute,
} from "@openbot/team-client/ice-diagnostics";
import { Deferred, Effect, Exit, Fiber, Scope } from "effect";
import { BrowserWindow, MessageChannelMain, type MessagePortMain, webContents } from "electron";
import { z } from "zod";
import { RemoteWorkflowError, remoteCall, remoteDecode } from "./remote-service-effects";
import type { TraceSpan } from "./trace-file";

export type TeamWebRtcChannel = "rpc" | "events" | "files" | "desktop";

export interface IncomingWebRtcRoute {
  policy: "openbot" | "private" | "preferred-only";
  status: "selected" | "blocked" | "no-configured-candidate";
  hostAddress: string | undefined;
  deviceAddress: string | undefined;
  path: "p2p" | "relay" | undefined;
  preferred: boolean | undefined;
}

interface TeamWebRtcBridgeEvents {
  accountProfileChanged: [peerId: string];
  accountServersChanged: [peerId: string];
  signalReady: [peerId: string];
  signalOpen: TeamWebRtcBridgeEvents["signalReady"];
  remoteCandidates: [peerId: string, candidates: number, privateOnly: boolean];
  hostWaiting: [peerId: string, homeWatch: boolean];
  signalHeld: [peerId: string, retryInMs: number];
  signalClosed: [peerId: string, code: string, terminal: boolean];
  signalGoAway: [peerId: string, withinMs: number];
  incoming: [
    peerId: string,
    connection: {
      hostId: string;
      connectionId: string;
      sessionId: string;
      userId: string;
      membershipId: string;
      role: RemoteMemberRole | "peer";
      sessionExpiresAt: number;
    },
  ];
  connected: [peerId: string, binding?: { localFingerprint: string; remoteFingerprint: string }];
  disconnected: [peerId: string];
  pathLost: [peerId: string];
  pathRestored: [peerId: string];
  data: [peerId: string, channel: TeamWebRtcChannel, data: string | ArrayBuffer];
  progress: [peerId: string];
  egressOpen: [peerId: string];
  egressClosed: [peerId: string];
  egressData: [peerId: string, data: string | ArrayBuffer];
  path: [peerId: string, path: "p2p" | "relay", overWebSocket: boolean];
  incomingRoute: [peerId: string, route: IncomingWebRtcRoute];
  error: [peerId: string, code: string, message: string, terminal?: boolean];
  iceServers: [peerId: string, servers: IceServer[]];
}

interface TeamWebRtcBridgeOptions {
  directOnly?: (peerId: string) => boolean;
  recordIceTrace?: (span: TraceSpan) => void;
  developmentUrl?: string | null | undefined;
  iceTransportPolicy?: "all" | "relay";
  prepareWindow?: () => void;
  hostedAppVersion?: string | undefined;
  idleTeardownMs?: number | undefined;
}

const iceServerSchema = z
  .object({
    urls: z.union([z.string(), z.array(z.string())]),
    username: z.string().optional(),
    credential: z.string().optional(),
  })
  .transform(
    ({ urls, username, credential }): IceServer => ({
      urls,
      ...(username === undefined ? {} : { username }),
      ...(credential === undefined ? {} : { credential }),
    }),
  ) satisfies z.ZodType<IceServer>;
const candidateCountSchema = z.number().int().nonnegative().max(10_000);
const iceCandidateTallySchema = z.object({
  host: candidateCountSchema,
  srflx: candidateCountSchema,
  prflx: candidateCountSchema,
  relay: candidateCountSchema,
  private: candidateCountSchema,
  tailscale: candidateCountSchema,
}) satisfies z.ZodType<IceCandidateTally>;
const bridgeMessageSchema = z
  .object({
    type: z.string().optional(),
    commandId: z.string().optional(),
    peerId: z.string().optional(),
    hostId: z.string().optional(),
    channel: z.enum(["rpc", "events", "files", "desktop"]).optional(),
    data: z.union([z.string(), z.instanceof(ArrayBuffer)]).optional(),
    path: z.enum(["p2p", "relay"]).optional(),
    route: z.string().optional(),
    side: z.enum(["host", "client"]).optional(),
    url: z.string().optional(),
    errorCode: z.number().int().optional(),
    errorText: z.string().optional(),
    iceSession: z.string().uuid().optional(),
    iceStage: z
      .enum(["failed", "connected", "changed", "applied", "checking", "closed", "error", "disconnected", "complete"])
      .optional(),
    iceMetrics: z
      .record(z.string().refine(isIceMetricKey), z.number().int().min(0).max(2147483647))
      .refine((value) => Object.keys(value).length <= 1024)
      .optional(),
    routePolicy: z.enum(["openbot", "private", "preferred-only"]).optional(),
    routeStatus: z.enum(["selected", "blocked", "no-configured-candidate"]).optional(),
    hostAddress: z.string().max(253).optional(),
    deviceAddress: z.string().max(253).optional(),
    preferred: z.boolean().optional(),
    code: z.string().optional(),
    message: z.string().optional(),
    terminal: z.boolean().optional(),
    connectionId: z.string().optional(),
    sessionId: z.string().optional(),
    userId: z.string().optional(),
    membershipId: z.string().optional(),
    role: z.enum(["owner", "admin", "member", "peer"]).optional(),
    sessionExpiresAt: z.number().int().positive().optional(),
    localFingerprint: z.string().min(1).max(256).optional(),
    remoteFingerprint: z.string().min(1).max(256).optional(),
    iceServers: z.array(iceServerSchema).optional(),
    retryInMs: z.number().nonnegative().optional(),
    withinMs: z.number().int().nonnegative().optional(),
    capabilities: z.array(z.string()).optional(),
    candidates: z.number().int().nonnegative().optional(),
    privateOnly: z.boolean().optional(),
    privateNetwork: z.boolean().optional(),
    wasConnected: z.boolean().optional(),
    localCandidates: iceCandidateTallySchema.optional(),
    remoteCandidates: iceCandidateTallySchema.optional(),
    pairId: z.string().optional(),
    received: z.number().nonnegative().optional(),
    lanes: z.number().int().nonnegative().optional(),
  })
  .loose();
type BridgeMessage = z.infer<typeof bridgeMessageSchema>;

function isBridgeChannel(value: unknown): value is "rpc" | "events" | "files" | "desktop" {
  return value === "rpc" || value === "events" || value === "files" || value === "desktop";
}

function isBridgeData(value: unknown): value is string | ArrayBuffer {
  return typeof value === "string" || value instanceof ArrayBuffer;
}

function parseBridgeMessage(value: unknown): BridgeMessage {
  if (isDynamicRecord(value)) {
    const type = value.type;
    if (type === "data") {
      if (
        Object.keys(value).length === 4 &&
        typeof value.peerId === "string" &&
        isBridgeChannel(value.channel) &&
        isBridgeData(value.data)
      ) {
        return { type: "data", peerId: value.peerId, channel: value.channel, data: value.data };
      }
    } else if (type === "command-complete") {
      if (Object.keys(value).length === 2 && typeof value.commandId === "string") {
        return { type: "command-complete", commandId: value.commandId };
      }
    } else if (type === "egress-data") {
      if (Object.keys(value).length === 3 && typeof value.peerId === "string" && isBridgeData(value.data)) {
        return { type: "egress-data", peerId: value.peerId, data: value.data };
      }
    } else if (type === "transport-progress") {
      if (Object.keys(value).length === 2 && typeof value.peerId === "string") {
        return { type: "transport-progress", peerId: value.peerId };
      }
    }
  }
  return bridgeMessageSchema.parse(value);
}

type BridgeCommand =
  | {
      type: "connect";
      peerId: string;
      signalUrl: string;
      token: string;
      peer: "host" | "client";
      iceTransportPolicy: "all" | "relay";
      directOnly?: boolean;
      privateNetwork?: boolean;
      preferredLanAddresses?: string[];
      preferredLanOnly?: boolean;
      waitForHost?: boolean;
      appVersion?: string;
    }
  | {
      type: "prepare-signal";
      directOnly?: boolean;
      peerId: string;
      signalUrl: string;
      iceTransportPolicy: "all" | "relay";
    }
  | { type: "move-signal"; peerId: string; signalUrl: string; token: string }
  | {
      type: "set-private-network";
      peerId: string;
      privateNetwork: boolean;
      preferredLanAddresses: string[];
      preferredLanOnly: boolean;
    }
  | {
      type:
        | "disconnect"
        | "disconnect-peer"
        | "renew-host-signal"
        | "close"
        | "open-egress"
        | "close-egress"
        | "read-link"
        | "ping";
      peerId: string;
    }
  | { type: "send-egress"; peerId: string; data: string | ArrayBuffer }
  | { type: "send"; peerId: string; channel: TeamWebRtcChannel; data: string | ArrayBuffer; deflate?: boolean }
  | { type: "send-batch"; peerId: string; channel: TeamWebRtcChannel; items: ArrayBuffer[] };

const COMMAND_TIMEOUT_MS = 15_000;
const EGRESS_SEND_COMMAND_TIMEOUT_MS = 75_000;
const LIVENESS_INTERVAL_MS = 30_000;
const LIVENESS_MISSES = 2;
const IDLE_TEARDOWN_MS = 2 * 60_000;

const iceLogger = createOpenBotLogger("team-ice-metrics");
const logger = createOpenBotLogger("team-webrtc-bridge");

export interface TeamWebRtcLinkReading {
  pairId: string;
  received: number;
}

export class TeamWebRtcBridge extends EventEmitter<TeamWebRtcBridgeEvents> {
  readonly #options: TeamWebRtcBridgeOptions;
  readonly #pending = new Map<string, Deferred.Deferred<void, RemoteWorkflowError>>();
  #window: BrowserWindow | null = null;
  #port: MessagePortMain | null = null;
  #ready: Fiber.Fiber<void, RemoteWorkflowError> | null = null;
  #scope = Scope.makeUnsafe();
  #stopping: Deferred.Deferred<void, RemoteWorkflowError> | null = null;
  readonly #iceServers = new Map<string, IceServer[]>();
  readonly #linkReadings = new Map<string, TeamWebRtcLinkReading>();
  readonly #bulkLanes = new Map<string, number>();
  readonly #peers = new Set<string>();
  #lostWindow: BrowserWindow | null = null;
  #idleTeardownTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: TeamWebRtcBridgeOptions = {}) {
    super();
    this.#options = options;
  }

  readonly start = Effect.fn("TeamWebRtcBridge.start")(function* (this: TeamWebRtcBridge) {
    this.#cancelIdleTeardown();
    if (this.#stopping) yield* Deferred.await(this.#stopping);
    if (this.#ready) return yield* Fiber.join(this.#ready);
    const ready = yield* Effect.forkIn(this.#start(), this.#scope, { startImmediately: false });
    this.#ready = ready;
    ready.addObserver((exit) => {
      if (Exit.isFailure(exit) && this.#ready === ready) {
        this.#reset(sourceText("error.remote.bridgeStartFailed"));
        this.#ready = null;
      }
    });
    yield* Fiber.join(ready);
  }).bind(this);

  readonly connect = Effect.fn("TeamWebRtcBridge.connect")(function* (
    this: TeamWebRtcBridge,
    input: {
      peerId: string;
      signalUrl: string;
      token: string;
      peer: "host" | "client";
      privateNetwork?: boolean;
      preferredLanAddresses?: string[];
      preferredLanOnly?: boolean;
      waitForHost?: boolean;
    },
  ) {
    this.#cancelIdleTeardown();
    yield* this.start();
    this.#peers.add(input.peerId);
    const { hostedAppVersion, iceTransportPolicy = "all" } = this.#options;
    yield* this.#command({
      type: "connect",
      ...input,
      ...(input.peer === "client" && this.#options.directOnly?.(input.peerId) ? { directOnly: true } : {}),
      iceTransportPolicy,
      ...(input.peer === "host" && hostedAppVersion ? { appVersion: hostedAppVersion } : {}),
    });
  }).bind(this);

  readonly moveSignal = Effect.fn("TeamWebRtcBridge.moveSignal")(function* (
    this: TeamWebRtcBridge,
    input: { peerId: string; signalUrl: string; token: string },
  ) {
    this.#cancelIdleTeardown();
    yield* this.start();
    yield* this.#command({ type: "move-signal", ...input });
  }).bind(this);

  readonly setPrivateNetwork = Effect.fn("TeamWebRtcBridge.setPrivateNetwork")(function* (
    this: TeamWebRtcBridge,
    peerId: string,
    privateNetwork: boolean,
    preferredLanAddresses: string[] = [],
    preferredLanOnly = false,
  ) {
    yield* this.#command({
      type: "set-private-network",
      peerId,
      privateNetwork,
      preferredLanAddresses,
      preferredLanOnly,
    });
  }).bind(this);

  readonly prepareSignal = (peerId: string, signalUrl: string): Effect.Effect<void, RemoteWorkflowError> =>
    this.start().pipe(
      Effect.andThen(() =>
        this.#command({
          type: "prepare-signal",
          ...(this.#options.directOnly?.(peerId) ? { directOnly: true } : {}),
          signalUrl,
          peerId,
          iceTransportPolicy: this.#options.iceTransportPolicy ?? "all",
        }),
      ),
      Effect.withSpan("TeamWebRtcBridge.prepareSignal"),
    );

  readonly disconnect = Effect.fn("TeamWebRtcBridge.disconnect")(function* (this: TeamWebRtcBridge, peerId: string) {
    this.#peers.delete(peerId);
    yield* (this.#port ? this.#command({ type: "disconnect", peerId }) : Effect.void).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          if (this.#peers.size === 0) this.#scheduleIdleTeardown();
        }),
      ),
    );
  }).bind(this);

  readonly disconnectHost = Effect.fn("TeamWebRtcBridge.disconnectHost")(function* (
    this: TeamWebRtcBridge,
    peerId: string,
  ) {
    yield* this.#command({ type: "disconnect", peerId });
    this.#peers.delete(peerId);
  }).bind(this);

  readonly disconnectPeer = Effect.fn("TeamWebRtcBridge.disconnectPeer")(function* (
    this: TeamWebRtcBridge,
    peerId: string,
  ) {
    if (this.#port) yield* this.#command({ type: "disconnect-peer", peerId });
  }).bind(this);

  readonly send = Effect.fn("TeamWebRtcBridge.send")(function* (
    this: TeamWebRtcBridge,
    peerId: string,
    channel: TeamWebRtcChannel,
    data: string | ArrayBuffer,
    deflate = false,
  ) {
    yield* this.start();
    yield* this.#command(
      deflate ? { type: "send", peerId, channel, data, deflate } : { type: "send", peerId, channel, data },
    );
  }).bind(this);

  readonly sendBatch = Effect.fn("TeamWebRtcBridge.sendBatch")(function* (
    this: TeamWebRtcBridge,
    peerId: string,
    channel: TeamWebRtcChannel,
    items: ArrayBuffer[],
  ) {
    if (items.length === 0) return;
    if (!this.#port && this.send !== this.#nativeSend) {
      for (const item of items) yield* this.send(peerId, channel, item);
      return;
    }
    yield* this.start();
    yield* this.#command({ type: "send-batch", peerId, channel, items });
  }).bind(this);

  readonly #nativeSend = this.send;

  readonly readLink = Effect.fn("TeamWebRtcBridge.readLink")(function* (
    this: TeamWebRtcBridge,
    peerId: string,
  ): Effect.fn.Return<TeamWebRtcLinkReading | null, RemoteWorkflowError> {
    if (!this.#port) return null;
    this.#linkReadings.delete(peerId);
    yield* this.#command({ type: "read-link", peerId });
    const reading = this.#linkReadings.get(peerId) ?? null;
    this.#linkReadings.delete(peerId);
    return reading;
  }).bind(this);

  readonly openEgress = Effect.fn("TeamWebRtcBridge.openEgress")(function* (this: TeamWebRtcBridge, peerId: string) {
    yield* this.#command({ type: "open-egress", peerId });
  }).bind(this);

  readonly closeEgress = Effect.fn("TeamWebRtcBridge.closeEgress")(function* (this: TeamWebRtcBridge, peerId: string) {
    if (this.#port) yield* this.#command({ type: "close-egress", peerId });
  }).bind(this);

  readonly sendEgress = Effect.fn("TeamWebRtcBridge.sendEgress")(function* (
    this: TeamWebRtcBridge,
    peerId: string,
    data: string | ArrayBuffer,
  ) {
    yield* this.#command({ type: "send-egress", peerId, data });
  }).bind(this);

  readonly renewHostSignal = Effect.fn("TeamWebRtcBridge.renewHostSignal")(function* (this: TeamWebRtcBridge) {
    if (this.#port) yield* this.#command({ type: "renew-host-signal", peerId: "all" });
  }).bind(this);

  getIceServers(peerId: string): IceServer[] {
    if (this.#options.directOnly?.(peerId)) return [];
    return structuredClone(this.#iceServers.get(peerId) ?? []);
  }

  hasParallelLanes(peerId: string): boolean {
    return (this.#bulkLanes.get(peerId) ?? 0) > 0;
  }

  readonly stop = (mode: "graceful" | "immediate" = "graceful") => this.#shutdown(mode);

  readonly #shutdown = Effect.fn("TeamWebRtcBridge.stop")(function* (
    this: TeamWebRtcBridge,
    mode: "graceful" | "immediate",
  ) {
    this.#cancelIdleTeardown();
    if (this.#stopping) return yield* Deferred.await(this.#stopping);
    const affected = mode === "immediate" ? [...this.#peers] : [];
    const stopping = Deferred.makeUnsafe<void, RemoteWorkflowError>();
    this.#stopping = stopping;
    yield* Effect.gen({ self: this }, function* () {
      if (mode !== "immediate" && this.#port)
        yield* this.#command({ type: "close", peerId: "all" }).pipe(Effect.ignore);
      this.#ready = null;
      yield* Scope.close(this.#scope, Exit.void);
      yield* remoteDecode(() => this.#reset(sourceText("error.remote.bridgeStopped")));
      this.#scope = Scope.makeUnsafe();
    }).pipe(
      Effect.onExit((exit) =>
        Effect.gen({ self: this }, function* () {
          yield* Deferred.done(stopping, exit);
          if (this.#stopping === stopping) this.#stopping = null;
        }),
      ),
    );
    this.#notifyDisconnected(affected);
  }, Effect.uninterruptible).bind(this);

  #cancelIdleTeardown(): void {
    if (this.#idleTeardownTimer) clearTimeout(this.#idleTeardownTimer);
    this.#idleTeardownTimer = null;
  }

  #scheduleIdleTeardown(): void {
    this.#cancelIdleTeardown();
    const delay = this.#options.idleTeardownMs ?? IDLE_TEARDOWN_MS;
    if (delay <= 0 || this.#peers.size > 0 || this.#stopping || (!this.#window && !this.#ready)) return;
    this.#idleTeardownTimer = setTimeout(() => {
      this.#idleTeardownTimer = null;
      if (this.#peers.size > 0 || this.#stopping || (!this.#window && !this.#ready)) return;
      if (this.#pending.size > 0) {
        this.#scheduleIdleTeardown();
        return;
      }
      Effect.runFork(this.stop().pipe(Effect.ignore));
    }, delay);
    this.#idleTeardownTimer.unref?.();
  }

  #notifyDisconnected(peers: readonly string[]): void {
    for (const peerId of peers) this.emit("disconnected", peerId);
  }

  #reset(message: string): void {
    this.#cancelIdleTeardown();
    const port = this.#port;
    this.#port = null;
    port?.close();
    this.#window?.destroy();
    this.#window = null;
    this.#lostWindow?.destroy();
    this.#lostWindow = null;
    this.#iceServers.clear();
    this.#bulkLanes.clear();
    this.#peers.clear();
    this.#failPending(message);
  }

  #failPending(message: string): void {
    for (const pending of this.#pending.values()) {
      Deferred.doneUnsafe(pending, Effect.fail(new RemoteWorkflowError({ cause: new Error(message) })));
    }
    this.#pending.clear();
  }

  readonly #start = Effect.fn("TeamWebRtcBridge.load")(function* (this: TeamWebRtcBridge) {
    yield* remoteDecode(() => this.#options.prepareWindow?.());
    const window = yield* remoteDecode(
      () =>
        new BrowserWindow({
          show: false,
          webPreferences: {
            preload: join(__dirname, "../preload/teamWebrtc.cjs"),
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
            webSecurity: true,
            backgroundThrottling: false,
          },
        }),
    );
    this.#window = window;
    this.#lostWindow?.destroy();
    this.#lostWindow = null;
    yield* remoteDecode(() => window.webContents.setWindowOpenHandler(() => ({ action: "deny" })));
    yield* remoteCall(() =>
      this.#options.developmentUrl
        ? window.loadURL(new URL("team-webrtc.html", `${this.#options.developmentUrl}/`).toString())
        : window.loadURL("openbot-app://app/team-webrtc.html"),
    );
    const { port1, port2 } = yield* remoteDecode(() => new MessageChannelMain());
    this.#port = port1;
    const ready = Deferred.makeUnsafe<void, RemoteWorkflowError>();
    const listener = (event: { data: unknown }) => {
      if (this.#port !== port1) return;
      const message = parseBridgeMessage(event.data);
      this.#handleMessage(message);
      if (message.type === "bridge-ready") Deferred.doneUnsafe(ready, Effect.void);
    };
    const lost = (reason: string) => {
      if (this.#port !== port1) return;
      logger.warn(`The Team WebRTC bridge stopped (${reason}). The next connection starts it again.`);
      const peers = [...this.#peers];
      this.#ready = null;
      this.#window = null;
      this.#reset(sourceText("error.remote.bridgeStopped"));
      this.#lostWindow = window;
      Deferred.doneUnsafe(
        ready,
        Effect.fail(new RemoteWorkflowError({ cause: new Error(sourceText("error.remote.bridgeStopped")) })),
      );
      if (!this.#stopping) this.#notifyDisconnected(peers);
    };
    yield* remoteDecode(() => {
      port1.on("message", listener);
      port1.on("close", () => lost("port closed"));
      window.webContents.on("render-process-gone", (_event, details) => lost(details.reason));
      port1.start();
    });
    yield* Effect.gen(function* () {
      yield* remoteDecode(() => window.webContents.postMessage("openbot-team-webrtc-port", null, [port2]));
      yield* Deferred.await(ready).pipe(
        Effect.timeoutOrElse({
          duration: 10_000,
          orElse: () =>
            Effect.fail(new RemoteWorkflowError({ cause: new Error(sourceText("error.remote.bridgeDidNotStart")) })),
        }),
      );
    }).pipe(
      Effect.onExit((exit) =>
        Exit.isFailure(exit) ? remoteDecode(() => port1.off("message", listener)).pipe(Effect.orDie) : Effect.void,
      ),
    );
    yield* Effect.forkIn(this.#watch(window, port1).pipe(Effect.ignore), this.#scope);
  });

  readonly #watch = Effect.fn("TeamWebRtcBridge.watch")(function* (
    this: TeamWebRtcBridge,
    window: BrowserWindow,
    port: MessagePortMain,
  ) {
    let misses = 0;
    while (this.#port === port) {
      yield* Effect.sleep(LIVENESS_INTERVAL_MS);
      if (this.#port !== port) return;
      const answered = yield* this.#command({ type: "ping", peerId: "all" }).pipe(
        Effect.as(true),
        Effect.orElseSucceed(() => false),
      );
      if (this.#port !== port) return;
      misses = answered ? 0 : misses + 1;
      if (misses < LIVENESS_MISSES) continue;
      const stopped = yield* remoteDecode(() => {
        if (this.#port !== port || window.webContents.isDestroyed()) return true;
        const processId = window.webContents.getOSProcessId();
        const shared = webContents
          .getAllWebContents()
          .some(
            (other) => other !== window.webContents && !other.isDestroyed() && other.getOSProcessId() === processId,
          );
        if (shared) return false;
        logger.warn(
          `The Team WebRTC bridge did not answer ${LIVENESS_MISSES} checks. It stops, and the next connection starts it again.`,
        );
        if (processId > 0) process.kill(processId, "SIGKILL");
        else window.webContents.forcefullyCrashRenderer();
        return true;
      });
      if (stopped) return;
      this.#failPending(sourceText("error.remote.bridgeCommandFailed"));
      if (misses === LIVENESS_MISSES)
        logger.warn("The Team WebRTC bridge does not answer. It shares its process with another window, so it stays.");
    }
  });

  readonly #command = Effect.fn("TeamWebRtcBridge.command")(function* (this: TeamWebRtcBridge, command: BridgeCommand) {
    const port = this.#port;
    if (!port) return yield* new RemoteWorkflowError({ cause: new Error(sourceText("error.remote.bridgeNotReady")) });
    const commandId = crypto.randomUUID();
    yield* Effect.acquireUseRelease(
      Effect.sync(() => {
        const pending = Deferred.makeUnsafe<void, RemoteWorkflowError>();
        this.#pending.set(commandId, pending);
        return pending;
      }),
      (pending) =>
        Effect.gen(function* () {
          yield* remoteDecode(() => port.postMessage({ ...command, commandId }));
          if (command.type === "send" || command.type === "send-batch") return yield* Deferred.await(pending);
          yield* Deferred.await(pending).pipe(
            Effect.timeoutOrElse({
              duration: command.type === "send-egress" ? EGRESS_SEND_COMMAND_TIMEOUT_MS : COMMAND_TIMEOUT_MS,
              orElse: () =>
                Effect.fail(
                  new RemoteWorkflowError({
                    cause: new Error(sourceText("error.remote.bridgeCommandTimeout", { command: command.type })),
                  }),
                ),
            }),
          );
        }),
      () =>
        Effect.sync(() => {
          this.#pending.delete(commandId);
        }),
    );
  });

  #handleMessage(message: BridgeMessage): void {
    if (
      message.type === "ice-metrics" &&
      message.iceMetrics &&
      message.iceSession &&
      message.side &&
      message.iceStage
    ) {
      const summary = JSON.stringify({
        session: message.iceSession,
        side: message.side,
        stage: message.iceStage,
        counts: message.iceMetrics,
      });
      iceLogger.warn(`WebRTC ICE ${summary}`);
      this.#options.recordIceTrace?.({
        kind: "connect",
        name: "webrtc-ice",
        durationMs: message.iceMetrics.elapsedMs ?? 0,
        outcome: summary,
      });
      return;
    }
    if ((message.type === "command-complete" || message.type === "command-error") && message.commandId) {
      const pending = this.#pending.get(message.commandId);
      if (!pending) return;
      this.#pending.delete(message.commandId);
      Deferred.doneUnsafe(
        pending,
        message.type === "command-complete"
          ? Effect.void
          : Effect.fail(
              new RemoteWorkflowError({
                cause: new Error(message.message ?? sourceText("error.remote.bridgeCommandFailed")),
              }),
            ),
      );
      return;
    }
    if (!message.peerId) return;
    if (
      message.type === "incoming-peer" &&
      message.hostId &&
      message.connectionId &&
      message.sessionId &&
      message.userId &&
      message.membershipId &&
      message.role &&
      message.sessionExpiresAt
    ) {
      this.emit("incoming", message.peerId, {
        hostId: message.hostId,
        connectionId: message.connectionId,
        sessionId: message.sessionId,
        userId: message.userId,
        membershipId: message.membershipId,
        role: message.role,
        sessionExpiresAt: message.sessionExpiresAt,
      });
    } else if (message.type === "account-profile-changed") this.emit("accountProfileChanged", message.peerId);
    else if (message.type === "account-servers-changed") this.emit("accountServersChanged", message.peerId);
    else if (message.type === "signal-open" || message.type === "signal-ready") {
      const stage = message.type === "signal-open" ? "signalOpen" : "signalReady";
      this.emit(stage, message.peerId);
    } else if (message.type === "remote-candidates" && message.candidates !== undefined)
      this.emit("remoteCandidates", message.peerId, message.candidates, message.privateOnly === true);
    else if (message.type === "host-waiting")
      this.emit("hostWaiting", message.peerId, message.capabilities?.includes(SIGNAL_HOME_WATCH_CAPABILITY) === true);
    else if (message.type === "signal-held" && message.retryInMs !== undefined)
      this.emit("signalHeld", message.peerId, message.retryInMs);
    else if (message.type === "signal-closed" && message.code)
      this.emit("signalClosed", message.peerId, message.code, message.terminal === true);
    else if (message.type === "signal-go-away" && message.withinMs !== undefined)
      this.emit("signalGoAway", message.peerId, message.withinMs);
    else if (message.type === "bulk-lanes" && message.lanes !== undefined) {
      if (message.lanes > 0) this.#bulkLanes.set(message.peerId, message.lanes);
      else this.#bulkLanes.delete(message.peerId);
    } else if (message.type === "peer-connected" && message.localFingerprint && message.remoteFingerprint)
      this.emit("connected", message.peerId, {
        localFingerprint: message.localFingerprint,
        remoteFingerprint: message.remoteFingerprint,
      });
    else if (message.type === "peer-disconnected") {
      this.#iceServers.delete(message.peerId);
      this.#bulkLanes.delete(message.peerId);
      this.emit("disconnected", message.peerId);
    } else if (message.type === "peer-path-lost") this.emit("pathLost", message.peerId);
    else if (message.type === "peer-path-restored") this.emit("pathRestored", message.peerId);
    else if (message.type === "ice-path" && message.path) {
      logger.info(
        `WebRTC ${message.side ?? "unknown"} connection uses ${message.path}: ${knownIceCandidateRoute(message.route)}.`,
      );
      this.emit("path", message.peerId, message.path, message.route === "websocket");
    } else if (message.type === "ice-failed" && message.localCandidates && message.remoteCandidates) {
      const details = [
        `WebRTC ${message.side ?? "unknown"} connection failed.`,
        `Local candidates: ${iceCandidateTallyText(message.localCandidates)}.`,
        `Remote candidates: ${iceCandidateTallyText(message.remoteCandidates)}.`,
      ];
      if (message.privateNetwork !== undefined)
        details.push(`Private network: ${message.privateNetwork ? "on" : "off"}.`);
      if (message.wasConnected !== undefined)
        details.push(`Previously connected: ${message.wasConnected ? "yes" : "no"}.`);
      logger.warn(details.join(" "));
    } else if (message.type === "ice-candidate-error" && message.errorCode !== undefined)
      logger.warn(
        `WebRTC ${message.side ?? "unknown"} connection cannot use ${iceServerErrorDetail(message.url ?? "", message.errorCode, message.errorText ?? "")}`,
      );
    else if (message.type === "incoming-route" && message.routePolicy && message.routeStatus) {
      this.emit("incomingRoute", message.peerId, {
        policy: message.routePolicy,
        status: message.routeStatus,
        hostAddress: message.hostAddress,
        deviceAddress: message.deviceAddress,
        path: message.path,
        preferred: message.preferred,
      });
    } else if (message.type === "ice-servers" && message.iceServers) {
      this.#iceServers.set(message.peerId, message.iceServers);
      this.emit("iceServers", message.peerId, structuredClone(message.iceServers));
    } else if (message.type === "data" && message.channel && message.data !== undefined)
      this.emit("data", message.peerId, message.channel, message.data);
    else if (message.type === "transport-progress") this.emit("progress", message.peerId);
    else if (message.type === "link-reading" && message.pairId !== undefined && message.received !== undefined)
      this.#linkReadings.set(message.peerId, { pairId: message.pairId, received: message.received });
    else if (message.type === "egress-open") this.emit("egressOpen", message.peerId);
    else if (message.type === "egress-closed") this.emit("egressClosed", message.peerId);
    else if (message.type === "egress-data" && message.data !== undefined)
      this.emit("egressData", message.peerId, message.data);
    else if (message.type === "peer-error")
      this.emit(
        "error",
        message.peerId,
        message.code ?? "webrtc_error",
        message.message ?? sourceText("error.remote.webRtcFailed"),
        message.terminal === true,
      );
  }
}
