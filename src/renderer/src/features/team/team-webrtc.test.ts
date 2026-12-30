import { SIGNAL_PROTOCOL_VERSION } from "@openbot/contracts/signal-protocol/messages";
import { afterEach, assert, expect, it, vi } from "vitest";

const relay = vi.hoisted(() => ({ connect: vi.fn() }));
vi.mock("@openbot/team-client/team-relay", () => ({
  TEAM_RELAY_DELAY_MS: 1000,
  TeamRelay: class {
    close = vi.fn();
    constructor(options: { connected: (binding: { fingerprint?: string }) => void }) {
      relay.connect.mockImplementation(() => options.connected({}));
    }
  },
}));

const page = new EventTarget();
vi.stubGlobal("window", page);
await import("./team-webrtc");
const messages: { type: string }[] = [];
const port = {
  start: vi.fn(),
  postMessage: (data: { type: string }) => messages.push(data),
  onmessage: (_event: unknown) => {},
};
page.dispatchEvent(
  Object.assign(new Event("message"), { source: page, data: "openbot-team-webrtc-port", ports: [port] }),
);

afterEach(() => {
  port.onmessage({ data: { type: "close", peerId: "all" } });
  messages.length = 0;
  vi.useRealTimers();
  vi.unstubAllGlobals();

  relay.connect.mockReset();
});

async function host(mode: "host" | "strict" | "client" = "host", directOnly = false) {
  vi.useFakeTimers();
  Object.assign(page, { setTimeout, clearTimeout });
  vi.stubGlobal("window", page);
  const sent: string[] = [];
  const sockets: EventTarget[] = [];
  vi.stubGlobal(
    "WebSocket",
    class extends EventTarget {
      static OPEN = 1;
      close = vi.fn();
      readyState = 1;
      constructor() {
        super();
        sockets.push(this);
      }
      send(text: string) {
        sent.push(text);
      }
    },
  );
  const old = "192.168.1.4";
  const candidate = `candidate:1 1 udp 123 ${old} 49152 typ host`;
  const ice = {
    getSelectedCandidatePair: () => ({
      local: { candidate, address: old, type: "host" },
      remote: { address: "192.168.1.8", type: "host" },
    }),
    onselectedcandidatepairchange: () => {},
  };
  const connections: FakeConnection[] = [];
  class FakeConnection {
    constructor(readonly config: RTCConfiguration) {
      connections.push(this);
    }
    sctp = { transport: { iceTransport: ice } };
    remoteDescription: unknown = null;
    setRemoteDescription(value: unknown) {
      this.remoteDescription = value;
    }
    readonly fingerprint = connections.length === 0 ? "AA:BB" : "CC:DD";
    generation = 0;
    createAnswer() {
      this.generation++;
      return {
        sdp: `m=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=fingerprint:sha-256 ${this.fingerprint}\r\na=ice-ufrag:local${this.generation}\r\n`,
      };
    }
    connectionState = "new";
    onconnectionstatechange = () => {};
    restartIce = vi.fn();
    setConfiguration = vi.fn();
    async createOffer(_options?: RTCOfferOptions) {
      return { sdp: "v=0\r\n" };
    }
    readonly channels: { readyState: string; onopen?: () => void }[] = [];
    createDataChannel() {
      const channel = Object.assign(new EventTarget(), { close: vi.fn(), readyState: "connecting" });
      this.channels.push(channel);
      return channel;
    }
    setLocalDescription() {}
    addIceCandidate = vi.fn();
    close = vi.fn();
    onicecandidate = (_event: unknown) => {};
  }
  vi.stubGlobal("RTCPeerConnection", FakeConnection);
  port.onmessage({
    data: {
      type: "connect",
      directOnly,
      peer: mode === "client" ? "client" : "host",
      preferredLanOnly: mode === "strict",
      peerId: "host",
      signalUrl: "wss://example.invalid",
      token: "ticket",
      iceTransportPolicy: directOnly ? "relay" : "all",
      preferredLanAddresses: ["192.168.1.3"],
    },
  });
  async function frame(data: unknown) {
    const socket = sockets.at(-1);
    assert.isDefined(socket);
    socket.dispatchEvent(
      Object.assign(new Event("message"), {
        data: JSON.stringify(Object.assign({ version: SIGNAL_PROTOCOL_VERSION }, data)),
      }),
    );
    await vi.advanceTimersByTimeAsync(0);
  }
  const ready = (connectionId: string, teamRelay = true) =>
    frame({
      type: "peer-ready",
      connectionId,
      sessionId: "session",
      userId: "user",
      membershipId: "member",
      role: "member",
      sessionExpiresAt: Date.now() + 60000,
      resumed: true,
      teamRelay,
    });
  const offer = (connectionId: string) =>
    frame({
      type: "offer",
      connectionId,
      channel: "team",
      sdp: `m=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=ice-ufrag:${connectionId}\r\na=${candidate} ufrag ${connectionId}\r\n`,
    });
  if (mode === "client") {
    await frame({
      type: "ready",
      connectionId: "first",
      resumeToken: "resume",
      iceServers: [{ urls: "turn:example.invalid:3478", username: "example", credential: "example" }],
    });
  } else {
    await ready("first");
    await offer("first");
    expect(sent.some((line) => line.includes('"answer"'))).toBe(true);
  }
  const trickle = (connectionId: string, line: string) =>
    frame({
      type: "ice-candidate",
      connectionId,
      channel: "team",
      candidate: line,
      sdpMid: null,
      sdpMLineIndex: 0,
    });
  return { connections, candidate, sent, ready, offer, frame, ice, messages, sockets, trickle };
}

it("preserves the answered DTLS fingerprint and isolates ICE generations across a resumed session", async () => {
  const { connections, candidate, sent, ready, offer } = await host();
  const peer = connections[0];
  assert.isDefined(peer);
  const answers = () => sent.filter((line) => line.includes('"answer"'));
  expect(answers()[0]).toContain("a=fingerprint:sha-256 AA:BB");
  const old = { candidate: { candidate, usernameFragment: "local1" } };
  peer.onicecandidate(old);
  await vi.advanceTimersByTimeAsync(1000);
  await ready("second");
  peer.onicecandidate(old);
  await offer("second");
  expect(connections).toHaveLength(1);
  expect(peer.close).not.toHaveBeenCalled();
  expect(answers()[1]).toContain("a=fingerprint:sha-256 AA:BB");
  expect(answers()[1]).toContain("a=ice-ufrag:local2");
  peer.onicecandidate(old);
  peer.onicecandidate({ candidate: null });
  peer.onicecandidate({ candidate: { candidate, usernameFragment: "local2" } });
  await vi.advanceTimersByTimeAsync(1100);
  expect(peer.addIceCandidate).not.toHaveBeenCalled();
  expect(sent.some((line) => line.includes("ice-candidate"))).toBe(false);
  await vi.advanceTimersByTimeAsync(1000);
  expect(peer.addIceCandidate).toHaveBeenCalledOnce();
  expect(peer.addIceCandidate).toHaveBeenCalledWith(
    expect.objectContaining({ candidate: `${candidate} ufrag second` }),
  );
  const trickle = sent.filter((line) => line.includes("ice-candidate"));
  expect(trickle).toHaveLength(1);
  expect(trickle[0]).toContain('"connectionId":"second"');
});

it("replaces both direct addresses with an inbound relay selection on WebSocket fallback", async () => {
  const { frame, ice, messages } = await host();
  ice.onselectedcandidatepairchange();
  const routes = () => messages.filter((message) => message.type === "incoming-route");
  expect(routes().at(-1)).toMatchObject({ path: "p2p", hostAddress: "192.168.1.4", deviceAddress: "192.168.1.8" });
  await frame({ type: "team-relay-grant", connectionId: "first", grant: `r_${"a".repeat(43)}` });
  relay.connect();
  expect(routes().at(-1)).toMatchObject({ routeStatus: "selected", path: "relay", preferred: false });
  expect(routes().at(-1)).not.toHaveProperty("hostAddress");
  expect(routes().at(-1)).not.toHaveProperty("deviceAddress");
});

it("checks queued and live client candidates against the resumed offer and accepts legacy candidates", async () => {
  const { connections, candidate, ready, offer, frame } = await host();
  const peer = connections[0];
  assert.isDefined(peer);
  await ready("second");
  const expected: string[] = [];
  async function trickle(port: number) {
    for (const fragment of ["first", "second", ""]) {
      const line = candidate.replace("49152", String(port++)) + (fragment ? ` ufrag ${fragment}` : "");
      if (fragment !== "first") expected.push(line);
      await frame({
        type: "ice-candidate",
        connectionId: "second",
        channel: "team",
        candidate: line,
        sdpMid: null,
        sdpMLineIndex: 0,
      });
    }
  }
  expected.push(`${candidate} ufrag second`);
  await trickle(50000);
  await offer("second");
  await trickle(51000);
  await vi.advanceTimersByTimeAsync(2100);
  await trickle(52000);
  expect(peer.addIceCandidate.mock.calls.map(([item]) => item.candidate)).toEqual(expected);
});

it.each(["success", "failure", "timeout"])(
  "isolates a delayed offer after socket replacement on %s",
  async (outcome) => {
    const { connections, candidate, sent, ready, offer, sockets, trickle, messages } = await host();
    const peer = connections[0];
    const socket = sockets[0];
    assert.isDefined(peer);
    assert.isDefined(socket);
    let complete!: (error?: Error) => void;
    const pending = new Promise<void>((resolve, reject) => {
      complete = (error) => (error ? reject(error) : resolve());
    });
    const apply = vi.spyOn(peer, "setRemoteDescription").mockImplementationOnce(async (description) => {
      await pending;
      peer.remoteDescription = description;
    });
    const priorId = outcome === "timeout" ? "new" : "old";
    await ready(priorId);
    await offer(priorId);
    expect(apply).toHaveBeenCalledOnce();
    socket.dispatchEvent(Object.assign(new Event("close"), { code: 1006 }));
    await vi.advanceTimersByTimeAsync(4001);
    expect(sockets).toHaveLength(2);
    await ready("new", false);
    const early = `${candidate.replace("49152", "49153")} ufrag new`;
    await trickle("new", early);
    await offer("new");
    expect(apply).toHaveBeenCalledOnce();
    if (outcome === "timeout") await vi.advanceTimersByTimeAsync(26000);
    complete(outcome === "failure" ? new Error("Old SDP failed") : undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(apply).toHaveBeenCalledTimes(2);
    expect(connections).toHaveLength(1);
    expect(peer.close).not.toHaveBeenCalled();
    expect(messages.some(({ type }) => type === "peer-error" || type === "peer-disconnected")).toBe(false);
    const frames = sent.map((line) => JSON.parse(line));
    expect(frames.filter((frame) => frame.type === "answer").map((frame) => frame.connectionId)).toEqual([
      "first",
      "new",
    ]);
    expect(frames.some((frame) => frame.type === "disconnect")).toBe(false);
    peer.onicecandidate({ candidate: { candidate, usernameFragment: "local2" } });
    await vi.advanceTimersByTimeAsync(1999);
    expect(peer.addIceCandidate).not.toHaveBeenCalled();
    expect(sent.some((line) => line.includes('"ice-candidate"'))).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(peer.addIceCandidate.mock.calls.map(([item]) => item.candidate)).toEqual([`${candidate} ufrag new`, early]);
    expect(sent.map((line) => JSON.parse(line))).toContainEqual(
      expect.objectContaining({ type: "ice-candidate", connectionId: "new", candidate }),
    );
  },
);

it("drains early client ICE only for the active answer", async () => {
  const { connections, candidate, frame, trickle, sent } = await host("client");
  const peer = connections[0];
  assert.isDefined(peer);
  expect(sent.some((line) => line.includes('"offer"'))).toBe(true);
  await trickle("old", candidate.replace("49152", "49153"));
  await trickle("first", candidate);
  expect(peer.addIceCandidate).not.toHaveBeenCalled();
  await frame({ type: "answer", connectionId: "first", channel: "team", sdp: "v=0\r\na=ice-ufrag:first\r\n" });
  expect(peer.addIceCandidate).toHaveBeenCalledOnce();
  expect(peer.addIceCandidate).toHaveBeenCalledWith(expect.objectContaining({ candidate }));
});

it("sends only the configured host candidate and blocks remote ICE in strict mode", async () => {
  const { connections, candidate, sent, trickle, ice, messages } = await host("strict");
  const peer = connections[0];
  assert.isDefined(peer);
  expect(peer.remoteDescription).toMatchObject({ sdp: expect.not.stringContaining("candidate:") });
  await trickle("first", candidate);
  const allowed = candidate.replace("192.168.1.4", "192.168.1.3");
  for (const line of [candidate, allowed]) peer.onicecandidate({ candidate: { candidate: line } });
  await vi.advanceTimersByTimeAsync(2100);
  expect(peer.addIceCandidate).not.toHaveBeenCalled();
  expect(
    sent
      .map((line) => JSON.parse(line))
      .filter((frame) => frame.type === "ice-candidate")
      .map((frame) => frame.candidate),
  ).toEqual([allowed]);
  ice.onselectedcandidatepairchange();
  expect(messages).toContainEqual(
    expect.objectContaining({ type: "incoming-route", routePolicy: "preferred-only", routeStatus: "blocked" }),
  );
});

it.each(["success", "failure"])("restarts ICE once on the replacement socket after delayed %s", async (outcome) => {
  const { connections, sockets, frame, sent, messages } = await host("client");
  const peer = connections[0];
  assert.isDefined(peer);
  const answer = (connectionId: string) =>
    frame({ type: "answer", connectionId, channel: "team", sdp: `v=0\r\na=ice-ufrag:${connectionId}\r\n` });
  await answer("first");
  sent.length = 0;
  let finish!: () => void;
  const oldOffer = new Promise<{ sdp: string }>((resolve, reject) => {
    finish = () => {
      if (outcome === "failure") reject(new Error("Old restart failed"));
      else resolve({ sdp: "v=0\r\na=ice-ufrag:stale\r\n" });
    };
  });
  const offers = vi.spyOn(peer, "createOffer").mockReturnValueOnce(oldOffer);
  peer.connectionState = "disconnected";
  peer.onconnectionstatechange();
  peer.connectionState = "failed";
  peer.onconnectionstatechange();
  await vi.advanceTimersByTimeAsync(7999);
  expect(sockets).toHaveLength(1);
  expect(offers).toHaveBeenCalledExactlyOnceWith({ iceRestart: true });
  await vi.advanceTimersByTimeAsync(1);
  expect(sockets).toHaveLength(2);
  await frame({ type: "ready", connectionId: "b", resumeToken: "resumed", iceServers: [] });
  expect(offers).toHaveBeenCalledOnce();
  finish();
  await vi.advanceTimersByTimeAsync(0);
  const frames = () => sent.map((line) => JSON.parse(line));
  expect(frames().filter((message) => message.type === "offer")).toEqual([
    expect.objectContaining({ connectionId: "b", sdp: "v=0\r\n" }),
  ]);
  await answer("b");
  expect(peer.remoteDescription).toMatchObject({ sdp: "v=0\r\na=ice-ufrag:b\r\n" });
  peer.connectionState = "connected";
  peer.onconnectionstatechange();
  await vi.advanceTimersByTimeAsync(7001);
  expect(offers.mock.calls).toEqual([[{ iceRestart: true }], [{ iceRestart: true }]]);
  expect(frames().some((message) => message.type === "disconnect")).toBe(false);
  expect(messages.some(({ type }) => type === "peer-disconnected")).toBe(false);
  expect(peer.close).not.toHaveBeenCalled();
});

it("keeps native local ICE and rejects remote relay candidates through restart", async () => {
  const { connections, sent, frame, trickle, candidate, messages } = await host("client", true);
  const pc = connections[0];
  assert.isDefined(pc);
  expect(pc.config).toMatchObject({ iceServers: [], iceTransportPolicy: "all" });
  const local = candidate.replace("192.168.1.4", "198.18.0.1");
  pc.onicecandidate({ candidate: { candidate: local } });
  expect(sent.join(" ")).toContain(local);
  const blocked = candidate.replace("typ host", "typ relay");
  await frame({ type: "answer", connectionId: "first", channel: "team", sdp: `v=0\r\na=${blocked}\r\n` });
  expect(pc.remoteDescription).toMatchObject({ sdp: "v=0\r\n" });
  for (const line of [
    blocked,
    local,
    candidate.replace("typ host", "typ srflx"),
    candidate.replace("typ host", "typ prflx"),
    candidate.replace("192.168.1.4", "2001:db8::1"),
  ])
    await trickle("first", line);
  expect(pc.addIceCandidate).not.toHaveBeenCalled();
  await trickle("first", candidate);
  expect(pc.addIceCandidate).toHaveBeenCalledOnce();
  await frame({ type: "team-relay-grant", connectionId: "first", grant: `r_${"a".repeat(43)}` });
  await frame({ type: "ice-restart", connectionId: "first", channel: "team" });
  await vi.advanceTimersByTimeAsync(2000);
  expect(pc.restartIce).toHaveBeenCalledOnce();
  expect(relay.connect.getMockImplementation()).toBeUndefined();
  expect(sent.join(" ")).not.toMatch(/turn-refresh|team-relay-request/);
  pc.connectionState = "failed";
  pc.onconnectionstatechange();
  await vi.advanceTimersByTimeAsync(0);
  const metrics = messages.filter((m) => m.type === "ice-metrics");
  expect(JSON.stringify(metrics)).toContain("remote.trickle.rejected.reasonRelay");
  expect(JSON.stringify(metrics)).not.toMatch(/198\.18|192\.168|candidate:|example.invalid/);
});

it("invalidates prepared ICE and restores normal gathering when disabled", async () => {
  const { connections } = await host("client");
  const command = { peerId: "host", signalUrl: "wss://example.invalid", iceTransportPolicy: "all" };
  port.onmessage({ data: { ...command, type: "disconnect" } });
  port.onmessage({ data: { ...command, type: "prepare-signal" } });
  await vi.advanceTimersByTimeAsync(0);
  expect(connections).toHaveLength(2);
  const warm = connections[1];
  assert.isDefined(warm);
  expect(warm.config.iceServers).toHaveLength(1);
  port.onmessage({ data: { ...command, type: "prepare-signal", directOnly: true } });
  expect(warm.close).toHaveBeenCalledOnce();
  port.onmessage({ data: { ...command, type: "prepare-signal" } });
  expect(connections).toHaveLength(2);
});

it("changes one live server in both directions and keeps file traffic on its direct connection", async () => {
  const { connections, frame, sockets, sent } = await host("client");
  const first = connections[0];
  assert.isDefined(first);
  const iceServers = [{ urls: "turn:example.invalid:3478", username: "mock", credential: "mock" }];
  async function connect(peerId: string, directOnly?: boolean) {
    port.onmessage({
      data: {
        type: "connect",
        peerId,
        peer: "client",
        signalUrl: "wss://example.invalid",
        token: "test",
        iceTransportPolicy: "all",
        directOnly,
      },
    });
    sockets.at(-1)?.dispatchEvent(new Event("open"));
    await frame({ type: "ready", connectionId: peerId, resumeToken: "resume", iceServers });
    const pc = connections.at(-1);
    assert.isDefined(pc);
    return pc;
  }
  const other = await connect("other");
  expect(other.config.iceServers).toEqual(iceServers);
  sent.length = 0;
  const direct = await connect("host", true);
  expect(first.close).toHaveBeenCalledOnce();
  expect(direct.config.iceServers).toEqual([]);
  expect(sent.join(" ")).not.toContain("teamRelay");
  for (const channel of direct.channels) {
    channel.readyState = "open";
    channel.onopen?.();
  }
  expect(direct.channels).toHaveLength(4);
  const restored = await connect("host", false);
  expect(direct.close).toHaveBeenCalledOnce();
  expect(restored.config.iceServers).toEqual(iceServers);
  expect(sent.join(" ")).toContain("teamRelay");
  expect(other.close).not.toHaveBeenCalled();
  expect(other.setConfiguration).not.toHaveBeenCalled();
});
