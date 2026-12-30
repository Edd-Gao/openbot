import { isOneOf } from "./runtime-values";

export interface RemoteSessionReusePreference {
  keepBetweenRuns: boolean;
}

export const DEFAULT_REMOTE_SESSION_REUSE_PREFERENCE: RemoteSessionReusePreference = { keepBetweenRuns: true };

export const REMOTE_NETWORK_ROUTES = ["openbot", "private"] as const;
export type RemoteNetworkRoute = (typeof REMOTE_NETWORK_ROUTES)[number];
export const DEFAULT_REMOTE_NETWORK_ROUTE: RemoteNetworkRoute = "openbot";

export function isRemoteNetworkRoute(value: unknown): value is RemoteNetworkRoute {
  return isOneOf(REMOTE_NETWORK_ROUTES, value);
}

export interface RemoteNetworkRoutePreference {
  route: RemoteNetworkRoute;
  preferredLanAddresses?: string[];
  preferredLanOnly?: boolean;
}

export type RemoteNetworkRouteChange = Partial<RemoteNetworkRoutePreference>;

export const MAX_PREFERRED_LAN_ADDRESSES = 8;

export function preferredLanAddressKey(address: string): string | null {
  const name = address.trim().toLowerCase();
  if (name.length > 253) return null;
  if (name.includes(":")) {
    const literal = name.startsWith("[") && name.endsWith("]") ? name.slice(1, -1) : name;
    if (!/^[a-f0-9:.]+$/u.test(literal)) return null;
    try {
      return new URL(`http://[${literal}]`).hostname.slice(1, -1);
    } catch {
      return null;
    }
  }
  const hostname = name.replace(/\.$/u, "");
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/u.test(hostname)) return null;
  if (/^[0-9.]+$/u.test(hostname)) {
    const parts = hostname.split(".");
    if (parts.length !== 4 || parts.some((part) => !/^(?:0|[1-9][0-9]{0,2})$/u.test(part) || Number(part) > 255))
      return null;
  }
  return hostname;
}

export function decodePreferredLanAddresses(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > MAX_PREFERRED_LAN_ADDRESSES) return null;
  const addresses = new Set<string>();
  for (const address of value) {
    if (typeof address !== "string" || address.length > 255) return null;
    const key = preferredLanAddressKey(address);
    if (!key) return null;
    addresses.add(key);
  }
  return [...addresses];
}

export interface IncomingDeviceConnection {
  id: string;
  sessionId: string;
  path: "p2p" | "relay";
  hostAddress: string | null;
  deviceAddress: string | null;
  preferred: boolean;
  deviceName?: string | null;
}

export type PreferredLanApplyState = "idle" | "pending" | "applied" | "failed";

export interface PreferredLanApplyStatus {
  state: PreferredLanApplyState;
  version: number;
  error: string | null;
  updatedAt?: string;
}

export interface RemoteNetworkRouteState extends RemoteNetworkRoutePreference {
  incomingConnections?: IncomingDeviceConnection[];
  tailscaleConnected: boolean;
  applyStatus?: PreferredLanApplyStatus;
}
