import {
  decodeSmallPaymentPolicy,
  MAX_SMALL_PAYMENT_ALLOWED_AGENTS,
  type SmallPaymentPolicy,
} from "../ipc-custom-lan-settings";
import {
  decodePreferredLanAddresses,
  type IncomingDeviceConnection,
  isRemoteNetworkRoute,
  MAX_PREFERRED_LAN_ADDRESSES,
  type PreferredLanApplyStatus,
  REMOTE_NETWORK_ROUTES,
  type RemoteNetworkRouteState,
} from "../ipc-remote-sessions";
import { isBoolean, isDynamicRecord, isString } from "../runtime-values";
import {
  type AdminDecoder,
  adminRoute,
  boolean,
  empty,
  fields,
  identifier,
  list,
  nullable,
  type OptionalRouteCodec,
  oneOf,
  string,
} from "./admin-wire";

export const CUSTOM_LAN_SETTINGS_CAPABILITY = "custom-lan-settings-v1";

export const CUSTOM_LAN_SETTINGS_ROUTES = {
  preferredLanGet: "/v1/admin/host/custom-lan/preferred-lan",
  preferredLanUpdate: "/v1/admin/host/custom-lan/preferred-lan/update",
  preferredLanApply: "/v1/admin/host/custom-lan/preferred-lan/apply",
  smallPaymentGet: "/v1/admin/host/custom-lan/small-payment",
  smallPaymentUpdate: "/v1/admin/host/custom-lan/small-payment/update",
} as const;

const finiteNumber =
  (min: number, max: number): AdminDecoder =>
  (value) => {
    if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
      throw new Error("Invalid admin number.");
    }
    return value;
  };

const incomingConnectionCodec = fields(
  {
    id: string(256),
    sessionId: string(256),
    path: oneOf("p2p", "relay"),
    hostAddress: nullable(string(256)),
    deviceAddress: nullable(string(256)),
    preferred: boolean,
  },
  {
    deviceName: nullable(string(256)),
  },
);

const safeNonNegativeInt: AdminDecoder = (value) => {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    throw new Error("Invalid admin integer.");
  }
  return value;
};

const applyStatusCodec = fields(
  {
    state: oneOf("idle", "pending", "applied", "failed"),
    version: safeNonNegativeInt,
    error: nullable(string(1024)),
  },
  {
    updatedAt: string(64),
  },
);

const preferredLanStateCodec = fields(
  {
    route: oneOf(...REMOTE_NETWORK_ROUTES),
    tailscaleConnected: boolean,
  },
  {
    preferredLanAddresses: list(string(255), MAX_PREFERRED_LAN_ADDRESSES),
    preferredLanOnly: boolean,
    incomingConnections: list(incomingConnectionCodec, 128),
    applyStatus: applyStatusCodec,
  },
);

const preferredLanUpdateCodec = fields({
  preferredLanAddresses: list(string(255), MAX_PREFERRED_LAN_ADDRESSES),
  preferredLanOnly: boolean,
});

const preferredLanApplyCodec = fields({
  version: safeNonNegativeInt,
});

const smallPaymentPolicyCodec = fields(
  {
    enabled: boolean,
    maxSingleCny: finiteNumber(1, 100_000),
    allowForeignCurrency: boolean,
    fxBufferPct: finiteNumber(0, 30),
    maxPriceIncreasePct: nullable(finiteNumber(0, 500)),
    directUserChatOnly: boolean,
    blockAutoRenew: boolean,
    allowedAgentIds: list(identifier, MAX_SMALL_PAYMENT_ALLOWED_AGENTS),
  },
  {
    revision: safeNonNegativeInt,
    updatedAt: string(64),
  },
);

const smallPaymentUpdateCodec = fields(
  {},
  {
    enabled: boolean,
    maxSingleCny: finiteNumber(1, 100_000),
    allowForeignCurrency: boolean,
    fxBufferPct: finiteNumber(0, 30),
    maxPriceIncreasePct: nullable(finiteNumber(0, 500)),
    directUserChatOnly: boolean,
    blockAutoRenew: boolean,
    allowedAgentIds: list(identifier, MAX_SMALL_PAYMENT_ALLOWED_AGENTS),
    addAllowedAgentIds: list(identifier, MAX_SMALL_PAYMENT_ALLOWED_AGENTS),
    removeAllowedAgentIds: list(identifier, MAX_SMALL_PAYMENT_ALLOWED_AGENTS),
    expectedRevision: safeNonNegativeInt,
  },
);

export const CUSTOM_LAN_SETTINGS_CODECS: ReadonlyMap<string, OptionalRouteCodec> = new Map([
  [CUSTOM_LAN_SETTINGS_ROUTES.preferredLanGet, adminRoute(empty, preferredLanStateCodec)],
  [CUSTOM_LAN_SETTINGS_ROUTES.preferredLanUpdate, adminRoute(preferredLanUpdateCodec, preferredLanStateCodec)],
  [CUSTOM_LAN_SETTINGS_ROUTES.preferredLanApply, adminRoute(preferredLanApplyCodec, preferredLanStateCodec)],
  [CUSTOM_LAN_SETTINGS_ROUTES.smallPaymentGet, adminRoute(empty, smallPaymentPolicyCodec)],
  [CUSTOM_LAN_SETTINGS_ROUTES.smallPaymentUpdate, adminRoute(smallPaymentUpdateCodec, smallPaymentPolicyCodec)],
]);

function decodeIncomingConnection(value: unknown): IncomingDeviceConnection {
  if (!isDynamicRecord(value)) throw new Error("Invalid incoming connection.");
  const { id, sessionId, path, hostAddress, deviceAddress, preferred, deviceName } = value;
  if (
    !isString(id) ||
    !isString(sessionId) ||
    (path !== "p2p" && path !== "relay") ||
    (hostAddress !== null && !isString(hostAddress)) ||
    (deviceAddress !== null && !isString(deviceAddress)) ||
    !isBoolean(preferred) ||
    (deviceName !== undefined && deviceName !== null && !isString(deviceName))
  ) {
    throw new Error("Invalid incoming connection.");
  }
  return {
    id,
    sessionId,
    path,
    hostAddress,
    deviceAddress,
    preferred,
    ...(deviceName !== undefined ? { deviceName } : {}),
  };
}

function decodeApplyStatus(value: unknown): PreferredLanApplyStatus {
  if (!isDynamicRecord(value)) throw new Error("Invalid preferred LAN apply status.");
  const { state, version, error, updatedAt } = value;
  if (state !== "idle" && state !== "pending" && state !== "applied" && state !== "failed") {
    throw new Error("Invalid preferred LAN apply state.");
  }
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 0) {
    throw new Error("Invalid preferred LAN apply version.");
  }
  if (error !== null && !isString(error)) {
    throw new Error("Invalid preferred LAN apply error.");
  }
  if (updatedAt !== undefined && !isString(updatedAt)) {
    throw new Error("Invalid preferred LAN apply timestamp.");
  }
  return {
    state,
    version,
    error,
    ...(updatedAt !== undefined ? { updatedAt } : {}),
  };
}

export function decodePreferredLanHostStateResponse(value: unknown): RemoteNetworkRouteState {
  if (!isDynamicRecord(value) || !isRemoteNetworkRoute(value.route) || !isBoolean(value.tailscaleConnected)) {
    throw new Error("Invalid preferred LAN host state.");
  }
  const preferredLanAddresses =
    value.preferredLanAddresses === undefined ? [] : decodePreferredLanAddresses(value.preferredLanAddresses);
  if (preferredLanAddresses === null) throw new Error("Invalid preferred LAN addresses.");
  if (value.preferredLanOnly !== undefined && !isBoolean(value.preferredLanOnly)) {
    throw new Error("Invalid preferred LAN only flag.");
  }
  const incomingConnections =
    value.incomingConnections === undefined
      ? undefined
      : Array.isArray(value.incomingConnections)
        ? value.incomingConnections.map(decodeIncomingConnection)
        : null;
  if (incomingConnections === null) throw new Error("Invalid incoming connections.");
  const applyStatus = value.applyStatus === undefined ? undefined : decodeApplyStatus(value.applyStatus);
  return {
    route: value.route,
    tailscaleConnected: value.tailscaleConnected,
    preferredLanAddresses,
    preferredLanOnly: value.preferredLanOnly === true,
    ...(incomingConnections ? { incomingConnections } : {}),
    ...(applyStatus ? { applyStatus } : {}),
  };
}

export function decodeSmallPaymentPolicyResponse(value: unknown): SmallPaymentPolicy {
  return decodeSmallPaymentPolicy(value);
}
