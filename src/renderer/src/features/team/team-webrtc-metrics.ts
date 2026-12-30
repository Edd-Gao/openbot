import { isPrivateNetworkAddress, isTailscaleAddress } from "@openbot/team-client/ice-diagnostics";

type Side = "local" | "remote";
type Stage = "gathered" | "sent" | "received" | "accepted" | "rejected" | "submitted" | "failed";
type Counts = Record<string, number>;

function increase(counts: Counts, key: string, amount = 1): void {
  if (Number.isSafeInteger(amount) && amount >= 0) counts[key] = Math.min(2147483647, (counts[key] ?? 0) + amount);
}

function addressGroup(address: string) {
  if (address.endsWith(".local")) return "mdns";
  if (isTailscaleAddress(address)) return "tailscale";
  if (isPrivateNetworkAddress(address)) return "private";
  if (/^198\.(?:18|19)\./u.test(address)) return "virtual";
  if (/^[23][a-f0-9]{3}:/u.test(address)) return "gua";
  return "other";
}

function classify(counts: Counts, prefix: string, candidateType?: string, transport?: string, ip?: string) {
  const type = candidateType?.toLowerCase();
  const protocol = transport?.toLowerCase();
  const address = ip?.toLowerCase() ?? "";
  const family = address.includes(":") ? "ipv6" : /^\d+(?:\.\d+){3}$/u.test(address) ? "ipv4" : "unknownFamily";
  const kind = type === "host" || type === "srflx" || type === "prflx" || type === "relay" ? type : "unknownType";
  increase(counts, `${prefix}.${kind}`);
  increase(counts, `${prefix}.${protocol === "udp" || protocol === "tcp" ? protocol : "unknownProtocol"}`);
  increase(counts, `${prefix}.${family}`);
  increase(counts, `${prefix}.${addressGroup(address)}`);
  if (kind === "unknownType" || !address) return "reasonMalformed";
  if (kind === "relay") return "reasonRelay";
  if (kind !== "host") return "reasonType";
  return isPrivateNetworkAddress(address) ? "reasonPolicy" : "reasonAddress";
}

const checks = ["requestsSent", "requestsReceived", "responsesSent", "responsesReceived"] as const;

function collectStats(counts: Counts, stats: RTCStatsReport) {
  for (const key of checks) counts[key] = 0;
  counts.pairs = 0;
  counts.selected = 0;
  for (const report of stats.values()) {
    if (report.type === "candidate-pair") {
      increase(counts, "pairs");
      for (const key of checks) increase(counts, key, report[key] ?? 0);
    }
    if (report.type !== "transport" || !report.selectedCandidatePairId) continue;
    const pair = stats.get(report.selectedCandidatePairId);
    if (pair?.type !== "candidate-pair") continue;
    increase(counts, "selected");
    for (const side of ["local", "remote"] as const) {
      const candidate = stats.get(pair[`${side}CandidateId`]);
      classify(
        counts,
        `selected.${side}`,
        candidate?.candidateType,
        candidate?.protocol,
        candidate?.address ?? candidate?.ip,
      );
    }
  }
}

export class IceMetrics {
  readonly sessionId = crypto.randomUUID();
  private readonly started = performance.now();
  private readonly counts: Counts = {};

  candidate(side: Side, source: "sdp" | "trickle" | "queued", stage: Stage, line: string): void {
    const fields = line.trim().split(/\s+/u);
    const prefix = `${side}.${source}.${stage}`;
    increase(this.counts, `${prefix}.total`);
    const reason = classify(this.counts, prefix, fields[6] === "typ" ? fields[7] : undefined, fields[2], fields[4]);
    if (stage === "rejected") increase(this.counts, `${prefix}.${reason}`);
  }

  description(side: Side, type: "offer" | "answer", result: "applied" | "failed"): void {
    increase(this.counts, `${side}.${type}.${result}`);
  }

  async snapshot(connection: Pick<RTCPeerConnection, "getStats" | "iceConnectionState">): Promise<Counts> {
    const counts = { ...this.counts };
    counts.elapsedMs = Math.min(2147483647, Math.round(performance.now() - this.started));
    counts[`ice.${connection.iceConnectionState}`] = 1;
    try {
      collectStats(counts, await connection.getStats());
    } catch {
      counts.statsFailed = 1;
    }
    return counts;
  }
}
