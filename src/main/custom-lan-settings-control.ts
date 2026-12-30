import {
  type IncomingDeviceConnection,
  type PreferredLanApplyStatus,
  type PreferredLanHostUpdate,
  parsePreferredLanHostUpdate,
  type RemoteNetworkRouteChange,
  type RemoteNetworkRouteState,
  type SmallPaymentPolicy,
  type SmallPaymentPolicyUpdate,
} from "@openbot/contracts/ipc";
import { createOpenBotLogger } from "@openbot/logging";
import { Effect, Semaphore } from "effect";
import type { SmallPaymentPolicyStore } from "../backend/agent/small-payment-policy";
import { isTailscaleConnected } from "./private-network-detection";
import type { RemoteNetworkRoutePreferenceStore } from "./remote-network-route-preference-store";

const logger = createOpenBotLogger("custom-lan-settings");
const DEFAULT_REMOTE_APPLY_CONFIRM_TIMEOUT_MS = 15_000;

function formatErrorMessage(cause: unknown): string {
  if (cause instanceof Error && cause.message.trim()) return cause.message;
  return String(cause);
}

export class PreferredLanVersionConflictError extends Error {
  readonly code = "PREFERRED_LAN_VERSION_CONFLICT";
  readonly requestedVersion: number;
  readonly currentVersion: number;
  readonly currentState: PreferredLanApplyStatus["state"];

  constructor(requestedVersion: number, currentVersion: number, currentState: PreferredLanApplyStatus["state"]) {
    super(
      `Preferred LAN update version ${requestedVersion} is no longer pending (current version ${currentVersion}, state: ${currentState}).`,
    );
    this.name = "PreferredLanVersionConflictError";
    this.requestedVersion = requestedVersion;
    this.currentVersion = currentVersion;
    this.currentState = currentState;
  }
}

export function isPreferredLanVersionConflictError(error: unknown): error is PreferredLanVersionConflictError {
  return (
    error instanceof PreferredLanVersionConflictError ||
    (typeof error === "object" && error !== null && "code" in error && error.code === "PREFERRED_LAN_VERSION_CONFLICT")
  );
}

export interface CustomLanSettingsControlOptions {
  remoteNetworkRoute: Pick<RemoteNetworkRoutePreferenceStore, "get" | "set">;
  smallPaymentPolicy: SmallPaymentPolicyStore;
  applyRemoteNetworkRoute: () => Promise<void>;
  getIncomingConnections: () => IncomingDeviceConnection[];
  resolveDeviceName?: (sessionId: string) => string | null | undefined;
  isTailscaleConnected?: () => boolean;
  /** Maximum time to wait for remote client confirmation (/preferred-lan/apply) before rolling back. */
  remoteApplyConfirmTimeoutMs?: number;
  onApplyResult?: (status: PreferredLanApplyStatus) => void;
}

export interface StagedPreferredLanUpdateResult {
  version: number;
  state: RemoteNetworkRouteState;
}

export interface CustomLanSettingsControl {
  getPreferredLan(): RemoteNetworkRouteState;
  setPreferredLan(input: PreferredLanHostUpdate): Effect.Effect<RemoteNetworkRouteState, { readonly cause: unknown }>;
  /**
   * Step 1 of remote 2-phase update: validates and stages the candidate in memory
   * ONLY (never writing unconfirmed settings into the active preference store),
   * and arms a confirmation deadline that discards the candidate if the remote
   * client never confirms receipt.
   */
  stageRemotePreferredLan(
    input: PreferredLanHostUpdate,
  ): Effect.Effect<StagedPreferredLanUpdateResult, { readonly cause: unknown }>;
  /**
   * Step 2 of remote 2-phase update: invoked by the remote client ONLY after it
   * received the Step 1 response over WebRTC. Merges the staged candidate onto
   * the current active preference, persists it, applies the network route, and
   * rolls back to the active baseline on apply failure.
   */
  confirmAndApplyRemotePreferredLan(
    version: number,
  ): Effect.Effect<RemoteNetworkRouteState, { readonly cause: unknown }>;
  /**
   * Immediately discards a staged remote candidate when its HTTP response stream
   * closes before completing (interrupted/aborted before client receipt).
   */
  abortStagedPreferredLan(
    version: number,
    reason: string,
  ): Effect.Effect<RemoteNetworkRouteState, { readonly cause: unknown }>;
  /** Shared write path for legacy app.setRemoteNetworkRoute IPC (shares the same lock & rollback state). */
  setRemoteNetworkRoute(
    change: RemoteNetworkRouteChange,
  ): Effect.Effect<RemoteNetworkRouteState, { readonly cause: unknown }>;
  getSmallPaymentPolicy(): SmallPaymentPolicy;
  setSmallPaymentPolicy(
    patch: SmallPaymentPolicyUpdate,
  ): Effect.Effect<SmallPaymentPolicy, { readonly cause: unknown }>;
  dispose(): void;
}

interface PendingRemotePreferredLan {
  readonly version: number;
  readonly candidate: PreferredLanHostUpdate;
  timer: ReturnType<typeof setTimeout> | null;
}

export function createCustomLanSettingsControl(options: CustomLanSettingsControlOptions): CustomLanSettingsControl {
  const networkChanges = Semaphore.makeUnsafe(1);
  const tailscaleCheck = options.isTailscaleConnected ?? isTailscaleConnected;
  const confirmTimeoutMs = options.remoteApplyConfirmTimeoutMs ?? DEFAULT_REMOTE_APPLY_CONFIRM_TIMEOUT_MS;
  let pendingRemote: PendingRemotePreferredLan | null = null;
  let mutationVersion = 0;
  let lastApplyStatus: PreferredLanApplyStatus = {
    state: "idle",
    version: 0,
    error: null,
  };
  let disposed = false;

  function enrichedIncomingConnections(): IncomingDeviceConnection[] {
    return options.getIncomingConnections().map((connection) => {
      if (connection.deviceName !== undefined) return connection;
      const resolved = options.resolveDeviceName?.(connection.sessionId);
      return resolved ? { ...connection, deviceName: resolved } : connection;
    });
  }

  function snapshotPreferredLan(): RemoteNetworkRouteState {
    return {
      ...options.remoteNetworkRoute.get(),
      incomingConnections: enrichedIncomingConnections(),
      tailscaleConnected: tailscaleCheck(),
      applyStatus: { ...lastApplyStatus },
    };
  }

  function recordApplyStatus(status: PreferredLanApplyStatus): void {
    lastApplyStatus = { ...status };
    options.onApplyResult?.({ ...status });
  }

  function clearPendingTimer(pending: PendingRemotePreferredLan | null): void {
    if (pending?.timer !== null && pending?.timer !== undefined) {
      clearTimeout(pending.timer);
      pending.timer = null;
    }
  }

  function discardPendingRemoteLocked(targetVersion: number, reason: string): Effect.Effect<RemoteNetworkRouteState> {
    return Effect.sync(() => {
      if (
        disposed ||
        pendingRemote === null ||
        pendingRemote.version !== targetVersion ||
        mutationVersion !== targetVersion
      ) {
        return snapshotPreferredLan();
      }
      clearPendingTimer(pendingRemote);
      pendingRemote = null;

      logger.warn("Discarding unconfirmed staged preferred LAN candidate.", {
        version: targetVersion,
        reason,
      });

      // Step 1 never writes into options.remoteNetworkRoute, so the active
      // preference store on disk and in memory is already clean and untouched.
      recordApplyStatus({
        state: "failed",
        version: targetVersion,
        error: reason,
        updatedAt: new Date().toISOString(),
      });
      return snapshotPreferredLan();
    });
  }

  function applySynchronousRouteUpdate(
    computeNext: (
      previous: ReturnType<RemoteNetworkRoutePreferenceStore["get"]>,
    ) => ReturnType<RemoteNetworkRoutePreferenceStore["get"]>,
  ): Effect.Effect<RemoteNetworkRouteState, { readonly cause: unknown }> {
    return networkChanges.withPermit(
      Effect.gen(function* () {
        // Always merge from the active, confirmed preference store — never from any
        // unconfirmed remote candidate staged in memory.
        const activeOnDisk = options.remoteNetworkRoute.get();
        const next = yield* Effect.try({
          try: () => computeNext(activeOnDisk),
          catch: (cause) => ({ cause }),
        });
        if (next.preferredLanOnly && !next.preferredLanAddresses?.length) {
          return yield* Effect.fail({ cause: new Error("Strict LAN mode requires at least one address.") });
        }
        // Persist FIRST before cancelling any existing pending remote timer or bumping version,
        // so a disk write failure leaves any previously staged version's schedule intact.
        const saved = yield* options.remoteNetworkRoute.set(next);
        clearPendingTimer(pendingRemote);
        pendingRemote = null;
        const targetVersion = ++mutationVersion;

        const applyResult = yield* Effect.result(
          Effect.tryPromise({
            try: () => options.applyRemoteNetworkRoute(),
            catch: (cause) => ({ cause }),
          }),
        );
        if (applyResult._tag === "Failure") {
          const errMsg = formatErrorMessage(applyResult.failure.cause);
          logger.warn("Preferred LAN network apply failed; rolling back.", {
            version: targetVersion,
            error: errMsg,
          });
          if (targetVersion === mutationVersion) {
            yield* Effect.result(
              options.remoteNetworkRoute.set(activeOnDisk).pipe(
                Effect.andThen(
                  Effect.tryPromise({
                    try: () => options.applyRemoteNetworkRoute(),
                    catch: (cause) => ({ cause }),
                  }),
                ),
              ),
            );
            recordApplyStatus({
              state: "failed",
              version: targetVersion,
              error: errMsg,
              updatedAt: new Date().toISOString(),
            });
          }
          return yield* Effect.fail(applyResult.failure);
        }
        if (targetVersion === mutationVersion) {
          recordApplyStatus({
            state: "applied",
            version: targetVersion,
            error: null,
            updatedAt: new Date().toISOString(),
          });
        }
        return {
          ...saved,
          incomingConnections: enrichedIncomingConnections(),
          tailscaleConnected: tailscaleCheck(),
          applyStatus: { ...lastApplyStatus },
        };
      }),
    );
  }

  return {
    getPreferredLan: snapshotPreferredLan,
    setPreferredLan: Effect.fn("CustomLanSettings.setPreferredLan")(function* (rawInput: PreferredLanHostUpdate) {
      const parsed = yield* Effect.try({
        try: () => parsePreferredLanHostUpdate(rawInput),
        catch: (cause) => ({ cause }),
      });
      return yield* applySynchronousRouteUpdate((previous) => ({
        ...previous,
        preferredLanAddresses: parsed.preferredLanAddresses,
        preferredLanOnly: parsed.preferredLanOnly,
      }));
    }),
    stageRemotePreferredLan: Effect.fn("CustomLanSettings.stageRemotePreferredLan")(function* (
      rawInput: PreferredLanHostUpdate,
    ) {
      const parsed = yield* Effect.try({
        try: () => parsePreferredLanHostUpdate(rawInput),
        catch: (cause) => ({ cause }),
      });
      return yield* networkChanges.withPermit(
        Effect.sync(() => {
          // Stage candidate strictly in memory — NEVER write unconfirmed settings into
          // options.remoteNetworkRoute so local partial route updates, peer reconnects,
          // and host restarts only ever see confirmed active settings.
          clearPendingTimer(pendingRemote);
          const targetVersion = ++mutationVersion;
          const timer = setTimeout(() => {
            void Effect.runPromise(
              networkChanges.withPermit(
                discardPendingRemoteLocked(
                  targetVersion,
                  "Remote client did not confirm receipt before timeout; preferred LAN update rolled back.",
                ),
              ),
            ).catch((cause) => {
              logger.warn("Unexpected error discarding timed-out preferred LAN candidate.", {
                version: targetVersion,
                error: formatErrorMessage(cause),
              });
            });
          }, confirmTimeoutMs);
          timer.unref?.();
          pendingRemote = {
            version: targetVersion,
            candidate: {
              preferredLanAddresses: [...parsed.preferredLanAddresses],
              preferredLanOnly: parsed.preferredLanOnly,
            },
            timer,
          };
          recordApplyStatus({
            state: "pending",
            version: targetVersion,
            error: null,
            updatedAt: new Date().toISOString(),
          });
          return {
            version: targetVersion,
            state: snapshotPreferredLan(),
          };
        }),
      );
    }),
    confirmAndApplyRemotePreferredLan: Effect.fn("CustomLanSettings.confirmAndApplyRemotePreferredLan")(function* (
      version: number,
    ) {
      return yield* networkChanges.withPermit(
        Effect.gen(function* () {
          if (pendingRemote === null && lastApplyStatus.state === "applied" && lastApplyStatus.version === version) {
            return snapshotPreferredLan();
          }
          if (pendingRemote === null || pendingRemote.version !== version || mutationVersion !== version) {
            return yield* Effect.fail({
              cause: new PreferredLanVersionConflictError(version, mutationVersion, lastApplyStatus.state),
            });
          }
          const { candidate } = pendingRemote;
          clearPendingTimer(pendingRemote);
          pendingRemote = null;

          const activeBaseline = options.remoteNetworkRoute.get();
          const next = {
            ...activeBaseline,
            preferredLanAddresses: [...candidate.preferredLanAddresses],
            preferredLanOnly: candidate.preferredLanOnly,
          };
          if (next.preferredLanOnly && !next.preferredLanAddresses?.length) {
            const errMsg = "Strict LAN mode requires at least one address.";
            recordApplyStatus({
              state: "failed",
              version,
              error: errMsg,
              updatedAt: new Date().toISOString(),
            });
            return snapshotPreferredLan();
          }

          const persistResult = yield* Effect.result(options.remoteNetworkRoute.set(next));
          if (persistResult._tag === "Failure") {
            const persistErrMsg = formatErrorMessage(persistResult.failure.cause);
            logger.warn("Confirmed remote preferred LAN persistence failed; active baseline unchanged.", {
              version,
              error: persistErrMsg,
            });
            if (version === mutationVersion) {
              recordApplyStatus({
                state: "failed",
                version,
                error: persistErrMsg,
                updatedAt: new Date().toISOString(),
              });
            }
            return snapshotPreferredLan();
          }

          const applyResult = yield* Effect.result(
            Effect.tryPromise({
              try: () => options.applyRemoteNetworkRoute(),
              catch: (cause) => cause,
            }),
          );
          if (applyResult._tag === "Success") {
            if (version === mutationVersion) {
              recordApplyStatus({
                state: "applied",
                version,
                error: null,
                updatedAt: new Date().toISOString(),
              });
            }
            return snapshotPreferredLan();
          }

          const applyErrMsg = formatErrorMessage(applyResult.failure);
          logger.warn("Confirmed remote preferred LAN network apply failed; rolling back.", {
            version,
            error: applyErrMsg,
          });
          const rollbackPersist = yield* Effect.result(options.remoteNetworkRoute.set(activeBaseline));
          let rollbackNote = "";
          if (rollbackPersist._tag === "Failure") {
            rollbackNote = ` (rollback persist failed: ${formatErrorMessage(rollbackPersist.failure.cause)})`;
          } else {
            const rollbackApply = yield* Effect.result(
              Effect.tryPromise({
                try: () => options.applyRemoteNetworkRoute(),
                catch: (cause) => cause,
              }),
            );
            if (rollbackApply._tag === "Failure") {
              rollbackNote = ` (rollback apply failed: ${formatErrorMessage(rollbackApply.failure)})`;
            }
          }
          if (version === mutationVersion) {
            recordApplyStatus({
              state: "failed",
              version,
              error: `${applyErrMsg}${rollbackNote}`,
              updatedAt: new Date().toISOString(),
            });
          }
          return snapshotPreferredLan();
        }),
      );
    }),
    abortStagedPreferredLan: Effect.fn("CustomLanSettings.abortStagedPreferredLan")(function* (
      version: number,
      reason: string,
    ) {
      return yield* networkChanges.withPermit(discardPendingRemoteLocked(version, reason));
    }),
    setRemoteNetworkRoute: Effect.fn("CustomLanSettings.setRemoteNetworkRoute")(function* (
      change: RemoteNetworkRouteChange,
    ) {
      return yield* applySynchronousRouteUpdate((previous) => ({
        ...previous,
        ...change,
      }));
    }),
    getSmallPaymentPolicy: () => options.smallPaymentPolicy.get(),
    setSmallPaymentPolicy: (patch) => options.smallPaymentPolicy.update(patch),
    dispose() {
      disposed = true;
      clearPendingTimer(pendingRemote);
      pendingRemote = null;
    },
  };
}
