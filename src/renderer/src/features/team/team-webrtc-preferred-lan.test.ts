import { decodePreferredLanAddresses, MAX_PREFERRED_LAN_ADDRESSES } from "@openbot/contracts/ipc";
import { describe, expect, it } from "vitest";
import {
  canUseTeamRelay,
  isPreferredLanCandidate,
  isStrictLanPairAllowed,
  splitLanCandidates,
} from "./team-webrtc-preferred-lan";

function candidate(address: string, type = "host"): string {
  return `candidate:foundation 1 udp 123 ${address} 49152 typ ${type}`;
}

describe("preferred LAN addresses", () => {
  it("normalizes IP literals and host names and removes duplicates", () => {
    expect(decodePreferredLanAddresses([" Mac.local. ", "mac.local", "[FD7A:0::1]", "fd7a::1", "100.64.0.1"])).toEqual([
      "mac.local",
      "fd7a::1",
      "100.64.0.1",
    ]);
  });

  it("accepts an empty list and rejects invalid or oversized lists", () => {
    expect(decodePreferredLanAddresses([])).toEqual([]);
    for (const value of ["http://mac.local", "mac.local:29400", "fd7a:::1", "fe80::1%eth0", "192.168.0.256", ""]) {
      expect(decodePreferredLanAddresses([value])).toBeNull();
    }
    expect(
      decodePreferredLanAddresses(Array.from({ length: MAX_PREFERRED_LAN_ADDRESSES + 1 }, () => "mac.local")),
    ).toBeNull();
  });

  it("prefers only gathered private host candidates with a matching address", () => {
    const preference = ["100.64.0.1", "fd7a::1", "host.local", "203.0.113.1"];
    expect(isPreferredLanCandidate(candidate("100.64.0.1"), preference)).toBe(true);
    expect(isPreferredLanCandidate(candidate("fd7a:0:0:0:0:0:0:1"), preference)).toBe(true);
    expect(isPreferredLanCandidate(candidate("host.local"), preference)).toBe(true);
    expect(isPreferredLanCandidate(candidate("100.64.0.2"), preference)).toBe(false);
    expect(isPreferredLanCandidate(candidate("203.0.113.1"), preference)).toBe(false);
    expect(isPreferredLanCandidate(candidate("100.64.0.1", "relay"), preference)).toBe(false);
  });

  it("makes a strict connection fail closed without a selected direct pair for a configured address", () => {
    const ip = "192.168.1.20";
    const local = { candidate: candidate(ip), type: "host" } as const;
    const device = { type: "prflx" } as const;
    expect(isStrictLanPairAllowed(local, device, [ip])).toBe(true);
    expect(isStrictLanPairAllowed(local, { type: "relay" }, [ip])).toBe(false);
    expect(isStrictLanPairAllowed(local, device, ["192.168.1.21"])).toBe(false);
    expect(isStrictLanPairAllowed(undefined, device, [ip])).toBe(false);
    expect(isStrictLanPairAllowed(local, undefined, [ip])).toBe(false);
  });

  it("preserves the ICE credentials, fingerprint and media section of each candidate", () => {
    const first = candidate("192.168.0.1");
    const second = candidate("192.168.0.2");
    const lines = [
      "v=0",
      "a=fingerprint:sha-256 xx",
      "m=application first",
      "a=ice-ufrag:test",
      "m=application second",
    ];
    const input = [...lines.slice(0, 4), `a=${first}`, "a=end-of-candidates", lines[4], `a=${second}`, ""].join("\r\n");
    expect(splitLanCandidates(input)).toEqual({
      sdp: [...lines, ""].join("\r\n"),
      candidates: [
        { candidate: first, sdpMLineIndex: 0 },
        { candidate: second, sdpMLineIndex: 1 },
      ],
    });
  });
});

it("blocks the WebSocket fallback for strict LAN and private connections", () => {
  expect(canUseTeamRelay({ privateNetwork: false, preferredLanOnly: false })).toBe(true);
  expect(canUseTeamRelay({ privateNetwork: true, preferredLanOnly: false })).toBe(false);
  expect(canUseTeamRelay({ privateNetwork: false, preferredLanOnly: true })).toBe(false);
  expect(canUseTeamRelay({ privateNetwork: true, preferredLanOnly: true })).toBe(false);
});
