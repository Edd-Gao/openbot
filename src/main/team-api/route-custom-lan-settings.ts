import { parsePreferredLanHostUpdate, parseSmallPaymentPolicyUpdate } from "@openbot/contracts/ipc";
import { isDynamicRecord } from "@openbot/contracts/runtime-values";
import {
  CUSTOM_LAN_SETTINGS_CAPABILITY,
  CUSTOM_LAN_SETTINGS_ROUTES,
} from "@openbot/contracts/team-protocol/custom-lan-settings-v1";
import { isSmallPaymentPolicyConflictError } from "../../backend/agent/small-payment-policy";
import { runCauseEffect } from "../../backend/effect-boundary";
import { isPreferredLanVersionConflictError } from "../custom-lan-settings-control";
import type { TeamApiAdmin } from "./dependencies";
import { HttpError } from "./http-error";
import type { RouteOutcome, TeamApiRequestContext } from "./request-context";
import { readJson, requireAdmin } from "./request-helpers";

const HANDLED_PATHS = new Set<string>(Object.values(CUSTOM_LAN_SETTINGS_ROUTES));

function parseApplyVersion(body: unknown): number {
  if (
    !isDynamicRecord(body) ||
    typeof body.version !== "number" ||
    !Number.isSafeInteger(body.version) ||
    body.version < 0
  ) {
    throw new HttpError(400, "Invalid preferred LAN apply version.");
  }
  return body.version;
}

export async function routeCustomLanSettings(
  context: TeamApiRequestContext,
  admin: TeamApiAdmin | undefined,
): Promise<RouteOutcome> {
  const { method, url, capabilities, member, request, response, json } = context;
  if (method !== "POST" || !HANDLED_PATHS.has(url.pathname)) return "unmatched";
  const control = admin?.customLanSettings;
  if (!control || !capabilities.has(CUSTOM_LAN_SETTINGS_CAPABILITY)) {
    throw new HttpError(400, "Custom LAN settings are not supported on this server.");
  }
  requireAdmin(member);
  const body = await readJson(request);

  if (url.pathname === CUSTOM_LAN_SETTINGS_ROUTES.preferredLanGet) {
    return json(200, control.getPreferredLan());
  }
  if (url.pathname === CUSTOM_LAN_SETTINGS_ROUTES.preferredLanUpdate) {
    let parsed: ReturnType<typeof parsePreferredLanHostUpdate>;
    try {
      parsed = parsePreferredLanHostUpdate(body);
    } catch (error) {
      throw new HttpError(400, error instanceof Error ? error.message : "Invalid preferred LAN settings.");
    }
    const { version, state } = await runCauseEffect(control.stageRemotePreferredLan(parsed));
    // Network switching is NOT triggered on localhost HTTP finish/close — it waits for the
    // remote client's explicit /preferred-lan/apply confirmation (or rolls back on timeout).
    // If the HTTP response stream closes prematurely before completing, roll back immediately.
    const onResponseClose = () => {
      if (!response.writableFinished) {
        void runCauseEffect(
          control.abortStagedPreferredLan(
            version,
            "HTTP response closed before completion; preferred LAN update rolled back.",
          ),
        ).catch(() => undefined);
      }
    };
    response.once("close", onResponseClose);
    return json(200, state);
  }
  if (url.pathname === CUSTOM_LAN_SETTINGS_ROUTES.preferredLanApply) {
    const version = parseApplyVersion(body);
    try {
      return json(200, await runCauseEffect(control.confirmAndApplyRemotePreferredLan(version)));
    } catch (error) {
      if (isPreferredLanVersionConflictError(error)) {
        throw new HttpError(409, error.message);
      }
      throw error;
    }
  }
  if (url.pathname === CUSTOM_LAN_SETTINGS_ROUTES.smallPaymentGet) {
    return json(200, control.getSmallPaymentPolicy());
  }
  if (url.pathname === CUSTOM_LAN_SETTINGS_ROUTES.smallPaymentUpdate) {
    let patch: ReturnType<typeof parseSmallPaymentPolicyUpdate>;
    try {
      patch = parseSmallPaymentPolicyUpdate(body);
    } catch (error) {
      throw new HttpError(400, error instanceof Error ? error.message : "Invalid small payment policy update.");
    }
    try {
      return json(200, await runCauseEffect(control.setSmallPaymentPolicy(patch)));
    } catch (error) {
      if (isSmallPaymentPolicyConflictError(error)) {
        throw new HttpError(409, error.message);
      }
      throw error;
    }
  }
  return "unmatched";
}
