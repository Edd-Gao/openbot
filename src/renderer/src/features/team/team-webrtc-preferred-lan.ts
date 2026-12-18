import { preferredLanAddressKey } from "@openbot/contracts/ipc";
import { isPrivateHostCandidate } from "@openbot/team-client/ice-diagnostics";

/** Only prefer an address already gathered and bound by WebRTC on this host. */
export function isPreferredLanCandidate(candidate: string, addresses: readonly string[]): boolean {
  if (!isPrivateHostCandidate(candidate)) return false;
  const [, , , , address] = candidate.trim().split(/\s+/u);
  const key = address && preferredLanAddressKey(address);
  return Boolean(key && addresses.includes(key));
}

/** Convert embedded candidates into trickle candidates so the same window applies to both forms. */
export function splitLanCandidates(sdp: string): { sdp: string; candidates: RTCIceCandidateInit[] } {
  const candidates: RTCIceCandidateInit[] = [];
  let sdpMLineIndex = -1;
  const remaining = sdp.split(/\r?\n/u).filter((line) => {
    if (line.startsWith("m=")) sdpMLineIndex++;
    if (line === "a=end-of-candidates") return false;
    if (!line.startsWith("a=candidate:") || sdpMLineIndex < 0) return true;
    candidates.push({ candidate: line.slice(2), sdpMLineIndex });
    return false;
  });
  return { sdp: remaining.join("\r\n"), candidates };
}

/** Strict mode needs a selected, configured host address and a direct candidate pair. */
export function isStrictLanPairAllowed(
  local: Pick<RTCIceCandidate, "candidate" | "type"> | undefined,
  remote: Pick<RTCIceCandidate, "type"> | undefined,
  addresses: readonly string[],
): boolean {
  return Boolean(
    local?.type === "host" &&
      remote?.type &&
      remote.type !== "relay" &&
      isPreferredLanCandidate(local.candidate, addresses),
  );
}

// The WebSocket relay is independent of ICE and must respect the same host policy.
export function canUseTeamRelay(route: { privateNetwork: boolean; preferredLanOnly: boolean }): boolean {
  return !route.privateNetwork && !route.preferredLanOnly;
}
