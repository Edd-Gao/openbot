import { isIceMetricKey } from "@openbot/team-client/ice-diagnostics";
import { describe, expect, it } from "vitest";
import { IceMetrics } from "./team-webrtc-metrics";

function connection(stats: RTCStatsReport) {
  return { iceConnectionState: "connected" as const, getStats: async () => stats };
}

describe("ICE diagnostics", () => {
  it("keeps candidate stages and policy reasons separate without recording candidate values", async () => {
    const metrics = new IceMetrics();
    const line = "candidate:secret 1 UDP 12 198.18.0.1 43210 typ host ufrag credential";
    metrics.candidate("local", "trickle", "gathered", line);
    metrics.candidate("remote", "sdp", "received", `a=${line}`);
    metrics.candidate("remote", "sdp", "rejected", line);
    metrics.candidate("remote", "queued", "failed", line);
    metrics.candidate("remote", "sdp", "rejected", line.replace("host", "relay"));
    metrics.candidate("remote", "sdp", "rejected", line.replace("host", "srflx"));
    metrics.candidate("remote", "sdp", "rejected", line.replace("host", "credential"));
    metrics.candidate("remote", "sdp", "rejected", line.replace("198.18.0.1", "192.168.1.10"));
    metrics.description("remote", "offer", "applied");
    metrics.description("local", "answer", "failed");
    const data = await metrics.snapshot(connection(new Map()));
    expect(data).toMatchObject({
      "local.trickle.gathered.virtual": 1,
      "local.trickle.gathered.udp": 1,
      "remote.sdp.received.ipv4": 1,
      "remote.sdp.rejected.total": 5,
      "remote.sdp.rejected.reasonAddress": 1,
      "remote.sdp.rejected.reasonRelay": 1,
      "remote.sdp.rejected.reasonType": 1,
      "remote.sdp.rejected.reasonMalformed": 1,
      "remote.sdp.rejected.reasonPolicy": 1,
      "remote.queued.failed.total": 1,
      "remote.offer.applied": 1,
      "local.answer.failed": 1,
    });
    expect(JSON.stringify(data)).not.toMatch(/secret|credential|198\.18|43210|ufrag/u);
    expect(Object.keys(data).every(isIceMetricKey)).toBe(true);
    expect(Object.values(data).every(Number.isSafeInteger)).toBe(true);
    expect(isIceMetricKey("local.sdp.accepted.token")).toBe(false);
    expect(isIceMetricKey("remote.sdp.accepted.host\n")).toBe(false);
  });

  it("counts checks across pairs and reports only the actual selected pair", async () => {
    const metrics = new IceMetrics();
    const stats = new Map<string, unknown>();
    stats.set("first", { type: "candidate-pair", state: "succeeded", nominated: true, requestsSent: 5 });
    stats.set("next", {
      type: "candidate-pair",
      localCandidateId: "a",
      remoteCandidateId: "b",
      requestsSent: 3,
      responsesReceived: 2,
      requestsReceived: 4,
      responsesSent: 3,
    });
    stats.set("a", { type: "local-candidate", candidateType: "host", protocol: "udp", address: "100.64.0.1" });
    stats.set("b", { type: "remote-candidate", candidateType: "prflx", protocol: "tcp", ip: "2001:db8::1" });
    expect((await metrics.snapshot(connection(stats))).selected).toBe(0);
    stats.set("transport", { type: "transport", selectedCandidatePairId: "next" });
    const data = await metrics.snapshot(connection(stats));
    expect(data).toMatchObject({
      pairs: 2,
      requestsSent: 8,
      requestsReceived: 4,
      responsesSent: 3,
      responsesReceived: 2,
      selected: 1,
      "selected.local.tailscale": 1,
      "selected.remote.prflx": 1,
      "selected.remote.ipv6": 1,
      "selected.remote.gua": 1,
      "selected.remote.tcp": 1,
    });
    expect(Object.keys(data).every(isIceMetricKey)).toBe(true);
    expect(new IceMetrics().sessionId).not.toBe(metrics.sessionId);
  });

  it("keeps prior counts when getStats fails and discards exception text", async () => {
    const metrics = new IceMetrics();
    metrics.description("remote", "answer", "failed");
    const data = await metrics.snapshot({
      iceConnectionState: "failed",
      getStats: async () => {
        throw new Error("sensitive");
      },
    });
    expect(data).toMatchObject({ statsFailed: 1, "ice.failed": 1, "remote.answer.failed": 1 });
    expect(JSON.stringify(data)).not.toContain("sensitive");
  });
});
