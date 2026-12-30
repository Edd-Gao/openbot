import { decodePreferredLanAddresses } from "./ipc-remote-sessions";
import { isBoolean, isDynamicRecord, isString } from "./runtime-values";

export const DEFAULT_SMALL_PAYMENT_MAX_SINGLE_CNY = 200;
export const SMALL_PAYMENT_FX_BUFFER_PCT = 3;
export const SMALL_PAYMENT_FX_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_SMALL_PAYMENT_CNY = 100_000;
export const MAX_SMALL_PAYMENT_FX_BUFFER_PCT = 30;
export const MAX_SMALL_PAYMENT_PRICE_INCREASE_PCT = 500;
export const MAX_SMALL_PAYMENT_ALLOWED_AGENTS = 256;

export interface SmallPaymentPolicy {
  enabled: boolean;
  maxSingleCny: number;
  allowForeignCurrency: boolean;
  fxBufferPct: number;
  maxPriceIncreasePct: number | null;
  directUserChatOnly: boolean;
  blockAutoRenew: boolean;
  allowedAgentIds: string[];
  revision: number;
  updatedAt?: string;
}

export interface SmallPaymentPolicyUpdate extends Partial<Omit<SmallPaymentPolicy, "updatedAt" | "revision">> {
  expectedRevision?: number;
  addAllowedAgentIds?: string[];
  removeAllowedAgentIds?: string[];
}

export const DEFAULT_SMALL_PAYMENT_POLICY: SmallPaymentPolicy = {
  enabled: false,
  maxSingleCny: DEFAULT_SMALL_PAYMENT_MAX_SINGLE_CNY,
  allowForeignCurrency: true,
  fxBufferPct: SMALL_PAYMENT_FX_BUFFER_PCT,
  maxPriceIncreasePct: null,
  directUserChatOnly: true,
  blockAutoRenew: true,
  allowedAgentIds: [],
  revision: 0,
};

export interface PreferredLanHostUpdate {
  preferredLanAddresses: string[];
  preferredLanOnly: boolean;
}

export function isValidSmallPaymentCny(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 1 && value <= MAX_SMALL_PAYMENT_CNY;
}

export function isValidSmallPaymentFxBufferPct(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= MAX_SMALL_PAYMENT_FX_BUFFER_PCT;
}

export function isValidSmallPaymentPriceIncreasePct(value: unknown): value is number | null {
  return (
    value === null ||
    (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= MAX_SMALL_PAYMENT_PRICE_INCREASE_PCT)
  );
}

export function isValidSmallPaymentRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export function decodeAllowedAgentIds(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > MAX_SMALL_PAYMENT_ALLOWED_AGENTS) return null;
  const unique = new Set<string>();
  for (const item of value) {
    if (!isString(item)) return null;
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > 128) return null;
    unique.add(trimmed);
  }
  return [...unique];
}

export function decodeSmallPaymentPolicy(value: unknown): SmallPaymentPolicy {
  if (!isDynamicRecord(value)) throw new Error("Invalid small payment policy.");
  const {
    enabled,
    maxSingleCny,
    allowForeignCurrency,
    fxBufferPct,
    maxPriceIncreasePct,
    directUserChatOnly,
    blockAutoRenew,
    allowedAgentIds,
    revision,
    updatedAt,
  } = value;
  if (!isBoolean(enabled)) throw new Error("Invalid small payment enabled flag.");
  if (!isValidSmallPaymentCny(maxSingleCny)) throw new Error("Invalid small payment CNY limit.");
  if (!isBoolean(allowForeignCurrency)) throw new Error("Invalid foreign currency flag.");
  if (!isValidSmallPaymentFxBufferPct(fxBufferPct)) throw new Error("Invalid FX buffer percentage.");
  if (!isValidSmallPaymentPriceIncreasePct(maxPriceIncreasePct))
    throw new Error("Invalid price increase threshold percentage.");
  if (!isBoolean(directUserChatOnly)) throw new Error("Invalid direct user chat flag.");
  if (!isBoolean(blockAutoRenew)) throw new Error("Invalid block auto-renew flag.");
  const decodedAgents = decodeAllowedAgentIds(allowedAgentIds);
  if (decodedAgents === null) throw new Error("Invalid allowed agent ID list.");
  if (revision !== undefined && !isValidSmallPaymentRevision(revision)) {
    throw new Error("Invalid policy revision.");
  }
  if (updatedAt !== undefined && (!isString(updatedAt) || updatedAt.length > 64))
    throw new Error("Invalid policy updatedAt timestamp.");
  return {
    enabled,
    maxSingleCny: Math.round(maxSingleCny * 100) / 100,
    allowForeignCurrency,
    fxBufferPct: Math.round(fxBufferPct * 100) / 100,
    maxPriceIncreasePct: maxPriceIncreasePct === null ? null : Math.round(maxPriceIncreasePct * 100) / 100,
    directUserChatOnly,
    blockAutoRenew,
    allowedAgentIds: decodedAgents,
    revision: revision ?? 0,
    ...(updatedAt !== undefined ? { updatedAt } : {}),
  };
}

export function parseSmallPaymentPolicyUpdate(value: unknown): SmallPaymentPolicyUpdate {
  if (!isDynamicRecord(value)) throw new Error("Invalid small payment policy update.");
  const update: SmallPaymentPolicyUpdate = {};
  let hasField = false;

  if (value.enabled !== undefined) {
    if (!isBoolean(value.enabled)) throw new Error("Invalid small payment enabled flag.");
    update.enabled = value.enabled;
    hasField = true;
  }
  if (value.maxSingleCny !== undefined) {
    if (!isValidSmallPaymentCny(value.maxSingleCny)) throw new Error("Invalid small payment CNY limit.");
    update.maxSingleCny = Math.round(value.maxSingleCny * 100) / 100;
    hasField = true;
  }
  if (value.allowForeignCurrency !== undefined) {
    if (!isBoolean(value.allowForeignCurrency)) throw new Error("Invalid foreign currency flag.");
    update.allowForeignCurrency = value.allowForeignCurrency;
    hasField = true;
  }
  if (value.fxBufferPct !== undefined) {
    if (!isValidSmallPaymentFxBufferPct(value.fxBufferPct)) throw new Error("Invalid FX buffer percentage.");
    update.fxBufferPct = Math.round(value.fxBufferPct * 100) / 100;
    hasField = true;
  }
  if (value.maxPriceIncreasePct !== undefined) {
    if (!isValidSmallPaymentPriceIncreasePct(value.maxPriceIncreasePct))
      throw new Error("Invalid price increase threshold percentage.");
    update.maxPriceIncreasePct =
      value.maxPriceIncreasePct === null ? null : Math.round(value.maxPriceIncreasePct * 100) / 100;
    hasField = true;
  }
  if (value.directUserChatOnly !== undefined) {
    if (!isBoolean(value.directUserChatOnly)) throw new Error("Invalid direct user chat flag.");
    update.directUserChatOnly = value.directUserChatOnly;
    hasField = true;
  }
  if (value.blockAutoRenew !== undefined) {
    if (!isBoolean(value.blockAutoRenew)) throw new Error("Invalid block auto-renew flag.");
    update.blockAutoRenew = value.blockAutoRenew;
    hasField = true;
  }
  if (value.allowedAgentIds !== undefined) {
    const decoded = decodeAllowedAgentIds(value.allowedAgentIds);
    if (decoded === null) throw new Error("Invalid allowed agent ID list.");
    update.allowedAgentIds = decoded;
    hasField = true;
  }
  if (value.addAllowedAgentIds !== undefined) {
    const decoded = decodeAllowedAgentIds(value.addAllowedAgentIds);
    if (decoded === null) throw new Error("Invalid added agent ID list.");
    update.addAllowedAgentIds = decoded;
    hasField = true;
  }
  if (value.removeAllowedAgentIds !== undefined) {
    const decoded = decodeAllowedAgentIds(value.removeAllowedAgentIds);
    if (decoded === null) throw new Error("Invalid removed agent ID list.");
    update.removeAllowedAgentIds = decoded;
    hasField = true;
  }
  if (
    update.allowedAgentIds !== undefined &&
    (update.addAllowedAgentIds !== undefined || update.removeAllowedAgentIds !== undefined)
  ) {
    throw new Error("Cannot combine allowedAgentIds with addAllowedAgentIds or removeAllowedAgentIds.");
  }
  if (value.expectedRevision !== undefined) {
    if (!isValidSmallPaymentRevision(value.expectedRevision)) {
      throw new Error("Invalid expected policy revision.");
    }
    update.expectedRevision = value.expectedRevision;
  }

  if (!hasField) throw new Error("Small payment policy update requires at least one field.");
  return update;
}

export function parsePreferredLanHostUpdate(value: unknown): PreferredLanHostUpdate {
  if (!isDynamicRecord(value)) throw new Error("Invalid preferred LAN settings update.");
  if (!isBoolean(value.preferredLanOnly)) throw new Error("Invalid strict LAN flag.");
  const addresses = decodePreferredLanAddresses(value.preferredLanAddresses);
  if (addresses === null) throw new Error("Invalid preferred LAN addresses.");
  if (value.preferredLanOnly && addresses.length === 0) {
    throw new Error("Strict LAN mode requires at least one address.");
  }
  return {
    preferredLanAddresses: addresses,
    preferredLanOnly: value.preferredLanOnly,
  };
}
