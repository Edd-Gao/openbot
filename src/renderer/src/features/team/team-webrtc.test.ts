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

async function host() {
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
    constructor() {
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
    setLocalDescription() {}
    addIceCandidate = vi.fn();
    close = vi.fn();
    onicecandidate = (_event: unknown) => {};
  }
  vi.stubGlobal("RTCPeerConnection", FakeConnection);
  port.onmessage({
    data: {
      type: "connect",
      peer: "host",
      peerId: "host",
      signalUrl: "wss://example.invalid",
      token: "ticket",
      iceTransportPolicy: "all",
      preferredLanAddresses: ["192.168.1.3"],
    },
  });
  async function frame(data: unknown) {
    const socket = sockets[0];
    assert.isDefined(socket);
    socket.dispatchEvent(
      Object.assign(new Event("message"), {
        data: JSON.stringify(Object.assign({ version: SIGNAL_PROTOCOL_VERSION }, data)),
      }),
    );
    await vi.advanceTimersByTimeAsync(0);
  }
  const ready = (connectionId: string) =>
    frame({
      type: "peer-ready",
      connectionId,
      sessionId: "session",
      userId: "user",
      membershipId: "member",
      role: "member",
      sessionExpiresAt: Date.now() + 60000,
      resumed: true,
      teamRelay: true,
    });
  const offer = (connectionId: string) =>
    frame({
      type: "offer",
      connectionId,
      channel: "team",
      sdp: `m=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=ice-ufrag:${connectionId}\r\na=${candidate} ufrag ${connectionId}\r\n`,
    });
  await ready("first");
  await offer("first");
  expect(sent.some((line) => line.includes('"answer"'))).toBe(true);
  return { connections, candidate, sent, ready, offer, frame, ice, messages };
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
