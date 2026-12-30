import { isString } from "@openbot/contracts/runtime-values";
import { decodeSignalServerMessage } from "@openbot/contracts/signal-protocol/decode";
import {
  SIGNAL_CLIENT_RECONNECT_GRACE_MS,
  SIGNAL_HOME_WATCH_CAPABILITY,
  SIGNAL_NO_READY_CLOSE_CODE,
  SIGNAL_PROTOCOL_VERSION,
  SIGNAL_TEAM_RELAY_CAPABILITY,
  SIGNAL_TURN_CREDENTIAL_TTL_SECONDS,
  SIGNAL_TURN_REFRESH_INTERVAL_MS,
  type SignalClientMessage,
  type SignalServerMessage,
} from "@openbot/contracts/signal-protocol/messages";
import { BROWSER_EGRESS_CHANNEL } from "@openbot/contracts/team-protocol/browser-egress-v1";
import { TEAM_PROTOCOL_V2_CHANNELS } from "@openbot/contracts/team-protocol/v2";
import { sourceText } from "@openbot/i18n/source";
import { encodeTeamWebRtcPayload, TeamWebRtcPayloadDecoder } from "@openbot/team-client";
import {
  BulkWebRtcPool,
  FILES_CHANNEL_LOW_BYTES,
  PacedChannelSender,
  readFileControlFrame,
  TEAM_BULK_SIGNAL_CHANNEL,
} from "@openbot/team-client/bulk-webrtc-pool";
import {
  expectRemoteDescription,
  queueEarlyIceCandidate,
  takeEarlyIceCandidates,
} from "@openbot/team-client/ice-candidates";
import {
  type IceCandidateTally,
  iceCandidateRoute,
  isPrivateHostCandidate,
  tallyIceCandidates,
} from "@openbot/team-client/ice-diagnostics";
import {
  REMOTE_REQUEST_MAX_WAIT_MILLISECONDS,
  TRANSPORT_PROGRESS_MIN_BYTES,
} from "@openbot/team-client/remote-path-watch";
import { TEAM_RELAY_DELAY_MS, TeamRelay } from "@openbot/team-client/team-relay";
import { IceMetrics } from "./team-webrtc-metrics";
import {
  canUseTeamRelay,
  isPreferredLanCandidate,
  isStrictLanPairAllowed,
  splitLanCandidates,
} from "./team-webrtc-preferred-lan";
import { privateNetworkSdp } from "./team-webrtc-private-network";

export interface BridgeCommand {
  commandId: string;
  type:
    | "connect"
    | "prepare-signal"
    | "disconnect"
    | "disconnect-peer"
    | "send"
    | "send-batch"
    | "restart-ice"
    | "renew-host-signal"
    | "move-signal"
    | "set-private-network"
    | "open-egress"
    | "close-egress"
    | "send-egress"
    | "close"
    | "read-link"
    | "ping";
  peerId: string;
  signalUrl?: string;
  token?: string;
  peer?: "host" | "client";
  iceTransportPolicy?: "all" | "relay";
  directOnly?: boolean;
  privateNetwork?: boolean;
  preferredLanAddresses?: string[];
  preferredLanOnly?: boolean;
  waitForHost?: boolean;
  appVersion?: string;
  channel?: "rpc" | "events" | "files" | "desktop";
  data?: string | ArrayBuffer;
  items?: ArrayBuffer[];
  deflate?: boolean;
}

interface MainBridgeMessage {
  iceSession?: string;
  iceStage?:
    | "failed"
    | "connected"
    | "changed"
    | "applied"
    | "checking"
    | "closed"
    | "error"
    | "disconnected"
    | "complete";
  iceMetrics?: Record<string, number>;
  type: string;
  commandId?: string;
  peerId?: string;
  hostId?: string;
  channel?: "rpc" | "events" | "files" | "desktop";
  data?: string | ArrayBuffer;
  path?: "p2p" | "relay";
  route?: string;
  side?: "host" | "client";
  url?: string;
  errorCode?: number;
  errorText?: string;
  code?: string;
  message?: string;
  terminal?: boolean;
  connectionId?: string | null;
  sessionId?: string;
  userId?: string;
  membershipId?: string;
  role?: "owner" | "admin" | "member" | "peer";
  sessionExpiresAt?: number;
  localFingerprint?: string;
  remoteFingerprint?: string;
  iceServers?: RTCIceServer[];
  retryInMs?: number;
  withinMs?: number;
  capabilities?: string[];
  candidates?: number;
  privateOnly?: boolean;
  privateNetwork?: boolean;
  wasConnected?: boolean;
  localCandidates?: IceCandidateTally;
  remoteCandidates?: IceCandidateTally;
  pairId?: string;
  received?: number;
  lanes?: number;
  routePolicy?: "openbot" | "private" | "preferred-only";
  routeStatus?: "selected" | "blocked" | "no-configured-candidate";
  hostAddress?: string;
  deviceAddress?: string;
  preferred?: boolean;
}

interface PeerState {
  id: string;
  signalHost: PeerState | null;
  clients: Map<string, PeerState>;
  role: "host" | "client";
  signalUrl: string;
  token: string;
  resumeToken: string | null;
  resumeFrom: string | null;
  socket: WebSocket | null;
  connectionId: string | null;
  peerConnection: RTCPeerConnection | null;
  transport: "rtc" | "relay" | null;
  relay: TeamRelay | null;
  relayTimer: number | null;
  relayPending: boolean;
  rtcSetupFailed: boolean;
  stopWaitingForRtc: (() => void) | null;
  relayEgress: boolean;
  relayBytes: number;
  iceServers: RTCIceServer[];
  iceTransportPolicy: "all" | "relay";
  directOnly: boolean;
  privateNetwork: boolean;
  preferredLanAddresses: readonly string[];
  preferredLan: PreferredLanAttempt | null;
  preferredLanOnly: boolean;
  strictLanCandidateSent: boolean;
  lastIncomingRoute: string | null;
  waitForHost: boolean;
  appVersion: string | null;
  channels: Partial<Record<"rpc" | "events" | "files" | "desktop", RTCDataChannel>>;
  payloadDecoders: Partial<Record<"rpc" | "events" | "files" | "desktop", TeamWebRtcPayloadDecoder>>;
  filesSender: PacedChannelSender | null;
  bulkPool: BulkWebRtcPool | null;
  egress: RTCDataChannel | null;
  egressChain: Promise<void>;
  reconnectAttempt: number;
  reconnectTimer: number | null;
  turnRefreshTimer: number | null;
  turnRefreshDueAt: number;
  signalRenewTimer: number | null;
  hostWaitTimer: number | null;
  signalReadyTimer: number | null;
  signalProbeTimer: number | null;
  disconnectedTimer: number | null;
  iceRestartPending: boolean;
  iceRestarting: { promise: Promise<void>; current: () => boolean } | null;
  iceRestarts: number;
  restartIceOnReady: boolean;
  pathLost: boolean;
  signalChain: Promise<void>;
  unconfirmedSessions: Map<string, number>;
  reconfirmClockStartedAt: number | null;
  reconfirmTimer: number | null;
  rpcAwaiting: number;
  rpcSentAt: number;
  transportProgressTimer: number | null;
  receivedOnPath: { connection: RTCPeerConnection | TeamRelay; bytes: number } | null;
  preparedOffer: boolean;
  preparedIceAt: number;
  closed: boolean;
}

interface PreferredLanAttempt {
  current: () => boolean;
  addresses: readonly string[];
  local: RTCIceCandidateInit[];
  remote: RTCIceCandidateInit[];
  timer: number | null;
  sentPreferred: boolean;
  connected: boolean;
}

const PREFERRED_LAN_WINDOW_MS = 2_000;
const MAX_DEFERRED_LAN_CANDIDATES = 128;
const SIGNAL_RENEW_DELAY_MS = 8_000;
const HOST_WAIT_RENEW_MS = 60_000;
const DISCONNECT_GRACE_MS = 15_000;
const SIGNAL_READY_DEADLINE_MS = 30_000;
const SIGNAL_PROBE_INTERVAL_MS = 60_000;
const RELAYED_FRAME_DEADLINE_MS = 30_000;
const SIGNAL_HOLD_SPREAD_MS = 5_000;
export const CLIENT_RECONFIRM_MS = SIGNAL_CLIENT_RECONNECT_GRACE_MS + 60_000;

const peers = new Map<string, PeerState>();
const remoteCandidateCounts = new WeakMap<RTCPeerConnection, { count: number; privateOnly: boolean }>();
const sdpChains = new WeakMap<RTCPeerConnection, Promise<void>>();
const localIceOwners = new WeakMap<RTCPeerConnection, () => boolean>();
const readySockets = new WeakMap<PeerState, WebSocket | null>();
const restartedHostIce = new WeakMap<RTCPeerConnection, string | null>();
const connectedPeers = new WeakSet<RTCPeerConnection>();
const announcedPeers = new WeakSet<RTCPeerConnection>();
const reportedIceFailures = new WeakSet<RTCPeerConnection>();
let signalRetryAt = 0;

const signalWarmups = new Map<string, SignalWarmup>();
const SIGNAL_WARMUP_TIMEOUT = 30_000;

interface PreparedPeer {
  signalUrl: string;
  state: PeerState;
  iceAt: number;
  timer: number;
}
const ICE_SERVERS_REUSE_MS = (SIGNAL_TURN_CREDENTIAL_TTL_SECONDS * 1_000) / 2;
const knownIceServers = new Map<
  string,
  { signalUrl: string; iceTransportPolicy: "all" | "relay"; iceServers: RTCIceServer[]; at: number }
>();
const preparedPeers = new Map<string, PreparedPeer>();
const dataChannelNames = ["rpc", "events", "files", "desktop"] as const;
const DATA_CHANNEL_QUEUE_BYTES = 1024 * 1024;
const DATA_CHANNEL_LOW_BYTES = 256 * 1024;
const EVENT_CHANNEL_QUEUE_BYTES = 64 * 1024;
const EVENT_CHANNEL_LOW_BYTES = 16 * 1024;
const EGRESS_QUEUE_BYTES = 4 * 1024 * 1024;
const TRANSPORT_PROGRESS_INTERVAL_MS = 1_000;
const CHANNEL_STALL_MS = 60_000;
const CHANNEL_DRAIN_CHECK_MS = 1_000;
const queuedBytes = new WeakMap<RTCDataChannel, number>();
const lastOrderedSend = new WeakMap<RTCDataChannel, Promise<void>>();
const maximumIceRestarts = 10;
let mainPort: MessagePort;

const receiveMainPort = (event: MessageEvent): void => {
  if (event.source !== window || event.data !== "openbot-team-webrtc-port") return;
  const port = event.ports[0];
  if (!port) throw new Error("The Team WebRTC message port is missing.");
  window.removeEventListener("message", receiveMainPort);
  mainPort = port;
  mainPort.onmessage = (event: MessageEvent<BridgeCommand>) => void handleCommand(event.data);
  mainPort.start();
  post({ type: "bridge-ready" });
};
window.addEventListener("message", receiveMainPort);

window.addEventListener("online", () => {
  for (const state of peers.values()) if (!state.signalHost) renewSignal(state);
});

async function handleCommand(command: BridgeCommand): Promise<void> {
  try {
    if (command.type === "connect") {
      if (
        !command.signalUrl ||
        !command.token ||
        !command.peer ||
        (command.iceTransportPolicy !== "all" && command.iceTransportPolicy !== "relay")
      )
        throw new Error("The WebRTC connection command is invalid.");
      const warmSocket = signalWarmups.get(command.peerId)?.finish(command.signalUrl);
      const directOnly = command.peer === "client" && command.directOnly === true;
      if (directOnly) knownIceServers.delete(command.peerId);
      const preparedPeer =
        command.peer === "client" && !directOnly
          ? takePreparedPeer(command.peerId, command.signalUrl, command.iceTransportPolicy)
          : null;
      disconnect(command.peerId);
      const fresh = newPeerState({
        id: command.peerId,
        role: command.peer,
        signalUrl: command.signalUrl,
        token: command.token,
        directOnly,
        iceTransportPolicy: directOnly ? "all" : command.iceTransportPolicy,
        privateNetwork: command.peer === "host" && command.privateNetwork === true,
        preferredLanAddresses: command.preferredLanAddresses ?? [],
        preferredLanOnly: command.peer === "host" && command.preferredLanOnly === true,
        waitForHost: command.peer === "client" && command.waitForHost === true,
        appVersion: command.peer === "host" ? (command.appVersion ?? null) : null,
      });
      const state = preparedPeer ? adoptPreparedPeer(preparedPeer, fresh) : fresh;
      peers.set(state.id, state);
      connectSignal(state, warmSocket);
    } else if (command.type === "prepare-signal") {
      const { signalUrl, peerId } = command;
      if (!signalUrl) throw new Error("The WebRTC connection command is invalid.");
      if (!peers.has(peerId)) {
        signalWarmups.get(peerId)?.finish();
        if (Date.now() >= signalRetryAt) signalWarmups.set(peerId, new SignalWarmup(peerId, signalUrl));
      }
      if (command.directOnly) {
        knownIceServers.delete(peerId);
        dropPreparedPeer(peerId);
      } else if (command.iceTransportPolicy === "all" || command.iceTransportPolicy === "relay")
        preparePeer(peerId, signalUrl, command.iceTransportPolicy);
    } else if (command.type === "disconnect") {
      disconnect(command.peerId);
    } else if (command.type === "disconnect-peer") {
      const state = requirePeer(command.peerId);
      if (state.signalHost) disconnect(state.id);
      else disconnectPeerConnection(state);
    } else if (command.type === "send") {
      const state = requirePeer(command.peerId);
      const { channel, data } = command;
      if (!channel || data === undefined) throw new Error(sourceText("error.remote.channelNotOpen"));
      const deflate = command.deflate === true && (channel === "rpc" || channel === "events");
      if (channel === "rpc") awaitRpcAnswer(state);
      try {
        if (state.relay?.open) await state.relay.send(channel, data, deflate);
        else {
          const rtc = state.channels[channel];
          if (rtc?.readyState !== "open") throw new Error(sourceText("error.remote.channelNotOpen"));
          if (channel === "desktop") await sendInOrder(state, rtc, data);
          else if (channel === "files" && data instanceof ArrayBuffer) await sendFileBinary(state, rtc, data);
          else {
            if (channel === "files" && typeof data === "string") {
              const control = readFileControlFrame(data);
              if (control?.type === "file-complete") {
                await state.bulkPool?.flushTransfer(control.transferId);
                await state.filesSender?.flushTransfer(control.transferId);
              } else if (control?.type === "file-cancel") {
                state.bulkPool?.dropTransfer(control.transferId);
              }
            }
            await sendChannelPayload(state, rtc, data, deflate);
          }
        }
      } catch (error) {
        if (channel === "rpc") stopAwaitingRpcAnswer(state);
        throw error;
      }
    } else if (command.type === "send-batch") {
      const state = requirePeer(command.peerId);
      const { channel, items } = command;
      if (!channel || !Array.isArray(items)) throw new Error(sourceText("error.remote.channelNotOpen"));
      if (state.relay?.open) {
        for (const item of items) await state.relay.send(channel, item, false);
      } else {
        const rtc = state.channels[channel];
        if (rtc?.readyState !== "open") throw new Error(sourceText("error.remote.channelNotOpen"));
        for (const item of items) {
          if (channel === "files") await sendFileBinary(state, rtc, item);
          else await sendChannelPayload(state, rtc, item, false);
        }
      }
    } else if (command.type === "open-egress") {
      const state = requirePeer(command.peerId);
      if (state.role !== "client") throw new Error(sourceText("error.remote.channelNotOpen"));
      if (state.relay?.open) {
        const relay = state.relay;
        if (!state.relayEgress) {
          setRelayEgress(state, true);
          await relay.send("egress", "open").catch((error: unknown) => {
            if (state.relay === relay) setRelayEgress(state, false);
            throw error;
          });
        }
      } else if (!state.peerConnection || state.channels.rpc?.readyState !== "open")
        throw new Error(sourceText("error.remote.channelNotOpen"));
      else if (!state.egress || state.egress.readyState === "closing" || state.egress.readyState === "closed")
        bindEgressChannel(state, state.peerConnection.createDataChannel(BROWSER_EGRESS_CHANNEL, { ordered: true }));
    } else if (command.type === "close-egress") {
      const state = peers.get(command.peerId);
      if (state?.relay?.open && state.relayEgress) {
        setRelayEgress(state, false);
        await state.relay.send("egress", "close");
      } else state?.egress?.close();
    } else if (command.type === "send-egress") {
      const state = requirePeer(command.peerId);
      const channel = state.egress;
      const data = command.data;
      if (data === undefined) throw new Error(sourceText("error.remote.channelNotOpen"));
      if (state.relay?.open && state.relayEgress) await state.relay.send("egress", data);
      else {
        if (channel?.readyState !== "open") throw new Error(sourceText("error.remote.channelNotOpen"));
        const sent = state.egressChain.then(async () => {
          await waitForWritableChannel(channel, EGRESS_QUEUE_BYTES);
          if (channel.readyState !== "open" || !strictLanDataAllowed(state))
            throw new Error(sourceText("error.remote.channelNotOpen"));
          sendQueued(channel, data);
        });
        state.egressChain = sent.catch(() => undefined);
        await sent;
      }
    } else if (command.type === "read-link") {
      const state = requirePeer(command.peerId);
      const reading = await readLink(state);
      if (reading) post({ type: "link-reading", peerId: state.id, ...reading });
    } else if (command.type === "restart-ice") {
      await restartIce(requirePeer(command.peerId));
    } else if (command.type === "renew-host-signal") {
      for (const state of peers.values()) if (state.role === "host" && !state.signalHost) renewSignal(state);
    } else if (command.type === "move-signal") {
      const state = peers.get(command.peerId);
      if (
        !command.signalUrl ||
        !command.token ||
        !state ||
        state.signalHost ||
        state.closed ||
        (state.role === "client" && (state.peerConnection || state.transport))
      )
        throw new Error("The WebRTC connection command is invalid.");
      if (state.role === "host") moveSignal(state, command.signalUrl, command.token);
      else moveClientSignal(state, command.signalUrl, command.token);
    } else if (command.type === "set-private-network") {
      const host = requirePeer(command.peerId);
      setNetworkRoute(
        host,
        command.privateNetwork === true,
        command.preferredLanAddresses ?? [],
        command.preferredLanOnly === true,
      );
    } else if (command.type === "close") {
      for (const warmup of signalWarmups.values()) warmup.finish();
      for (const peerId of [...preparedPeers.keys()]) dropPreparedPeer(peerId);
      knownIceServers.clear();
      for (const peerId of [...peers.keys()]) disconnect(peerId);
    }
    post({ type: "command-complete", commandId: command.commandId });
  } catch (error) {
    post({
      type: "command-error",
      commandId: command.commandId,
      message: commandFailureText(error),
    });
  }
}

function newPeerState(
  input: Pick<
    PeerState,
    | "id"
    | "role"
    | "signalUrl"
    | "token"
    | "iceTransportPolicy"
    | "directOnly"
    | "privateNetwork"
    | "waitForHost"
    | "preferredLanAddresses"
    | "preferredLanOnly"
    | "appVersion"
  >,
): PeerState {
  return {
    id: input.id,
    signalHost: null,
    clients: new Map(),
    role: input.role,
    signalUrl: input.signalUrl,
    token: input.token,
    resumeToken: null,
    resumeFrom: null,
    socket: null,
    connectionId: null,
    peerConnection: null,
    transport: null,
    relay: null,
    relayTimer: null,
    relayPending: false,
    rtcSetupFailed: false,
    stopWaitingForRtc: null,
    relayEgress: false,
    relayBytes: 0,
    iceServers: [],
    iceTransportPolicy: input.iceTransportPolicy,
    directOnly: input.directOnly,
    privateNetwork: input.privateNetwork,
    preferredLanAddresses: input.preferredLanAddresses,
    preferredLanOnly: input.preferredLanOnly,
    preferredLan: null,
    strictLanCandidateSent: false,
    lastIncomingRoute: null,
    waitForHost: input.waitForHost,
    appVersion: input.appVersion,
    channels: {},
    payloadDecoders: {},
    filesSender: null,
    bulkPool: null,
    egress: null,
    egressChain: Promise.resolve(),
    reconnectAttempt: 0,
    reconnectTimer: null,
    turnRefreshTimer: null,
    turnRefreshDueAt: 0,
    signalRenewTimer: null,
    hostWaitTimer: null,
    signalReadyTimer: null,
    signalProbeTimer: null,
    disconnectedTimer: null,
    iceRestartPending: false,
    iceRestarting: null,
    iceRestarts: 0,
    restartIceOnReady: false,
    pathLost: false,
    signalChain: Promise.resolve(),
    unconfirmedSessions: new Map(),
    reconfirmClockStartedAt: null,
    reconfirmTimer: null,
    rpcAwaiting: 0,
    rpcSentAt: 0,
    transportProgressTimer: null,
    receivedOnPath: null,
    preparedOffer: false,
    preparedIceAt: 0,
    closed: false,
  };
}

function commandFailureText(error: unknown): string {
  return error instanceof Error && error.name === "Error"
    ? error.message
    : sourceText("error.remote.webRtcCommandFailed");
}

class SignalFrames {
  #delayOnPolicyClose = true;

  read(data: unknown, peer?: PeerState): SignalServerMessage | null {
    if (!isString(data)) return null;
    let frame: SignalServerMessage | null;
    try {
      frame = decodeSignalServerMessage(JSON.parse(data));
    } catch {
      if (peer) failSignalProtocol(peer);
      return null;
    }
    if (frame?.type === "error") this.#delayOnPolicyClose = frame.code === "rate_limited";
    return frame;
  }

  closed(code: number): void {
    if (code === 1008 && this.#delayOnPolicyClose) signalRetryAt = Date.now() + 60_000;
  }
}

class SignalWarmup {
  readonly #peer: string;
  readonly #url: string;
  readonly #connection: WebSocket;
  readonly #events = new AbortController();
  readonly #timeout: number;
  #received = false;
  readonly #frames = new SignalFrames();

  constructor(peer: string, url: string) {
    this.#peer = peer;
    this.#url = url;
    this.#connection = new WebSocket(url);
    const cancel = () => {
      this.finish();
    };
    this.#timeout = window.setTimeout(cancel, SIGNAL_WARMUP_TIMEOUT);
    const options = { signal: this.#events.signal };
    this.#connection.addEventListener("error", cancel, options);
    this.#connection.addEventListener("open", () => announceSignal(peer), options);
    this.#connection.addEventListener(
      "message",
      ({ data }) => {
        this.#received = true;
        this.#frames.read(data);
      },
      options,
    );
    this.#connection.addEventListener(
      "close",
      ({ code }) => {
        this.#frames.closed(code);
        cancel();
      },
      options,
    );
  }

  finish(target?: string): WebSocket | null {
    if (signalWarmups.get(this.#peer) !== this) return null;
    signalWarmups.delete(this.#peer);
    this.#events.abort();
    window.clearTimeout(this.#timeout);
    const socket = this.#connection;
    if (target === this.#url && !this.#received) {
      switch (socket.readyState) {
        case WebSocket.CONNECTING:
        case WebSocket.OPEN:
          return socket;
      }
    }
    socket.close(1000, "Peer stopped");
    return null;
  }
}

function announceSignal(peerId: string): void {
  post({ type: "signal-open", peerId });
}

function preparePeer(peerId: string, signalUrl: string, iceTransportPolicy: "all" | "relay"): void {
  if (peers.has(peerId)) return;
  dropPreparedPeer(peerId);
  const known = knownIceServers.get(peerId);
  if (
    !known ||
    known.signalUrl !== signalUrl ||
    known.iceTransportPolicy !== iceTransportPolicy ||
    Date.now() - known.at >= ICE_SERVERS_REUSE_MS
  )
    return;
  const state = newPeerState({
    id: peerId,
    role: "client",
    signalUrl,
    token: "",
    iceTransportPolicy,
    directOnly: false,
    privateNetwork: false,
    preferredLanAddresses: [],
    preferredLanOnly: false,
    waitForHost: false,
    appVersion: null,
  });
  state.iceServers = known.iceServers;
  state.preparedOffer = true;
  const connection = createPeerConnection(state, state.iceServers);
  for (const name of dataChannelNames) createDataChannel(state, connection, name);
  const prepared: PreparedPeer = {
    signalUrl,
    state,
    iceAt: known.at,
    timer: window.setTimeout(() => {
      if (preparedPeers.get(peerId) === prepared) dropPreparedPeer(peerId);
    }, SIGNAL_WARMUP_TIMEOUT),
  };
  preparedPeers.set(peerId, prepared);
  void serializeSdp(connection, async () => {
    const offer = await connection.createOffer();
    if (state.peerConnection === connection) await applyDescription(state, connection, "local", offer);
  }).catch(() => {
    if (preparedPeers.get(peerId) === prepared) dropPreparedPeer(peerId);
  });
}

function takePreparedPeer(peerId: string, signalUrl: string, iceTransportPolicy: "all" | "relay"): PreparedPeer | null {
  const prepared = preparedPeers.get(peerId);
  if (!prepared) return null;
  preparedPeers.delete(peerId);
  clearTimeout(prepared.timer);
  const connection = prepared.state.peerConnection;
  const usable =
    prepared.signalUrl === signalUrl &&
    prepared.state.iceTransportPolicy === iceTransportPolicy &&
    connection !== null &&
    connection.signalingState !== "closed" &&
    connection.connectionState !== "failed";
  if (usable) return prepared;
  discardPeerConnection(prepared.state);
  return null;
}

function dropPreparedPeer(peerId: string): void {
  const prepared = takePreparedPeer(peerId, "", "all");
  if (prepared) discardPeerConnection(prepared.state);
}

function adoptPreparedPeer({ state: prepared, iceAt }: PreparedPeer, fresh: PeerState): PeerState {
  return Object.assign(prepared, {
    ...fresh,
    peerConnection: prepared.peerConnection,
    iceServers: prepared.iceServers,
    channels: prepared.channels,
    payloadDecoders: prepared.payloadDecoders,
    filesSender: prepared.filesSender,
    bulkPool: prepared.bulkPool,
    preparedOffer: true,
    preparedIceAt: iceAt,
  });
}

function discardPeerConnection(state: PeerState): void {
  const bulkPool = state.bulkPool;
  state.bulkPool = null;
  state.filesSender = null;
  bulkPool?.close();
  if (bulkPool && !state.closed) post({ type: "bulk-lanes", peerId: state.id, lanes: 0 });
  clearLanAttempt(state);
  state.strictLanCandidateSent = false;
  const egress = state.egress;
  state.egress = null;
  egress?.close();
  if (egress && !state.closed) post({ type: "egress-closed", peerId: state.id });
  const connection = state.peerConnection;
  if (connection) observe(state, connection, "closed");
  state.preparedOffer = false;
  state.peerConnection = null;
  state.channels = {};
  for (const decoder of Object.values(state.payloadDecoders)) decoder?.reset();
  state.payloadDecoders = {};
  connection?.close();
}

function connectSignal(state: PeerState, warmSocket?: WebSocket | null): void {
  if (state.closed || state.socket !== null) {
    warmSocket?.close(1000, "Peer stopped");
    return;
  }
  if (signalRetryAt > Date.now()) {
    warmSocket?.close(1000, "Signal retry pending");
    scheduleSignalReconnect(state);
    return;
  }
  const socket = warmSocket ?? new WebSocket(state.signalUrl);
  state.socket = socket;
  if (state.role === "host") state.signalChain = Promise.resolve();
  const sendHello = () => {
    const hello: SignalClientMessage = {
      type: "hello",
      version: SIGNAL_PROTOCOL_VERSION,
      peer: state.role,
      token: state.resumeToken ?? state.token,
      goAway: true,
      ...(state.role === "host" ? { multiplex: true, peerClients: true } : {}),
      ...(canUseTeamRelay(state) ? { teamRelay: true } : {}),
      ...(state.role === "client" && !state.resumeToken && state.resumeFrom ? { resumeFrom: state.resumeFrom } : {}),
      ...(state.waitForHost ? { waitForHost: true } : {}),
      ...(state.appVersion ? { appVersion: state.appVersion } : {}),
    };
    socket.send(JSON.stringify(hello));
    if (state.role === "host") markClientsUnconfirmed(state);
    awaitSignalReady(state, socket);
  };

  const alreadyOpen = warmSocket?.readyState === WebSocket.OPEN;
  if (!alreadyOpen) {
    socket.addEventListener(
      "open",
      () => {
        announceSignal(state.id);
        sendHello();
      },
      { once: true },
    );
  }
  const frames = new SignalFrames();
  socket.addEventListener("message", (event) => {
    if (state.closed || state.socket !== socket) return;
    const message = frames.read(event.data, state);
    if (!message) return;
    if (message.type === "team-relay-unavailable") {
      if (state.connectionId === message.connectionId && state.relayPending && !state.relay && !state.transport)
        relayLost(state, false);
      return;
    }
    if (message.type === "team-relay-grant" && acceptRelayGrant(state, message)) return;
    state.signalChain = state.signalChain
      .then(async () => {
        if (!state.closed && state.socket === socket) await processSignalFrame(state, message);
      })
      .catch(() => {
        if (state.closed || state.socket !== socket || state.transport === "relay") return;
        if (
          (message.type === "ready" || message.type === "answer" || message.type === "ice-candidate") &&
          waitForRelayAfterRtcError(state)
        )
          return;
        failPeer(state);
      })
      .then(() => {
        if (state.socket === socket) probeSignalLater(state);
      });
  });
  socket.addEventListener("close", (event) => {
    if (state.socket !== socket) return;
    if (state.iceRestarting) state.restartIceOnReady = true;
    state.socket = null;
    clearSignalLiveness(state);
    if (state.role === "host") pauseClientReconfirm(state);
    if (state.role === "host" && !state.closed)
      post({ type: "signal-closed", peerId: state.id, code: String(event.code), terminal: event.code === 4000 });
    if (event.code === 4000) {
      disconnect(state.id);
      post({ type: "peer-disconnected", peerId: state.id });
      return;
    }
    frames.closed(event.code);
    if (!state.closed) scheduleSignalReconnect(state);
  });
  socket.addEventListener("error", () => socket.close());
  if (alreadyOpen) sendHello();
}

function negotiationGuard(state: PeerState) {
  const host = state.signalHost ?? state;
  const socket = host.socket;
  const id = state.connectionId;
  const connection = state.peerConnection;
  return () =>
    !state.closed &&
    !host.closed &&
    socket !== null &&
    host.socket === socket &&
    state.connectionId === id &&
    state.peerConnection === connection &&
    state.transport !== "relay";
}

function serializeSdp(connection: RTCPeerConnection, action: () => Promise<void>): Promise<void> {
  const pending = (sdpChains.get(connection) ?? Promise.resolve()).then(action);
  sdpChains.set(
    connection,
    pending.catch(() => undefined),
  );
  return pending;
}

async function negotiate(
  state: PeerState,
  connection: RTCPeerConnection,
  action: (current: () => boolean) => Promise<void>,
) {
  const current = negotiationGuard(state);
  try {
    await serializeSdp(connection, async () => {
      if (current()) await action(current);
    });
  } catch (error) {
    if (current()) throw error;
  }
}

async function processSignalFrame(state: PeerState, message: SignalServerMessage): Promise<void> {
  if (state.transport || (state.role === "host" && !state.signalHost)) return handleSignal(state, message);
  const stopped = new Promise<void>((resolve) => {
    state.stopWaitingForRtc = resolve;
  });
  const stop = state.stopWaitingForRtc;
  try {
    await Promise.race([handleSignal(state, message), stopped]);
  } finally {
    if (state.stopWaitingForRtc === stop) state.stopWaitingForRtc = null;
  }
}

async function handleSignal(state: PeerState, message: SignalServerMessage): Promise<void> {
  if (
    message.type === "slack-delivery" ||
    message.type === "discord-session" ||
    message.type === "discord-delivery" ||
    message.type === "webhook-ready" ||
    message.type === "webhook-delivery" ||
    message.type === "github-ready" ||
    message.type === "github-delivery" ||
    message.type === "ingress-routes-result" ||
    message.type === "ingress-resume" ||
    message.type === "telegram-delivery" ||
    message.type === "telegram-call-result" ||
    message.type === "queued-delivery" ||
    message.type === "watch-delivery" ||
    message.type === "mcp-delivery"
  )
    return;
  if (message.type === "host-waiting") {
    state.reconnectAttempt = 0;
    state.resumeToken = message.resumeToken;
    state.resumeFrom = null;
    if (state.role === "client" && message.capabilities?.includes(SIGNAL_HOME_WATCH_CAPABILITY) === true)
      renewWaitingSignalLater(state);
    post({
      type: "host-waiting",
      peerId: state.id,
      ...(message.capabilities === undefined ? {} : { capabilities: message.capabilities }),
    });
    return;
  }
  if (message.type === "sessions-ended") {
    if (state.role === "host" && !state.signalHost) endSessions(state, message.sessionIds);
    return;
  }
  if (message.type === "go-away") {
    if (
      (state.role === "host" && !state.signalHost) ||
      (state.role === "client" && !state.peerConnection && !state.transport)
    )
      post({ type: "signal-go-away", peerId: state.id, withinMs: message.withinMs });
    return;
  }
  if (message.type === "account-profile-changed") {
    post({ type: "account-profile-changed", peerId: state.id });
    return;
  }
  if (message.type === "account-servers-changed") {
    post({ type: "account-servers-changed", peerId: state.id });
    return;
  }
  if (message.type === "error") {
    if (message.code === "rate_limited") {
      signalRetryAt = Date.now() + 60_000;
      state.socket?.close();
    }
    const staleRelay = message.code === "permission_denied" && state.role === "host";
    const terminal =
      message.code === "session_revoked" ||
      message.code === "authentication_required" ||
      (message.code === "permission_denied" && !staleRelay) ||
      message.code === "host_busy";
    post({
      type: "peer-error",
      peerId: state.id,
      code: message.code,
      message: message.message,
      terminal,
    });
    if (terminal) {
      disconnect(state.id);
      post({ type: "peer-disconnected", peerId: state.id });
    }
    return;
  }
  if (message.type === "ready") {
    state.reconnectAttempt = 0;
    clearSignalLiveness(state);
    clearHostWait(state);
    if (state.transport === "relay" && message.connectionId && message.connectionId !== state.connectionId) {
      state.connectionId = null;
      dropConnection(state);
      return;
    }
    const turnRefresh = message.connectionId === null;
    const client = state.role === "client" && state.connectionId ? state.peerConnection : null;
    const readySocket = state.socket;
    const readyConnection = state.peerConnection;
    const readyId = state.connectionId;
    const shouldRestartIce = Boolean(
      client &&
        (state.restartIceOnReady ||
          (state.iceRestarting && message.connectionId !== null && message.connectionId !== readyId) ||
          client.connectionState !== "connected" ||
          (turnRefresh &&
            (await selectedPath(client).then(
              ({ path }) => path,
              () => "relay",
            )) === "relay")),
    );
    if (
      state.closed ||
      state.socket !== readySocket ||
      state.peerConnection !== readyConnection ||
      state.connectionId !== readyId
    )
      return;
    state.restartIceOnReady = false;
    state.resumeToken = message.resumeToken;
    state.resumeFrom = null;
    if (message.connectionId && state.role === "client") {
      if (!state.transport && message.connectionId !== state.connectionId) closeRelay(state);
      state.connectionId = message.connectionId;
      if (canUseTeamRelay(state) && message.capabilities?.includes(SIGNAL_TEAM_RELAY_CAPABILITY))
        scheduleRelay(state, message.connectionId);
    }
    state.iceServers = state.directOnly ? [] : message.iceServers;
    if (state.preparedOffer && Date.now() - state.preparedIceAt >= ICE_SERVERS_REUSE_MS) discardPeerConnection(state);
    if (!state.directOnly && state.role === "client" && !state.signalHost)
      knownIceServers.set(state.id, {
        signalUrl: state.signalUrl,
        iceTransportPolicy: state.iceTransportPolicy,
        iceServers: message.iceServers,
        at: Date.now(),
      });
    for (const client of state.clients.values()) {
      client.iceServers = state.iceServers;
      client.peerConnection?.setConfiguration({
        iceServers: usableIceServers(client),
        bundlePolicy: "max-bundle",
        iceTransportPolicy: client.preferredLanOnly ? "all" : client.iceTransportPolicy,
      });
    }
    if (state.peerConnection)
      state.peerConnection.setConfiguration({
        iceServers: usableIceServers(state),
        bundlePolicy: "max-bundle",
        iceTransportPolicy: state.preferredLanOnly ? "all" : state.iceTransportPolicy,
      });
    if (state.preparedOffer)
      scheduleTurnRefresh(state, Math.max(0, state.preparedIceAt + SIGNAL_TURN_REFRESH_INTERVAL_MS - Date.now()));
    else if (state.role === "client" && state.peerConnection && !shouldRestartIce && !turnRefresh)
      scheduleTurnRefresh(state, Math.max(0, state.turnRefreshDueAt - Date.now()));
    else scheduleTurnRefresh(state);
    post({ type: "ice-servers", peerId: state.id, iceServers: usableIceServers(state) });
    post({ type: "signal-ready", peerId: state.id });
    if (state.role === "host" && !state.signalHost) armClientReconfirm(state);
    if (shouldRestartIce) state.iceRestartPending = true;
    if (state.iceRestartPending) {
      const current = negotiationGuard(state);
      await retryPendingIceRestart(state);
      if (!current()) return;
    }
    if (
      state.role === "client" &&
      state.connectionId &&
      !state.transport &&
      (!state.peerConnection || state.preparedOffer)
    )
      await sendClientOffer(state, state.connectionId);
    return;
  }
  if (message.type === "peer-ready" && state.role === "host") {
    state.unconfirmedSessions.delete(message.sessionId);
    let client = state.clients.get(message.sessionId);
    if (
      client &&
      (!message.resumed || (client.transport === "relay" && client.connectionId !== message.connectionId))
    ) {
      client.connectionId = null;
      disconnect(client.id);
      client = undefined;
    }
    if (!client) {
      client = {
        ...state,
        id: crypto.randomUUID(),
        signalHost: state,
        clients: new Map(),
        socket: null,
        connectionId: null,
        peerConnection: null,
        channels: {},
        payloadDecoders: {},
        reconnectTimer: null,
        turnRefreshTimer: null,
        turnRefreshDueAt: 0,
        signalRenewTimer: null,
        hostWaitTimer: null,
        signalReadyTimer: null,
        signalProbeTimer: null,
        disconnectedTimer: null,
        pathLost: false,
        lastIncomingRoute: null,
        signalChain: Promise.resolve(),
        unconfirmedSessions: new Map(),
        reconfirmClockStartedAt: null,
        reconfirmTimer: null,
      };
      state.clients.set(message.sessionId, client);
      peers.set(client.id, client);
    }
    if (client.connectionId !== message.connectionId && !client.transport) closeRelay(client);
    if (client.connectionId !== message.connectionId || readySockets.get(client) !== state.socket) {
      readySockets.set(client, state.socket);
      if (client.peerConnection && client.preferredLan && !client.preferredLan.connected) {
        restartedHostIce.set(client.peerConnection, null);
      }
      if (
        client.peerConnection &&
        (!client.peerConnection.remoteDescription || restartedHostIce.get(client.peerConnection) === null)
      )
        expectRemoteDescription(client.peerConnection);
      clearLanAttempt(client);
    }
    client.connectionId = message.connectionId;
    if (!client.transport) client.relayPending = canUseTeamRelay(client) && message.teamRelay === true;
    post({
      type: "incoming-peer",
      peerId: client.id,
      hostId: state.id,
      connectionId: message.connectionId,
      sessionId: message.sessionId,
      userId: message.userId,
      membershipId: message.membershipId,
      role: message.role,
      sessionExpiresAt: message.sessionExpiresAt,
    });
    if (!client.peerConnection && !client.transport) {
      try {
        createPeerConnection(client, client.iceServers);
      } catch {
        if (!waitForRelayAfterRtcError(client)) dropConnection(client);
      }
    }
    return;
  }
  if (message.type === "team-relay-grant") {
    acceptRelayGrant(state, message);
    return;
  }
  if (state.role === "host" && !state.signalHost && message.connectionId) {
    const client = [...state.clients.values()].find((peer) => peer.connectionId === message.connectionId);
    if (client) {
      const frame = processSignalFrame(client, message);
      const current = negotiationGuard(client);
      let deadline = 0;
      try {
        await Promise.race([
          frame,
          new Promise<never>((_, reject) => {
            deadline = window.setTimeout(() => reject(new Error("Relayed frame timed out")), RELAYED_FRAME_DEADLINE_MS);
          }),
        ]);
      } catch {
        if (current() && !waitForRelayAfterRtcError(client)) {
          failPeer(client);
          disconnect(client.id);
        }
      } finally {
        clearTimeout(deadline);
      }
    }
    return;
  }
  if (message.type === "disconnect" && message.connectionId === state.connectionId) {
    if (state.signalHost) {
      state.connectionId = null;
      disconnect(state.id);
      return;
    }
    state.connectionId = null;
    disconnectPeerConnection(state);
    post({ type: "peer-disconnected", peerId: state.id });
    return;
  }
  if (
    message.type !== "offer" &&
    message.type !== "answer" &&
    message.type !== "ice-candidate" &&
    message.type !== "ice-restart"
  ) {
    return;
  }
  if (message.channel !== "team" || message.connectionId !== state.connectionId || state.transport === "relay") return;
  if (message.type === "offer") {
    if (state.directOnly) return;
    const connection = state.peerConnection ?? createPeerConnection(state, state.iceServers);
    return negotiate(state, connection, async (current) => {
      const restarting = restartsIce(connection, message.sdp);
      if (restarting) {
        if (++state.iceRestarts > maximumIceRestarts) {
          dropConnection(state);
          return;
        }
        state.strictLanCandidateSent = false;
      }
      if (restarting && state.preferredLan && !state.preferredLan.connected) {
        clearLanAttempt(state);
        restartedHostIce.set(connection, null);
      }
      const firstOffer = !connection.remoteDescription || restartedHostIce.get(connection) === null;
      if (!firstOffer) await releaseLanCandidates(state, connection);
      if (!current()) return;
      const addresses = state.signalHost?.preferredLanAddresses ?? [];
      const offerSdp = state.preferredLanOnly
        ? splitLanCandidates(message.sdp).sdp
        : state.privateNetwork
          ? privateNetworkSdp(message.sdp)
          : message.sdp;
      recordRemoteSdp(connection, message.sdp, offerSdp);
      const remote =
        firstOffer && !state.preferredLanOnly && addresses.length > 0 && state.iceTransportPolicy === "all"
          ? splitLanCandidates(offerSdp)
          : null;
      if (remote) {
        state.preferredLan = {
          current,
          addresses,
          local: [],
          remote: remote.candidates,
          timer: null,
          sentPreferred: false,
          connected: false,
        };
      }
      const applied = await applyRemoteDescription(state, connection, current, {
        type: "offer",
        sdp: remote?.sdp ?? offerSdp,
      });
      if (!applied || !current()) return;
      const answer = await connection.createAnswer();
      if (!current()) return;
      if (restartedHostIce.has(connection))
        restartedHostIce.set(connection, iceUfrag(requiredDescriptionSdp(answer)) ?? null);
      localIceOwners.set(connection, current);
      await applyDescription(state, connection, "local", answer);
      if (!current()) return;
      if (state.signalHost) {
        const iceTransport = connection.sctp?.transport.iceTransport;
        if (iceTransport) {
          iceTransport.onselectedcandidatepairchange = () => {
            if (state.closed || state.peerConnection !== connection || !iceTransport.getSelectedCandidatePair()) return;
            observe(state, connection, "changed");
            checkIncomingRoute(state, connection);
          };
        }
      }
      const answerSdp =
        state.privateNetwork || state.preferredLanOnly
          ? privateNetworkSdp(requiredDescriptionSdp(answer))
          : requiredDescriptionSdp(answer);
      const local = state.preferredLan || state.preferredLanOnly ? splitLanCandidates(answerSdp) : null;
      if (!current()) return;
      sendSignal(state, {
        type: "answer",
        version: SIGNAL_PROTOCOL_VERSION,
        connectionId: message.connectionId,
        channel: "team",
        sdp: local?.sdp ?? answerSdp,
      });
      if (!current()) return;
      if (state.preferredLanOnly && local) {
        for (const candidate of local.candidates) relayLocalCandidate(state, connection, candidate);
      } else if (local && state.preferredLan) {
        const attempt = state.preferredLan;
        const earlyCandidates = attempt.local.splice(0);
        attempt.timer = window.setTimeout(
          () => scheduleLanFallback(state, connection, attempt),
          PREFERRED_LAN_WINDOW_MS,
        );
        for (const candidate of [...local.candidates, ...earlyCandidates])
          relayLocalCandidate(state, connection, candidate);
        if (attempt.remote.length >= MAX_DEFERRED_LAN_CANDIDATES) await releaseLanCandidates(state, connection);
      }
    });
  } else if (message.type === "answer") {
    const connection = state.peerConnection;
    if (!connection) return;
    return negotiate(state, connection, async (current) => {
      const previousFingerprint = sdpFingerprint(connection.remoteDescription?.sdp);
      if (previousFingerprint && sdpFingerprint(message.sdp) !== previousFingerprint) {
        dropConnection(state);
        return;
      }
      const sdp = state.directOnly ? privateNetworkSdp(message.sdp) : message.sdp;
      recordRemoteSdp(connection, message.sdp, sdp);
      if (!(await applyRemoteDescription(state, connection, current, { type: "answer", sdp }))) return;
      if (current()) countRemoteCandidates(state, sdpCandidateLines(message.sdp));
    });
  } else if (message.type === "ice-candidate") {
    countRemoteCandidates(state, [message.candidate]);
    const connection = state.peerConnection;
    if (!connection) return;
    const metrics = observations.get(connection);
    metrics?.candidate("remote", "trickle", "received", message.candidate);
    const reject =
      state.preferredLanOnly ||
      ((state.privateNetwork || state.directOnly) && !isPrivateHostCandidate(message.candidate));
    metrics?.candidate("remote", "trickle", reject ? "rejected" : "accepted", message.candidate);
    if (reject) return;
    const candidate = {
      candidate: message.candidate,
      sdpMid: message.sdpMid,
      sdpMLineIndex: message.sdpMLineIndex,
    };
    if (queueEarlyIceCandidate(connection, candidate)) return;
    const current = negotiationGuard(state);
    try {
      await acceptRemoteCandidate(state, connection, candidate);
    } catch (error) {
      if (current()) throw error;
    }
  } else {
    await restartIce(state);
  }
}

function recordRemoteSdp(connection: RTCPeerConnection, original: string, filtered: string) {
  const accepted = new Set(sdpCandidateLines(filtered));
  const metrics = observations.get(connection);
  for (const line of sdpCandidateLines(original)) {
    metrics?.candidate("remote", "sdp", "received", line);
    metrics?.candidate("remote", "sdp", accepted.has(line) ? "accepted" : "rejected", line);
  }
}
async function applyRemoteDescription(
  state: PeerState,
  connection: RTCPeerConnection,
  current: () => boolean,
  description: RTCSessionDescriptionInit,
): Promise<boolean> {
  await applyDescription(state, connection, "remote", description);
  if (!current()) return false;
  for (const candidate of takeEarlyIceCandidates(connection)) {
    await acceptRemoteCandidate(state, connection, candidate, "queued");
    if (!current()) return false;
  }
  return true;
}

function scheduleRelay(state: PeerState, connectionId: string): void {
  if (state.transport || state.relayTimer !== null || state.relay) return;
  const socket = state.socket;
  state.relayTimer = window.setTimeout(() => {
    if (state.connectionId === connectionId && state.socket === socket) requestPendingRelay(state);
    state.relayTimer = null;
  }, TEAM_RELAY_DELAY_MS);
}

function requestPendingRelay(state: PeerState): boolean {
  if (state.closed || state.transport || !canUseTeamRelay(state)) return false;
  if (state.relay || state.relayPending) return true;
  if (state.relayTimer === null || !state.connectionId || state.socket?.readyState !== WebSocket.OPEN) return false;
  clearTimeout(state.relayTimer);
  state.relayTimer = null;
  try {
    sendSignal(state, {
      type: "team-relay-request",
      version: SIGNAL_PROTOCOL_VERSION,
      connectionId: state.connectionId,
    });
    state.relayPending = true;
    return true;
  } catch {
    return false;
  }
}

function waitForRelayAfterRtcError(state: PeerState): boolean {
  if (!requestPendingRelay(state)) return false;
  state.rtcSetupFailed = true;
  if (state.signalHost) state.disconnectedTimer ??= window.setTimeout(() => dropConnection(state), DISCONNECT_GRACE_MS);
  return true;
}

function relayLost(state: PeerState, selected: boolean): void {
  state.relay = null;
  state.relayPending = false;
  if (selected || state.rtcSetupFailed) dropConnection(state);
}

function closeRelay(state: PeerState): void {
  if (state.relayTimer !== null) clearTimeout(state.relayTimer);
  state.relayTimer = null;
  state.relayPending = false;
  state.rtcSetupFailed = false;
  setRelayEgress(state, false);
  const relay = state.relay;
  state.relay = null;
  relay?.close();
  state.relayBytes = 0;
}

function acceptRelayGrant(
  state: PeerState,
  message: Extract<SignalServerMessage, { type: "team-relay-grant" }>,
): boolean {
  const target =
    state.role === "client"
      ? state
      : [...state.clients.values()].find((peer) => peer.connectionId === message.connectionId);
  if (!target || !canUseTeamRelay(target) || target.connectionId !== message.connectionId) return false;
  try {
    startRelay(target, message.connectionId, message.grant);
  } catch {
    relayLost(target, false);
  }
  return true;
}

function startRelay(state: PeerState, connectionId: string, grant: string): void {
  if (state.closed || !canUseTeamRelay(state) || state.transport || state.relay) return;
  if (!state.relayPending) return;
  const current = () => !state.closed && canUseTeamRelay(state) && state.relay === relay;
  const relay: TeamRelay = new TeamRelay({
    role: state.role,
    signalUrl: (state.signalHost ?? state).signalUrl,
    connectionId,
    grant,
    accept: () => current() && state.connectionId === connectionId && !state.transport,
    connected: (binding) => {
      if (!current()) return;
      state.transport = "relay";
      state.stopWaitingForRtc?.();
      clearPathRecovery(state);
      state.iceRestartPending = false;
      discardPeerConnection(state);
      if (state.pathLost) {
        state.pathLost = false;
        post({ type: "peer-path-restored", peerId: state.id });
      }
      if (state.signalHost) reportIncomingRoute(state, "selected", null, "relay", false, null);
      post({ type: "ice-path", peerId: state.id, side: state.role, path: "relay", route: "websocket" });
      post({ type: "peer-connected", peerId: state.id, connectionId: state.connectionId, ...binding });
    },
    data: (channel, data) => {
      if (!current() || !relay.open) return;
      if (channel === "egress") {
        if (data === "open" && state.role === "host") setRelayEgress(state, true);
        else if (data === "close") setRelayEgress(state, false);
        else if (state.relayEgress) post({ type: "egress-data", peerId: state.id, data });
        return;
      }
      if (channel === "rpc") stopAwaitingRpcAnswer(state);
      post({ type: "data", peerId: state.id, channel, data });
    },
    progress: (bytes) => {
      if (current()) state.relayBytes = bytes;
    },
    lost: (selected) => {
      if (current()) relayLost(state, selected);
    },
  });
  state.relay = relay;
}

function setRelayEgress(state: PeerState, open: boolean): void {
  if (state.relayEgress === open) return;
  state.relayEgress = open;
  if (!state.closed) post({ type: open ? "egress-open" : "egress-closed", peerId: state.id });
}

function selectRtc(state: PeerState): void {
  state.transport = "rtc";
  if (state.rtcSetupFailed) clearPathRecovery(state);
  closeRelay(state);
}

function sdpCandidateLines(sdp: string): string[] {
  return sdp.split(/\r?\n/u).filter((line) => line.startsWith("a=candidate:"));
}

function countRemoteCandidates(state: PeerState, added: string[]): void {
  const connection = state.peerConnection;
  if (!connection || state.role !== "client") return;
  const previous = remoteCandidateCounts.get(connection);
  const count = (previous?.count ?? 0) + added.length;
  const privateOnly = count > 0 && (!previous?.count || previous.privateOnly) && added.every(isPrivateHostCandidate);
  remoteCandidateCounts.set(connection, { count, privateOnly });
  if (!previous || (previous.count === 0 && count > 0) || previous.privateOnly !== privateOnly)
    post({ type: "remote-candidates", peerId: state.id, candidates: count, privateOnly });
}

async function sendClientOffer(state: PeerState, connectionId: string): Promise<void> {
  const preparedSdp =
    state.preparedOffer && state.peerConnection?.signalingState === "have-local-offer"
      ? state.peerConnection.localDescription?.sdp
      : undefined;
  state.preparedOffer = false;
  if (preparedSdp && state.peerConnection) {
    localIceOwners.set(state.peerConnection, negotiationGuard(state));
    sendSignal(state, {
      type: "offer",
      version: SIGNAL_PROTOCOL_VERSION,
      connectionId,
      channel: "team",
      sdp: preparedSdp,
    });
    return;
  }
  if (state.peerConnection) discardPeerConnection(state);
  const connection = createPeerConnection(state, state.iceServers);
  for (const name of dataChannelNames) createDataChannel(state, connection, name);
  return negotiate(state, connection, async (current) => {
    const offer = await connection.createOffer();
    if (!current()) return;
    localIceOwners.set(connection, current);
    await applyDescription(state, connection, "local", offer);
    if (!current()) return;
    sendSignal(state, {
      type: "offer",
      version: SIGNAL_PROTOCOL_VERSION,
      connectionId,
      channel: "team",
      sdp: requiredDescriptionSdp(offer),
    });
  });
}

const observations = new WeakMap<RTCPeerConnection, IceMetrics>();
function observe(
  state: PeerState,
  connection: RTCPeerConnection,
  iceStage: NonNullable<MainBridgeMessage["iceStage"]>,
) {
  const metrics = observations.get(connection);
  if (!metrics) return;
  void metrics
    .snapshot(connection)
    .then((iceMetrics) =>
      post({ type: "ice-metrics", side: state.role, iceSession: metrics.sessionId, iceStage, iceMetrics }),
    )
    .catch(() => undefined);
}
async function applyDescription(
  state: PeerState,
  connection: RTCPeerConnection,
  side: "local" | "remote",
  description: RTCSessionDescriptionInit,
) {
  const metrics = observations.get(connection);
  const type = description.type === "answer" ? "answer" : "offer";
  const lines = sdpCandidateLines(description.sdp ?? "");
  if (side === "local") for (const line of lines) metrics?.candidate(side, "sdp", "gathered", line);
  try {
    if (side === "local") await connection.setLocalDescription(description);
    else await connection.setRemoteDescription(description);
  } catch (error) {
    metrics?.description(side, type, "failed");
    for (const line of lines) metrics?.candidate(side, "sdp", "failed", line);
    observe(state, connection, "error");
    throw error;
  }
  metrics?.description(side, type, "applied");
  if (side === "remote") for (const line of lines) metrics?.candidate(side, "sdp", "submitted", line);
  if (state.role === "client" && connection.sctp?.transport.iceTransport) {
    const transport = connection.sctp.transport.iceTransport;
    transport.onselectedcandidatepairchange = () => {
      if (state.peerConnection === connection) {
        observe(state, connection, "changed");
        checkIncomingRoute(state, connection);
      }
    };
  }
  observe(state, connection, "applied");
}
async function submitCandidate(
  state: PeerState,
  connection: RTCPeerConnection,
  candidate: RTCIceCandidateInit,
  source: "queued" | "trickle",
) {
  const metrics = observations.get(connection);
  try {
    await connection.addIceCandidate(candidate);
  } catch (error) {
    metrics?.candidate("remote", source, "failed", candidate.candidate ?? "");
    observe(state, connection, "error");
    throw error;
  }
  metrics?.candidate("remote", source, "submitted", candidate.candidate ?? "");
}
function createPeerConnection(state: PeerState, iceServers: RTCIceServer[]): RTCPeerConnection {
  const connection = new RTCPeerConnection({
    iceServers: !canUseTeamRelay(state) ? [] : iceServers,
    bundlePolicy: "max-bundle",
    iceTransportPolicy: state.preferredLanOnly ? "all" : state.iceTransportPolicy,
  });
  state.peerConnection = connection;
  observations.set(connection, new IceMetrics());
  connection.oniceconnectionstatechange = () => {
    if (state.peerConnection !== connection) return;
    const stage = connection.iceConnectionState;
    if (stage === "checking" || stage === "failed" || stage === "disconnected") observe(state, connection, stage);
  };
  expectRemoteDescription(connection);
  state.iceRestarts = 0;
  state.rpcAwaiting = 0;
  connection.onicecandidate = (event) => {
    if (state.peerConnection !== connection) return;
    if (event.candidate?.candidate)
      observations.get(connection)?.candidate("local", "trickle", "gathered", event.candidate.candidate);
    else if (!event.candidate) observe(state, connection, "complete");
    if (state.preparedOffer || !localIceOwners.get(connection)?.()) return;
    const generation = restartedHostIce.get(connection);
    if (generation !== undefined) {
      const fragment = candidateUfrag(event.candidate);
      if (!generation || fragment !== generation) return;
    }
    if (!event.candidate) {
      const attempt = state.preferredLan;
      if (state.preferredLanOnly && !state.strictLanCandidateSent && connection.connectionState !== "connected") {
        reportIncomingRoute(state, "no-configured-candidate");
      }
      if (attempt?.timer != null && !attempt.sentPreferred) scheduleLanFallback(state, connection, attempt);
      return;
    }
    try {
      relayLocalCandidate(state, connection, event.candidate);
    } catch {
      failPeer(state);
    }
  };
  const candidateErrors = new Set<string>();
  connection.onicecandidateerror = (event) => {
    if (state.peerConnection !== connection) return;
    const key = `${event.url} ${event.errorCode}`;
    if (candidateErrors.has(key)) return;
    candidateErrors.add(key);
    post({
      type: "ice-candidate-error",
      peerId: state.id,
      side: state.role,
      url: event.url,
      errorCode: event.errorCode,
      errorText: event.errorText,
    });
  };
  connection.ondatachannel = (event) => {
    if (state.peerConnection !== connection) return;
    if (event.channel.label === BROWSER_EGRESS_CHANNEL && state.role === "host") {
      bindEgressChannel(state, event.channel);
      return;
    }
    if (event.channel.label === TEAM_BULK_SIGNAL_CHANNEL && state.role === "host") {
      if (!canUseTeamRelay(state)) {
        event.channel.close();
        return;
      }
      ensureBulkPool(state).attachSignalChannel(event.channel);
      return;
    }
    const channel = channelKind(event.channel.label);
    if (channel) bindDataChannel(state, channel, event.channel);
  };
  connection.onconnectionstatechange = () => {
    if (state.peerConnection !== connection) return;
    if (connection.connectionState === "connected") {
      if (!checkIncomingRoute(state, connection)) return;
      const attempt = state.preferredLan;
      if (attempt?.current()) {
        if (attempt.timer !== null) clearTimeout(attempt.timer);
        attempt.timer = null;
        attempt.connected = true;
        attempt.remote.length = 0;
        attempt.local.length = 0;
      }
      observe(state, connection, "connected");
      connectedPeers.add(connection);
      clearPathRecovery(state);
      void reportSelectedPath(state, connection).catch(() => undefined);
      if (state.signalHost && state.pathLost) {
        state.pathLost = false;
        post({ type: "peer-path-restored", peerId: state.id });
      }
    }
    if (connection.connectionState === "disconnected" || connection.connectionState === "failed")
      recoverPath(state, connection);
    if (connection.connectionState === "failed") {
      observe(state, connection, "failed");
      void reportIceFailure(state, connection).catch(() => undefined);
      state.iceRestartPending = true;
      void retryPendingIceRestart(state);
      if (state.signalHost && !state.pathLost) {
        state.pathLost = true;
        state.lastIncomingRoute = null;
        post({ type: "peer-path-lost", peerId: state.id });
      }
    }
    if (connection.connectionState === "closed") post({ type: "peer-disconnected", peerId: state.id });
  };
  return connection;
}

function relayLocalCandidate(state: PeerState, connection: RTCPeerConnection, candidate: RTCIceCandidateInit): void {
  if (state.peerConnection !== connection || state.closed) return;
  const line = candidate.candidate;
  if (!line || !state.connectionId) return;
  if (
    (state.privateNetwork && !isPrivateHostCandidate(line)) ||
    (state.directOnly && line.trim().split(/\s+/u)[7]?.toLowerCase() === "relay")
  ) {
    observations.get(connection)?.candidate("local", "trickle", "rejected", line);
    return;
  }
  if (state.preferredLanOnly) {
    if (!isPreferredLanCandidate(line, state.preferredLanAddresses)) {
      observations.get(connection)?.candidate("local", "trickle", "rejected", line);
      return;
    }
    state.strictLanCandidateSent = true;
  }
  const attempt = state.preferredLan;
  if (attempt && !attempt.current()) return;
  if (attempt && !attempt.connected) {
    if (attempt.timer === null || !isPreferredLanCandidate(line, attempt.addresses)) {
      if (attempt.local.length < MAX_DEFERRED_LAN_CANDIDATES) attempt.local.push(candidate);
      if (attempt.local.length === MAX_DEFERRED_LAN_CANDIDATES && attempt.timer !== null)
        scheduleLanFallback(state, connection, attempt);
      return;
    }
    attempt.sentPreferred = true;
  } else if (attempt && !isPreferredLanCandidate(line, attempt.addresses)) {
    return;
  }
  sendSignal(state, {
    type: "ice-candidate",
    version: SIGNAL_PROTOCOL_VERSION,
    connectionId: state.connectionId,
    channel: "team",
    candidate: line,
    sdpMid: candidate.sdpMid ?? null,
    sdpMLineIndex: candidate.sdpMLineIndex ?? null,
  });
}

function candidateUfrag(candidate: RTCIceCandidateInit | null): string | undefined {
  return candidate?.usernameFragment ?? candidate?.candidate?.match(/(?:^|\s)ufrag\s+(\S+)/u)?.[1];
}

function matchesRemoteOffer(connection: RTCPeerConnection, candidate: RTCIceCandidateInit): boolean {
  const fragment = candidateUfrag(candidate);
  const description = connection.remoteDescription;
  if (!fragment || description?.type !== "offer") return true;
  const current = iceUfrag(description.sdp);
  return current === undefined || current === fragment;
}

async function acceptRemoteCandidate(
  state: PeerState,
  connection: RTCPeerConnection,
  candidate: RTCIceCandidateInit,
  source: "queued" | "trickle" = "trickle",
): Promise<void> {
  if (!matchesRemoteOffer(connection, candidate)) return;
  const attempt = state.preferredLan;
  if (!attempt) {
    await submitCandidate(state, connection, candidate, source);
  } else if (attempt.current() && !attempt.connected) {
    attempt.remote.push(candidate);
    if (attempt.remote.length >= MAX_DEFERRED_LAN_CANDIDATES) await releaseLanCandidates(state, connection);
  }
}

function clearLanAttempt(state: PeerState): PreferredLanAttempt | null {
  const attempt = state.preferredLan;
  state.preferredLan = null;
  if (attempt?.timer != null) clearTimeout(attempt.timer);
  return attempt;
}

async function releaseLanCandidates(state: PeerState, connection: RTCPeerConnection): Promise<void> {
  const attempt = state.preferredLan;
  if (!attempt?.current()) return;
  clearLanAttempt(state);
  if (attempt.connected) return;
  for (const candidate of attempt.local) relayLocalCandidate(state, connection, candidate);
  for (const candidate of attempt.remote) {
    if (!attempt.current()) return;
    if (matchesRemoteOffer(connection, candidate)) await submitCandidate(state, connection, candidate, "queued");
  }
}

function scheduleLanFallback(state: PeerState, connection: RTCPeerConnection, attempt: PreferredLanAttempt): void {
  const host = state.signalHost;
  if (!host || !attempt.current()) return;
  host.signalChain = host.signalChain.then(async () => {
    if (
      state.closed ||
      state.peerConnection !== connection ||
      attempt.connected ||
      !attempt.current() ||
      state.preferredLan !== attempt
    )
      return;
    try {
      await releaseLanCandidates(state, connection);
    } catch {
      if (!attempt.current()) return;
      failPeer(state);
      disconnect(state.id);
    }
  });
}

function createDataChannel(
  state: PeerState,
  connection: RTCPeerConnection,
  channel: "rpc" | "events" | "files" | "desktop",
): void {
  const label = channel === "desktop" ? "openbot.remote-desktop.signal.v1" : TEAM_PROTOCOL_V2_CHANNELS[channel];
  bindDataChannel(state, channel, connection.createDataChannel(label, { ordered: true }));
}

function bindDataChannel(
  state: PeerState,
  kind: "rpc" | "events" | "files" | "desktop",
  channel: RTCDataChannel,
): void {
  channel.binaryType = "arraybuffer";
  channel.bufferedAmountLowThreshold =
    kind === "files" ? FILES_CHANNEL_LOW_BYTES : kind === "events" ? EVENT_CHANNEL_LOW_BYTES : DATA_CHANNEL_LOW_BYTES;
  state.channels[kind] = channel;
  if (kind === "files" && state.peerConnection) {
    state.filesSender = new PacedChannelSender(state.peerConnection, channel);
  }
  state.payloadDecoders[kind]?.reset();
  const decoder = new TeamWebRtcPayloadDecoder();
  state.payloadDecoders[kind] = decoder;
  const checkAllOpen = () => {
    const connection = state.peerConnection;
    if (
      !connection ||
      state.closed ||
      state.channels[kind] !== channel ||
      channel.readyState !== "open" ||
      announcedPeers.has(connection)
    )
      return;
    if (dataChannelNames.every((name) => state.channels[name]?.readyState === "open")) {
      if (!strictLanDataAllowed(state)) return;
      announcedPeers.add(connection);
      try {
        if (state.role === "client") {
          selectRtc(state);
          if (!state.directOnly)
            ensureBulkPool(state).attachSignalChannel(
              connection.createDataChannel(TEAM_BULK_SIGNAL_CHANNEL, { ordered: true }),
            );
        }
        post({
          type: "peer-connected",
          peerId: state.id,
          connectionId: state.connectionId,
          localFingerprint: descriptionFingerprint(connection.localDescription ?? null),
          remoteFingerprint: descriptionFingerprint(connection.remoteDescription ?? null),
        });
      } catch {
        failPeer(state);
      }
    }
  };
  channel.onopen = checkAllOpen;
  if (channel.readyState === "open") checkAllOpen();
  channel.onmessage = (event) => {
    if (state.channels[kind] !== channel || !strictLanDataAllowed(state)) return;
    try {
      if (state.role === "host" && !state.transport) selectRtc(state);
      const data = decoder.push(event.data);
      if (data === undefined) return;
      if (kind === "rpc") stopAwaitingRpcAnswer(state);
      if (kind === "files" && typeof data === "string") {
        const control = readFileControlFrame(data);
        if (control?.type === "file-ack" && control.receivedThrough !== undefined) {
          state.bulkPool?.acknowledgeTransfer(control.transferId, control.receivedThrough);
        } else if (control?.type === "file-cancel") {
          state.bulkPool?.dropTransfer(control.transferId);
        }
      }
      post({ type: "data", peerId: state.id, channel: kind, data });
    } catch {
      failPeer(state);
      disconnectPeerConnection(state);
      post({ type: "peer-disconnected", peerId: state.id });
    }
  };
  channel.onerror = () => {
    if (state.closed || state.channels[kind] !== channel) return;
    if (waitForRelayAfterRtcError(state)) return;
    post({
      type: "peer-error",
      peerId: state.id,
      code: "data_channel_error",
      message: sourceText("error.remote.dataChannelFailed", { kind }),
    });
  };
  channel.onclose = () => {
    if (state.closed || state.channels[kind] !== channel) return;
    if (waitForRelayAfterRtcError(state)) return;
    dropConnection(state);
  };
}

function bindEgressChannel(state: PeerState, channel: RTCDataChannel): void {
  const previous = state.egress;
  state.egress = channel;
  previous?.close();
  channel.binaryType = "arraybuffer";
  channel.bufferedAmountLowThreshold = 1024 * 1024;
  const current = () => !state.closed && state.egress === channel && strictLanDataAllowed(state);
  channel.onopen = () => {
    if (current()) post({ type: "egress-open", peerId: state.id });
  };
  channel.onmessage = (event) => {
    if (!current()) return;
    const data = egressFrame(event.data);
    if (data !== null) post({ type: "egress-data", peerId: state.id, data });
    else channel.close();
  };
  channel.onclose = () => {
    if (state.egress !== channel) return;
    state.egress = null;
    if (!state.closed) post({ type: "egress-closed", peerId: state.id });
  };
}

function descriptionFingerprint(description: RTCSessionDescription | null): string {
  const fingerprint = sdpFingerprint(description?.sdp);
  if (!fingerprint) throw new Error("The WebRTC DTLS fingerprint is unavailable.");
  return fingerprint;
}

function sdpFingerprint(sdp: string | undefined): string | undefined {
  return sdp
    ?.match(/^a=fingerprint:sha-256\s+([^\r\n]+)$/imu)?.[1]
    ?.trim()
    .toUpperCase();
}

function sendInOrder(state: PeerState, channel: RTCDataChannel, data: string | ArrayBuffer): Promise<void> {
  const previous = lastOrderedSend.get(channel) ?? Promise.resolve();
  const sent = previous.then(async () => {
    if (channel.readyState !== "open") throw new Error(sourceText("error.remote.channelNotOpen"));
    await sendChannelPayload(state, channel, data);
  });
  lastOrderedSend.set(
    channel,
    sent.catch(() => undefined),
  );
  return sent;
}

async function sendFileBinary(state: PeerState, channel: RTCDataChannel, data: ArrayBuffer): Promise<void> {
  if (await state.bulkPool?.trySendBinary(data, state.filesSender?.rttMs)) return;
  if (state.filesSender?.isOpen) {
    await state.filesSender.enqueueBinary(data);
    return;
  }
  await sendChannelPayload(state, channel, data, false);
}

function ensureBulkPool(state: PeerState): BulkWebRtcPool {
  if (state.bulkPool) return state.bulkPool;
  const pool = new BulkWebRtcPool({
    role: state.role,
    getIceServers: () => usableIceServers(state),
    getIceTransportPolicy: () => state.iceTransportPolicy,
    onBinaryData: (data) => {
      if (state.closed || state.bulkPool !== pool) return;
      post({ type: "data", peerId: state.id, channel: "files", data });
    },
    onFallbackSend: async (data) => {
      const rtc = state.channels.files;
      if (rtc?.readyState !== "open" || state.closed) return;
      if (state.filesSender?.isOpen) await state.filesSender.enqueueBinary(data);
      else await sendChannelPayload(state, rtc, data, false);
    },
    onLaneCountChange: (lanes) => {
      if (!state.closed && state.bulkPool === pool) post({ type: "bulk-lanes", peerId: state.id, lanes });
    },
  });
  state.bulkPool = pool;
  return pool;
}

async function sendChannelPayload(
  state: PeerState,
  channel: RTCDataChannel,
  data: string | ArrayBuffer,
  deflate = false,
): Promise<void> {
  const maximumMessageSize = state.peerConnection?.sctp?.maxMessageSize ?? Number.POSITIVE_INFINITY;
  for (const frame of encodeTeamWebRtcPayload(data, maximumMessageSize, undefined, { deflate })) {
    await waitForWritableChannel(
      channel,
      channel === state.channels.events ? EVENT_CHANNEL_QUEUE_BYTES : DATA_CHANNEL_QUEUE_BYTES,
    );
    if (!strictLanDataAllowed(state)) throw new Error(sourceText("error.remote.channelNotOpen"));
    sendQueued(channel, frame);
  }
}

function sendQueued(channel: RTCDataChannel, data: string | ArrayBuffer): void {
  const buffered = channel.bufferedAmount;
  if (isString(data)) channel.send(data);
  else channel.send(data);
  queuedBytes.set(channel, (queuedBytes.get(channel) ?? 0) + channel.bufferedAmount - buffered);
}

function drainedBytes(channel: RTCDataChannel): number {
  return (queuedBytes.get(channel) ?? 0) - channel.bufferedAmount;
}

async function waitForWritableChannel(channel: RTCDataChannel, queueBytes: number): Promise<void> {
  while (channel.bufferedAmount > queueBytes) await waitForLowBuffer(channel);
}

function waitForLowBuffer(channel: RTCDataChannel): Promise<void> {
  return new Promise((resolve, reject) => {
    let drained = drainedBytes(channel);
    let drainedAt = performance.now();
    const stop = () => {
      clearInterval(timer);
      channel.removeEventListener("bufferedamountlow", onLow);
    };
    const timer = window.setInterval(() => {
      const nowDrained = drainedBytes(channel);
      if (nowDrained > drained) {
        drained = nowDrained;
        drainedAt = performance.now();
      } else if (performance.now() - drainedAt >= CHANNEL_STALL_MS) {
        stop();
        reject(new Error(sourceText("error.remote.channelBackpressure")));
      }
    }, CHANNEL_DRAIN_CHECK_MS);
    const onLow = () => {
      stop();
      resolve();
    };
    channel.addEventListener("bufferedamountlow", onLow);
    if (channel.bufferedAmount <= channel.bufferedAmountLowThreshold) onLow();
  });
}

async function restartIce(state: PeerState): Promise<void> {
  const connection = state.peerConnection;
  if (!connection || !state.connectionId || state.role !== "client") return;
  const connectionId = state.connectionId;
  return negotiate(state, connection, async (current) => {
    if (++state.iceRestarts > maximumIceRestarts) return dropConnection(state);
    remoteCandidateCounts.delete(connection);
    reportedIceFailures.delete(connection);
    connection.restartIce();
    const offer = await connection.createOffer({ iceRestart: true });
    if (!current()) return;
    localIceOwners.set(connection, current);
    await applyDescription(state, connection, "local", offer);
    if (!current()) return;
    expectRemoteDescription(connection);
    sendSignal(state, {
      type: "offer",
      version: SIGNAL_PROTOCOL_VERSION,
      connectionId,
      channel: "team",
      sdp: requiredDescriptionSdp(offer),
    });
  });
}

async function retryPendingIceRestart(state: PeerState): Promise<void> {
  if (
    !state.iceRestartPending ||
    state.closed ||
    state.role !== "client" ||
    !state.peerConnection ||
    !state.connectionId ||
    state.socket?.readyState !== WebSocket.OPEN
  )
    return;
  const current = negotiationGuard(state);
  const inflight = state.iceRestarting;
  if (inflight) {
    if (inflight.current()) return;
    await inflight.promise.catch(() => undefined);
  }
  if (!current() || state.socket?.readyState !== WebSocket.OPEN || !state.iceRestartPending || state.iceRestarting)
    return;
  state.iceRestartPending = false;
  const restart = { current, promise: restartIce(state) };
  state.iceRestarting = restart;
  try {
    await restart.promise;
  } catch {
    if (state.iceRestarting === restart && current()) state.iceRestartPending = true;
  } finally {
    if (state.iceRestarting === restart) state.iceRestarting = null;
  }
}

function restartsIce(connection: RTCPeerConnection, offer: string): boolean {
  const current = connection.remoteDescription?.sdp;
  return current !== undefined && iceUfrag(current) !== iceUfrag(offer);
}

function iceUfrag(sdp: string): string | undefined {
  return sdp.match(/^a=ice-ufrag:(\S+)$/mu)?.[1];
}

function usableIceServers(state: PeerState): RTCIceServer[] {
  return !canUseTeamRelay(state) ? [] : state.iceServers;
}

function setNetworkRoute(
  host: PeerState,
  privateNetwork: boolean,
  addresses: readonly string[],
  preferredLanOnly: boolean,
): void {
  if (host.role !== "host" || host.signalHost) return;
  const addressesChanged =
    host.preferredLanAddresses.length !== addresses.length ||
    host.preferredLanAddresses.some((address) => !addresses.includes(address));
  const reconnect =
    addressesChanged || host.preferredLanOnly !== preferredLanOnly || (privateNetwork && !host.privateNetwork);
  host.privateNetwork = privateNetwork;
  host.preferredLanAddresses = addresses;
  host.preferredLanOnly = preferredLanOnly;
  for (const client of [...host.clients.values()]) {
    if (reconnect) {
      dropConnection(client);
    } else {
      client.privateNetwork = privateNetwork;
      client.preferredLanAddresses = addresses;
    }
  }
  post({ type: "ice-servers", peerId: host.id, iceServers: usableIceServers(host) });
  replaceSignal(host);
}

function dropConnection(state: PeerState): void {
  if (state.signalHost) {
    disconnect(state.id);
    return;
  }
  clearPathRecovery(state);
  disconnectPeerConnection(state);
  post({ type: "peer-disconnected", peerId: state.id });
}

function recoverPath(state: PeerState, connection: RTCPeerConnection): void {
  if (state.role !== "client" || state.closed || state.disconnectedTimer !== null) return;
  const lost = () => !state.closed && state.peerConnection === connection && connection.connectionState !== "connected";
  state.signalRenewTimer = window.setTimeout(() => {
    state.signalRenewTimer = null;
    if (lost()) replaceSignal(state);
  }, SIGNAL_RENEW_DELAY_MS);
  state.disconnectedTimer = window.setTimeout(() => {
    state.disconnectedTimer = null;
    if (!lost()) return;
    disconnect(state.id);
    post({ type: "peer-disconnected", peerId: state.id });
  }, DISCONNECT_GRACE_MS);
}

function clearPathRecovery(state: PeerState): void {
  if (state.signalRenewTimer !== null) clearTimeout(state.signalRenewTimer);
  if (state.disconnectedTimer !== null) clearTimeout(state.disconnectedTimer);
  state.signalRenewTimer = null;
  state.disconnectedTimer = null;
}

function requiredDescriptionSdp(description: RTCSessionDescriptionInit): string {
  if (!isString(description.sdp)) throw new Error("WebRTC did not create a session description.");
  return description.sdp;
}

async function reportIceFailure(state: PeerState, connection: RTCPeerConnection): Promise<void> {
  if (reportedIceFailures.has(connection)) return;
  reportedIceFailures.add(connection);
  const wasConnected = connectedPeers.has(connection);
  const stats = [...(await connection.getStats()).values()];
  if (state.closed || state.peerConnection !== connection) return;
  post({
    type: "ice-failed",
    wasConnected,
    peerId: state.id,
    side: state.role,
    ...(state.role === "host" ? { privateNetwork: state.privateNetwork } : {}),
    localCandidates: tallyIceCandidates(stats, "local-candidate"),
    remoteCandidates: tallyIceCandidates(stats, "remote-candidate"),
  });
}

function strictLanDataAllowed(state: PeerState): boolean {
  return !state.preferredLanOnly || Boolean(state.peerConnection && checkIncomingRoute(state, state.peerConnection));
}

function checkIncomingRoute(state: PeerState, connection: RTCPeerConnection): boolean {
  if (!state.signalHost && !state.directOnly) return true;
  const pair = connection.sctp?.transport.iceTransport.getSelectedCandidatePair();
  if (state.directOnly) {
    if (pair?.local.type === "relay" || pair?.remote.type === "relay") {
      dropConnection(state);
      return false;
    }
    return true;
  }
  const local = pair?.local;
  const remote = pair?.remote;
  const preferred = Boolean(local?.candidate && isPreferredLanCandidate(local.candidate, state.preferredLanAddresses));
  const relay = local?.type === "relay" || remote?.type === "relay";
  if (state.preferredLanOnly && !isStrictLanPairAllowed(local, remote, state.preferredLanAddresses)) {
    reportIncomingRoute(state, "blocked", local?.address, relay ? "relay" : undefined);
    dropConnection(state);
    return false;
  }
  if (pair) {
    reportIncomingRoute(state, "selected", local?.address, relay ? "relay" : "p2p", preferred, remote?.address);
  }
  return true;
}

function reportIncomingRoute(
  state: PeerState,
  routeStatus: NonNullable<MainBridgeMessage["routeStatus"]>,
  hostAddress?: string | null,
  path?: "relay" | "p2p",
  preferred?: boolean,
  deviceAddress?: string | null,
): void {
  const routePolicy = state.preferredLanOnly ? "preferred-only" : state.privateNetwork ? "private" : "openbot";
  const key = JSON.stringify([routeStatus, routePolicy, hostAddress, path, preferred, deviceAddress]);
  if (state.lastIncomingRoute === key) return;
  state.lastIncomingRoute = key;
  post({
    type: "incoming-route",
    peerId: state.id,
    routePolicy,
    routeStatus,
    ...(hostAddress ? { hostAddress } : {}),
    ...(deviceAddress ? { deviceAddress } : {}),
    ...(path ? { path } : {}),
    ...(preferred === undefined ? {} : { preferred }),
  });
}

async function reportSelectedPath(state: PeerState, connection: RTCPeerConnection): Promise<void> {
  const path = await selectedPath(connection);
  if (state.peerConnection === connection) post({ type: "ice-path", peerId: state.id, side: state.role, ...path });
}

function awaitRpcAnswer(state: PeerState): void {
  if (state.role !== "client") return;
  state.rpcAwaiting += 1;
  state.rpcSentAt = performance.now();
  if (state.transportProgressTimer === null) scheduleTransportProgress(state);
}

function stopAwaitingRpcAnswer(state: PeerState): void {
  if (state.role === "client") state.rpcAwaiting = Math.max(0, state.rpcAwaiting - 1);
}

function scheduleTransportProgress(state: PeerState): void {
  state.transportProgressTimer = window.setTimeout(() => {
    void sampleTransportProgress(state);
  }, TRANSPORT_PROGRESS_INTERVAL_MS);
}

async function sampleTransportProgress(state: PeerState): Promise<void> {
  const connection = state.peerConnection ?? state.relay;
  if (
    state.closed ||
    !connection ||
    state.rpcAwaiting === 0 ||
    performance.now() - state.rpcSentAt > REMOTE_REQUEST_MAX_WAIT_MILLISECONDS
  ) {
    state.rpcAwaiting = 0;
    state.transportProgressTimer = null;
    state.receivedOnPath = null;
    return;
  }
  const bytes =
    connection instanceof TeamRelay
      ? state.relayBytes
      : await connection.getStats().then(
          (stats) => Number(selectedCandidatePair(stats)?.bytesReceived) || null,
          () => null,
        );
  if (state.closed) return;
  const before = state.receivedOnPath;
  if (bytes !== null && before?.connection === connection && bytes - before.bytes >= TRANSPORT_PROGRESS_MIN_BYTES)
    post({ type: "transport-progress", peerId: state.id });
  state.receivedOnPath = bytes === null ? null : { connection, bytes };
  scheduleTransportProgress(state);
}

async function readLink(state: PeerState): Promise<{ pairId: string; received: number } | null> {
  if (state.relay?.open) return { pairId: "relay", received: state.relay.ping() };
  const connection = state.peerConnection;
  if (!connection) return null;
  const pair = selectedCandidatePair(await connection.getStats());
  const received = Number(pair?.bytesReceived);
  return pair && state.peerConnection === connection && Number.isFinite(received)
    ? { pairId: String(pair.id), received }
    : null;
}

function selectedCandidatePair(stats: RTCStatsReport) {
  const transport = [...stats.values()].find((report) => report.type === "transport" && report.selectedCandidatePairId);
  const selectedPair = transport ? stats.get(transport.selectedCandidatePairId) : null;
  return (
    selectedPair ??
    [...stats.values()].find(
      (report) => report.type === "candidate-pair" && report.state === "succeeded" && report.nominated,
    ) ??
    [...stats.values()].find((report) => report.type === "candidate-pair" && report.state === "succeeded")
  );
}

async function selectedPath(connection: RTCPeerConnection): Promise<{ path: "relay" | "p2p"; route: string }> {
  const stats = await connection.getStats();
  const pair = selectedCandidatePair(stats);
  const local = pair ? stats.get(pair.localCandidateId) : null;
  const remote = pair ? stats.get(pair.remoteCandidateId) : null;
  return {
    path: local?.candidateType === "relay" || remote?.candidateType === "relay" ? "relay" : "p2p",
    route: iceCandidateRoute(local, remote),
  };
}

function sendSignal(state: PeerState, message: SignalClientMessage): void {
  const socket = (state.signalHost ?? state).socket;
  if (!socket || socket.readyState !== WebSocket.OPEN) throw new Error(sourceText("error.remote.signalNotConnected"));
  socket.send(JSON.stringify(message));
  const metrics = state.peerConnection && observations.get(state.peerConnection);
  if (message.type === "offer" || message.type === "answer")
    for (const line of sdpCandidateLines(message.sdp)) metrics?.candidate("local", "sdp", "sent", line);
  if (message.type === "ice-candidate") metrics?.candidate("local", "trickle", "sent", message.candidate);
}

function renewSignal(state: PeerState): void {
  const socket = state.socket;
  const relaying = state.relay?.open || [...state.clients.values()].some((client) => client.relay?.open);
  if (!relaying || socket?.readyState !== WebSocket.OPEN) {
    replaceSignal(state);
    return;
  }
  if (state.signalReadyTimer !== null) return;
  sendSignal(state, { type: "turn-refresh", version: SIGNAL_PROTOCOL_VERSION, connectionId: null });
  awaitSignalReady(state, socket);
}

function replaceSignal(state: PeerState): void {
  if (state.closed) return;
  if (state.reconnectTimer !== null) clearTimeout(state.reconnectTimer);
  state.reconnectTimer = null;
  state.restartIceOnReady = true;
  clearSignalLiveness(state);
  const socket = state.socket;
  state.socket = null;
  socket?.close(1000, "Network changed");
  connectSignal(state);
}

function moveSignal(host: PeerState, signalUrl: string, token: string): void {
  for (const client of [...host.clients.values()])
    if (!client.relay?.open && client.channels.rpc?.readyState !== "open") disconnect(client.id);
  host.signalUrl = signalUrl;
  host.token = token;
  host.resumeToken = null;
  replaceSignal(host);
}

function moveClientSignal(state: PeerState, signalUrl: string, token: string): void {
  clearHostWait(state);
  state.signalUrl = signalUrl;
  state.token = token;
  state.resumeFrom = state.resumeToken ?? state.resumeFrom;
  state.resumeToken = null;
  replaceSignal(state);
}

function renewWaitingSignalLater(state: PeerState): void {
  clearHostWait(state);
  state.hostWaitTimer = window.setTimeout(
    () => {
      state.hostWaitTimer = null;
      if (!state.closed && !state.peerConnection && !state.transport) replaceSignal(state);
    },
    HOST_WAIT_RENEW_MS * (0.7 + Math.random() * 0.6),
  );
}

function clearHostWait(state: PeerState): void {
  if (state.hostWaitTimer !== null) clearTimeout(state.hostWaitTimer);
  state.hostWaitTimer = null;
}

function markClientsUnconfirmed(host: PeerState): void {
  pauseClientReconfirm(host);
  for (const sessionId of host.clients.keys()) {
    if (!host.unconfirmedSessions.has(sessionId)) host.unconfirmedSessions.set(sessionId, CLIENT_RECONFIRM_MS);
  }
}

function armClientReconfirm(host: PeerState): void {
  host.reconfirmClockStartedAt ??= Date.now();
  scheduleClientReconfirm(host);
}

function pauseClientReconfirm(host: PeerState): void {
  const startedAt = host.reconfirmClockStartedAt;
  if (startedAt === null) return;
  host.reconfirmClockStartedAt = null;
  const onlineMs = Date.now() - startedAt;
  for (const [sessionId, remainingMs] of host.unconfirmedSessions)
    host.unconfirmedSessions.set(sessionId, Math.max(0, remainingMs - onlineMs));
  scheduleClientReconfirm(host);
}

function scheduleClientReconfirm(host: PeerState): void {
  if (host.reconfirmTimer !== null) clearTimeout(host.reconfirmTimer);
  host.reconfirmTimer = null;
  const startedAt = host.reconfirmClockStartedAt;
  if (startedAt === null || host.unconfirmedSessions.size === 0) return;
  const dueAt = startedAt + Math.min(...host.unconfirmedSessions.values());
  host.reconfirmTimer = window.setTimeout(
    () => {
      host.reconfirmTimer = null;
      endUnconfirmedSessions(host);
    },
    Math.max(0, dueAt - Date.now()),
  );
}

function endUnconfirmedSessions(host: PeerState): void {
  const startedAt = host.reconfirmClockStartedAt;
  if (host.closed || startedAt === null) return;
  const onlineMs = Date.now() - startedAt;
  const expired = [...host.unconfirmedSessions]
    .filter(([, remainingMs]) => remainingMs <= onlineMs)
    .map(([sessionId]) => sessionId);
  endSessions(host, expired);
  scheduleClientReconfirm(host);
}

function endSessions(host: PeerState, sessionIds: readonly string[]): void {
  for (const sessionId of sessionIds) {
    host.unconfirmedSessions.delete(sessionId);
    const client = host.clients.get(sessionId);
    if (client) disconnect(client.id);
  }
}

function scheduleSignalReconnect(state: PeerState): void {
  if (state.reconnectTimer !== null) return;
  const attempt = state.reconnectAttempt++;
  const holdMs = signalRetryAt - Date.now();
  const delay = Math.max(
    holdMs > 0 ? holdMs + Math.random() * SIGNAL_HOLD_SPREAD_MS : 0,
    attempt === 0 ? 500 + Math.random() * 3_500 : Math.min(30_000, 500 * 2 ** attempt) * (0.5 + Math.random() / 2),
  );
  if (holdMs > 0) post({ type: "signal-held", peerId: state.id, retryInMs: Math.ceil(delay) });
  state.reconnectTimer = window.setTimeout(() => {
    state.reconnectTimer = null;
    connectSignal(state);
  }, delay);
}

function awaitSignalReady(state: PeerState, socket: WebSocket): void {
  if (state.role !== "host" && !state.relay?.open) return;
  clearSignalLiveness(state);
  state.signalReadyTimer = window.setTimeout(() => {
    state.signalReadyTimer = null;
    if (state.closed || state.socket !== socket) return;
    if (state.role === "client") {
      socket.close(1000, "No ready");
      dropConnection(state);
      return;
    }
    state.socket = null;
    pauseClientReconfirm(state);
    socket.close(1000, "No ready");
    post({ type: "signal-closed", peerId: state.id, code: SIGNAL_NO_READY_CLOSE_CODE, terminal: false });
    scheduleSignalReconnect(state);
  }, SIGNAL_READY_DEADLINE_MS);
}

function probeSignalLater(state: PeerState): void {
  if (state.role !== "host") return;
  clearSignalLiveness(state);
  const socket = state.socket;
  state.signalProbeTimer = window.setTimeout(() => {
    state.signalProbeTimer = null;
    if (state.closed || !socket || state.socket !== socket || socket.readyState !== WebSocket.OPEN) return;
    sendSignal(state, { type: "turn-refresh", version: SIGNAL_PROTOCOL_VERSION, connectionId: null });
    awaitSignalReady(state, socket);
  }, SIGNAL_PROBE_INTERVAL_MS);
}

function clearSignalLiveness(state: PeerState): void {
  if (state.signalReadyTimer !== null) clearTimeout(state.signalReadyTimer);
  if (state.signalProbeTimer !== null) clearTimeout(state.signalProbeTimer);
  state.signalReadyTimer = null;
  state.signalProbeTimer = null;
}

function scheduleTurnRefresh(state: PeerState, delay = SIGNAL_TURN_REFRESH_INTERVAL_MS): void {
  if (state.directOnly) return;
  state.turnRefreshDueAt = Date.now() + delay;
  armTurnRefresh(state, delay);
}

function armTurnRefresh(state: PeerState, delay: number): void {
  if (state.turnRefreshTimer !== null) clearTimeout(state.turnRefreshTimer);
  state.turnRefreshTimer = window.setTimeout(() => {
    state.turnRefreshTimer = null;
    if (!state.socket || state.socket.readyState !== WebSocket.OPEN)
      return armTurnRefresh(state, SIGNAL_TURN_REFRESH_INTERVAL_MS);
    try {
      sendSignal(state, { type: "turn-refresh", version: SIGNAL_PROTOCOL_VERSION, connectionId: null });
    } catch {
      armTurnRefresh(state, SIGNAL_TURN_REFRESH_INTERVAL_MS);
    }
  }, delay);
}

function disconnect(peerId: string): void {
  signalWarmups.get(peerId)?.finish();
  dropPreparedPeer(peerId);
  const state = peers.get(peerId);
  if (!state) return;
  state.closed = true;
  for (const child of [...state.clients.values()]) disconnect(child.id);
  if (state.signalHost) {
    for (const [sessionId, child] of state.signalHost.clients) {
      if (child !== state) continue;
      state.signalHost.clients.delete(sessionId);
      state.signalHost.unconfirmedSessions.delete(sessionId);
    }
  }
  if (state.reconfirmTimer !== null) clearTimeout(state.reconfirmTimer);
  if (state.reconnectTimer !== null) clearTimeout(state.reconnectTimer);
  if (state.transportProgressTimer !== null) clearTimeout(state.transportProgressTimer);
  if (state.turnRefreshTimer !== null) clearTimeout(state.turnRefreshTimer);
  clearHostWait(state);
  clearSignalLiveness(state);
  clearPathRecovery(state);
  disconnectPeerConnection(state);
  state.socket?.close(1000, "Peer stopped");
  peers.delete(peerId);
  if (state.signalHost) post({ type: "peer-disconnected", peerId });
}

function disconnectPeerConnection(state: PeerState): void {
  state.stopWaitingForRtc?.();
  const socket = (state.signalHost ?? state).socket;
  if (state.connectionId && socket?.readyState === WebSocket.OPEN) {
    const message: SignalClientMessage = {
      type: "disconnect",
      version: SIGNAL_PROTOCOL_VERSION,
      connectionId: state.connectionId,
    };
    socket.send(JSON.stringify(message));
  }
  if (state.role === "client") clearSignalLiveness(state);
  clearPathRecovery(state);
  closeRelay(state);
  discardPeerConnection(state);
  state.transport = null;
  state.connectionId = null;
}

function failSignalProtocol(state: PeerState): void {
  post({
    type: "peer-error",
    peerId: state.id,
    code: "protocol_error",
    message: sourceText("error.remote.signalFrameUnreadable"),
    terminal: true,
  });
  disconnect(state.id);
  post({ type: "peer-disconnected", peerId: state.id });
}

function failPeer(state: PeerState): void {
  post({
    type: "peer-error",
    peerId: state.id,
    code: "webrtc_error",
    message: sourceText("error.remote.webRtcFailed"),
  });
}

function requirePeer(peerId: string): PeerState {
  const state = peers.get(peerId);
  if (!state) throw new Error("The WebRTC peer does not exist.");
  return state;
}

function channelKind(label: string): "rpc" | "events" | "files" | "desktop" | null {
  if (label === TEAM_PROTOCOL_V2_CHANNELS.rpc) return "rpc";
  if (label === TEAM_PROTOCOL_V2_CHANNELS.events) return "events";
  if (label === TEAM_PROTOCOL_V2_CHANNELS.files) return "files";
  if (label === "openbot.remote-desktop.signal.v1") return "desktop";
  return null;
}

function post(message: MainBridgeMessage): void {
  mainPort.postMessage(message);
}

function egressFrame(data: unknown): string | ArrayBuffer | null {
  return isString(data) || data instanceof ArrayBuffer ? data : null;
}
