import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import {
  DEFAULT_REMOTE_NETWORK_ROUTE,
  decodePreferredLanAddresses,
  isRemoteNetworkRoute,
  preferredLanAddressKey,
  type RemoteNetworkRoutePreference,
} from "@openbot/contracts/ipc";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import { Effect } from "effect";
import { PreferenceStore } from "./preference-file";

export type RemoteNetworkRoutePreferenceStore = PreferenceStore<RemoteNetworkRoutePreference>;

export function createRemoteNetworkRoutePreferenceStore(path: string): RemoteNetworkRoutePreferenceStore {
  return new PreferenceStore<RemoteNetworkRoutePreference>({
    path,
    defaultValue: { route: DEFAULT_REMOTE_NETWORK_ROUTE },
    decode: (parsed) =>
      isDynamicRecord(parsed) && parsed.version === 1 && isRemoteNetworkRoute(parsed.route)
        ? {
            route: parsed.route,
            preferredLanOnly: parsed.preferredLanOnly === true,
            preferredLanAddresses: decodePreferredLanAddresses(parsed.preferredLanAddresses) ?? [],
          }
        : null,
  });
}

/** Resolves configured host names with the system resolver, which also knows local DNS and mDNS. */
export const resolvePreferredLanAddresses = Effect.fn("RemoteNetworkRoute.resolvePreferredLanAddresses")(function* (
  addresses: readonly string[],
) {
  const resolved = yield* Effect.forEach(
    addresses.filter((address) => !isIP(address)),
    (hostname) =>
      Effect.tryPromise({ try: () => lookup(hostname, { all: true }), catch: () => undefined }).pipe(
        Effect.catch(() => Effect.succeed([])),
        Effect.timeoutOrElse({ duration: "750 millis", orElse: () => Effect.succeed([]) }),
      ),
    { concurrency: "unbounded" },
  );
  const keys = resolved.flat().flatMap(({ address }) => preferredLanAddressKey(address) ?? []);
  return [...new Set([...addresses, ...keys])];
});
