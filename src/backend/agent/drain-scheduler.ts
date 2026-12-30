import { randomUUID } from "node:crypto";
import { agentProviderName } from "@openbot/contracts/agent-providers";
import { isStudioProject } from "@openbot/contracts/game-studio";
import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import {
  AGENT_EXCHANGE_ITEM_TYPE,
  AGENT_PROVIDERS,
  AGENT_WELCOME_ITEM_TYPE,
  type AgentModelOption,
  type AgentSummary,
  CHANNEL_RESUME_ITEM_TYPE,
  type ConversationMessage,
  type ConversationSnapshot,
  type QueueDelivery,
  type TeamRole,
  type WorkflowStepStartWait,
  workspaceAccessEnforced,
} from "@openbot/contracts/ipc";
import type { ClientComputerInfo } from "@openbot/contracts/team-protocol/client-computer-v1";
import { isFixedSourceText, isPoolSignInText, matchingSourceKeys, sourceText } from "@openbot/i18n/source";
import { createOpenBotLogger, redactText, toLogValue } from "@openbot/logging";
import { classifyFailure } from "@openbot/telemetry";
import { classifyUserError, qoderSessionWriteError } from "@openbot/user-errors";
import { Cause, Deferred, Effect, Exit, Result, Schema } from "effect";
import {
  type AgentClient,
  type AgentProvider,
  fixedContextCompaction,
  MuseSessionInUseError,
  ProviderExitedBeforeStartError,
  ProviderModelLimitedError,
  ProviderModelNotOfferedError,
  ProviderSavedSessionOpenTimedOutError,
  ProviderSessionBusyError,
  ProviderSessionOpenTimedOutError,
  ProviderSettingsConflictError,
  ProviderSignInUnreachableError,
  ProviderStoppedError,
  ProviderTurnActiveError,
  RetryableSessionSetupError,
} from "../agent-client";
import type { AgentStore } from "../agent-store";
import type { ChannelService } from "../channel-service";
import { incomingAgentExchange } from "../conversation-snapshots";
import { BusyDatabasePeriods, isDatabaseBusy } from "../database/busy-database";
import { causeHelpers, reportOriginalFailure } from "../effect-boundary";
import {
  channelLane,
  type DeliveryContext,
  laneChannelId,
  type MailboxStore,
  MESSAGING_LANE,
  type ReminderReference,
} from "../mailbox-store";
import type { MessagingThreads } from "../messaging/messaging-threads";
import { ProcessLimitStartError } from "../process-limit-start";
import { decodeTurnResponse } from "../protocol";
import { ProviderSignInError } from "../provider-client-effects";
import { isBareCompactCommand, isCompactCommand, isSlashCommand } from "../slash-command";
import type { StoredStateFailure } from "../stored-state-effects";
import { WindowsBlockedStartError } from "../windows-file-block";
import { TimeoutError } from "../with-timeout";
import { type automaticApiReference, referenceBlock } from "./api-reference";
import { userComputerTurnNote } from "./client-computer-tools";
import type { ContextCompaction } from "./context-compaction";
import type { ConversationRuntime } from "./conversation-runtime";
import {
  type AnsweredRoutine,
  agentNamesById,
  type ChatGuidance,
  CURRENT_MESSAGE_SEPARATOR,
  combinedPromptInput,
  type DeliveryInputItem,
  deliveryPromptInput,
  informationalTaskTurn,
  joinCompactCommand,
  type OpenThreadNote,
  prependPromptText,
  readPastedTexts,
  restartedResultInput,
  restatedContinuationInput,
  type ShownReport,
  type TagReferenceSource,
  type TaskReportState,
  zonedTime,
} from "./delivery-content";
import { localTimeBlock, restartWakeText, type StopNote } from "./developer-instructions";
import type { DuplicationGate } from "./duplication-gate";
import type { FailureContext } from "./failure-signal";
import { handoffHasHistory, unsentHandoff } from "./handoff-history";
import type { LiveVoiceRelayed } from "./live-voice";
import type { MailboxSync } from "./mailbox-sync";
import { isMcpTaskSender, permitsMcpTasks, personWritesInMcpTask, readMcpTaskGrant } from "./mcp-task-access";
import { savedMeetingContext } from "./meet-notes";
import type { MemoryHold } from "./memory-hold";
import { isLanguageSample, userLanguageSample } from "./openbot-personality";
import type { PlanContinuation } from "./plan-continuation";
import type { ProfileSave } from "./profile-save";
import {
  isBalanceDiagnostic,
  isPlanLimitDiagnostic,
  providerResetDelayMs,
  usageLimitCause,
} from "./provider-diagnostics";
import { PROVIDER_MISSING_KEYS } from "./provider-refusal";
import type { ProviderRuntime } from "./provider-runtime";
import type { RoutineScheduler } from "./routine-scheduler";
import { REPLY_DELAYS_MS, RoutineStartRetry } from "./routine-start-retry";
import { sessionSettingsOverrides } from "./session-settings";
import {
  evaluateSmallPaymentTurnNote,
  type SmallPaymentDeliveryContext,
  type SmallPaymentPolicyRuntimeSnapshot,
} from "./small-payment-policy";
import type { StoppedProgramsNote } from "./stopped-programs";
import {
  isCodexCompactionRefusal,
  isCodexHistoryLocked,
  isCodexManagedPolicyRefusal,
  isCodexPolicyNetworkRefusal,
  isCodexThreadInUse,
  isMissingProviderSessionError,
  isRequestTimeout,
} from "./thread-items";
import type { ThreadLifecycle } from "./thread-lifecycle";
import { type BlockedBackups, type DeliveryStart, turnStoppedNotice, usageLimitBackupsText } from "./turn-lifecycle";
import { TurnSlots } from "./turn-slots";
import { UNREAD_REPLIES_IN_TURN, unreadRepliesNote } from "./unread-replies";
import { type RunAccount, runAccountKey, runAccountOf, type UsageLimitGate } from "./usage-limit-gate";
import { checkAgentFolders, codexSandboxPolicy, providerWorkspace } from "./workspace-sandbox";

export const REMOVED_ENDPOINT_MESSAGE = sourceText("error.agent.endpointRemoved");

const logger = createOpenBotLogger("drain-scheduler");
const RETRY_PROMISE_KEYS: ReadonlySet<string> = new Set([
  "error.provider.cliTimedOut",
  "error.provider.opencodeStillStarting",
]);
const TURN_START_GRACE_MS = 5 * 60_000;
export const OTHER_WORK_HOLDS: ReadonlySet<string> = new Set([
  "active-turn",
  "provider-turn",
  "one-turn",
  "channel-turn",
  "task-limit",
  "channel",
  "compaction",
  "routine",
]);
const OWN_LANE_HOLDS: ReadonlySet<string> = new Set(["drain-running", "active-turn"]);
const PROVIDER_SESSION_BUSY_RETRY_MS = 15_000;
const PROVIDER_SESSION_BUSY_RETRY_MAX_MS = 2 * 60_000;
const STOPPED_TURN_RECHECK_MS = 5_000;
const SESSION_RESUME_TIMEOUT_RETRIES = 3;
const PROVIDER_RESTART_POLL_MS = 100;
const REPLY_RETRY_AFTER_RESTART_MS = 60 * 60_000;
const REPLY_NOTE_AFTER_RESTART_MS = 7 * 24 * 60 * 60_000;

interface SessionRetry {
  refusals: number;
  waiting: boolean;
  startFailureReported: boolean;
  resumeTimeouts: Map<string, number>;
}

export interface TurnInputHooks {
  tagReferences(agentId: string, threadId: string | null): TagReferenceSource;
  liveVoiceRelayed(deliveryId: string): LiveVoiceRelayed | null;
  spoken(deliveryId: string): boolean;
  fromChrome(deliveryId: string): boolean;
  appChrome(agentId: string, threadId: string | null, deliveries: readonly DeliveryContext[]): boolean;
  sendsVoiceAudio(provider: string): boolean;
  sharedComputers(memberId: string | undefined): readonly ClientComputerInfo[];
  senderRole(memberId: string | undefined): TeamRole | null;
  isTrustedOwner?(memberId: string | undefined): boolean;
  closedQuestions(deliveryId: string): readonly string[];
  personAnswers(delivery: QueueDelivery): readonly string[];
  dropClosedTeammateQuestion(deliveryId: string): boolean;
  chatGuidance: ChatGuidance;
}

export interface DrainHooks extends TurnInputHooks {
  apiReference: typeof automaticApiReference;
  emitError(code: string, error: unknown, agentId?: string, context?: FailureContext): void;
  isStopping(): boolean;
  isDeleting(agentId: string): boolean;
  servesModel(model: string, provider: AgentProvider, configRevision: number | null): boolean;
  prepareGame(agent: AgentSummary): void;
  runsSubagents(agentId: string): boolean;
  redactMcp(text: string): string;
  hasMeetingTranscript(threadId: string): boolean;
  smallPaymentPolicy?: () => SmallPaymentPolicyRuntimeSnapshot;
  reminderText(agent: AgentSummary, threadId: string, ref: ReminderReference): string | null;
  reminderFailed(ref: ReminderReference): void;
  restartWakeNote(threadId: string): StopNote | undefined;
  requeueChannelDelivery(deliveryId: string, continueWork?: boolean, backupWait?: boolean): Effect.Effect<boolean>;
  blockedBackups(agentId: string): BlockedBackups | null;
  mayFailOver(agentId: string): boolean;
  mayContinueOnBackup(agentId: string): boolean;
  runAgent(agent: AgentSummary, taskId: string | null): AgentSummary;
  runStarted(agent: AgentSummary, taskId: string, run: AgentSummary, messageIds: readonly string[]): void;
  runFailsOver(agent: AgentSummary, taskId: string, run: AgentSummary): boolean;
  followPendingRuntime(agentId: string): boolean;
  followUsageLimit(agentId: string, returnOnly?: boolean): boolean;
  pendingRuntimeWaits(agentId: string): boolean;
  settleStaleTaskTurns(agentId: string): void;
  turnEndState(turnId: string): "completing" | "ended" | null;
  turnRunning(turnId: string): boolean;
  staleTurnSettlement(
    agentId: string,
    threadId: string,
    turnId: string,
    channelLaneId: string | undefined,
  ): Effect.Effect<void> | null;
  orphanedDeliveryRecovery(agentId: string, laneId: string | null): Effect.Effect<void> | null;
  forgetRequeuedProviderExit(deliveryId: string): void;
  startEnded(agentId: string, deliveryIds: readonly string[]): void;
  relayHeldAnswers(deliveryId: string, note?: Effect.Effect<void>): Effect.Effect<void>;
  continuationsSettled(agentId: string, deliveryIds: readonly string[]): Effect.Effect<void>;
  turnRestarting(turnId: string): void;
  routineRunOpen(deliveryId: string): boolean;
  stopNote(threadId: string): StopNote | undefined;
  runsAgainAfterEmptyAnswer(deliveryId: string): boolean;
  clearStopNote(threadId: string, sent: StopNote | undefined, turnId?: string): void;
  stoppedProgramsNote(agentId: string): StoppedProgramsNote | undefined;
  stoppedProgramsTold(agentId: string, note: StoppedProgramsNote): void;
  deliveriesStarting(deliveryIds: readonly string[], start: DeliveryStart): void;
  startRequestedNewChat(agentId: string, queuedRuns?: readonly string[]): Effect.Effect<void>;
  startRequestedChannelContext(agentId: string, channelId: string): Effect.Effect<void>;
  dropRequestedNewChat(agentId: string): void;
  newChatBeforeQueued(agentId: string, deliveryIds: readonly string[]): boolean;
  signInWait(agentId: string, provider: AgentProvider): void;
  stoppedTurnBlocks(agentId: string): boolean;
  waitsForStoppedTurn(agentId: string): boolean;
  waitsForConnection(agent: AgentSummary): boolean;
  offlineBackupReady(agentId: string): boolean;
  offlineWait(agentId: string, deliveryIds: readonly string[], provider: AgentProvider, model: string): void;
  routineRunStarts(agentId: string, threadId: string): void;
  waitsForPersonInTurn(agentId: string, turnId: string): boolean;
}

export interface TaskLanes {
  threadId(taskId: string): string | null;
  openTaskIds(agentId: string): readonly string[];
  limit(agentId: string): number;
  oneTurnAtATime(agentId: string): boolean;
  isRoutineThread(taskId: string): boolean;
  taskReport(taskId: string, messageId: string): TaskReportState | null;
  followUpFailure(taskId: string, delivery: QueueDelivery, reason: string): string | null;
  openThreads(agentId: string): OpenThreadNote[];
  shownReports(agentId: string, messages: readonly ConversationMessage[], batchIds: ReadonlySet<string>): ShownReport[];
  reportsNoted(reports: readonly ShownReport[]): void;
}

interface Lane {
  readonly agentId: string;
  readonly taskId: string | null;
}

interface ShownTaskMessages {
  readonly agentId: string;
  readonly threadId: string;
  readonly deliveryIds: readonly string[];
}

interface StartAttempt {
  readonly startedAt: number;
  readonly mcpServerWaitEnded: Deferred.Deferred<void>;
  ended: boolean;
}

function laneTaskId(lane: Lane): string | null {
  return lane.taskId !== null && lane.taskId !== MESSAGING_LANE && laneChannelId(lane.taskId) === null
    ? lane.taskId
    : null;
}

function laneKey(lane: Lane): string {
  return lane.taskId === null ? lane.agentId : `${lane.agentId}\u0000${lane.taskId}`;
}

function laneOf(key: string): Lane {
  const separator = key.indexOf("\u0000");
  return separator < 0
    ? { agentId: key, taskId: null }
    : { agentId: key.slice(0, separator), taskId: key.slice(separator + 1) };
}

const mainLane = (agentId: string): Lane => ({ agentId, taskId: null });
const messagingLane = (agentId: string): Lane => ({ agentId, taskId: MESSAGING_LANE });

export interface DrainSchedulerOptions {
  store: AgentStore;
  mailbox: MailboxStore;
  mailboxSync: MailboxSync;
  conversation: ConversationRuntime;
  providers: ProviderRuntime;
  duplication: DuplicationGate;
  profileSave: ProfileSave;
  compaction: ContextCompaction;
  routines: RoutineScheduler;
  threads: ThreadLifecycle;
  memory: MemoryHold;
  usageLimits: UsageLimitGate;
  planContinuation: PlanContinuation;
  tasks: TaskLanes;
  hooks: DrainHooks;
  channels?: ChannelService;
  messaging?: MessagingThreads;
}

export class DrainScheduler {
  readonly #store: AgentStore;
  readonly #mailbox: MailboxStore;
  readonly #mailboxSync: MailboxSync;
  readonly #conversation: ConversationRuntime;
  readonly #providers: ProviderRuntime;
  readonly #duplication: DuplicationGate;
  readonly #profileSave: ProfileSave;
  readonly #compaction: ContextCompaction;
  readonly #routines: RoutineScheduler;
  readonly #threads: ThreadLifecycle;
  readonly #memory: MemoryHold;
  readonly #usageLimits: UsageLimitGate;
  readonly #planContinuation: PlanContinuation;
  readonly #tasks: TaskLanes;
  readonly #slots: TurnSlots;
  readonly #slotWaiters = new Set<string>();
  #wakingSlotWaiters = false;
  readonly #hooks: DrainHooks;
  readonly #channels: ChannelService | undefined;
  readonly #messaging: MessagingThreads | undefined;
  readonly #drainingLanes = new Set<string>();
  readonly #requeuedAtLimit = new Set<string>();
  readonly #settingsHolds = new Map<string, number>();
  readonly #providerTurnHolds = new Set<string>();
  readonly #refusedStarts = new Map<string, "waits" | "due">();
  readonly #refusedSignIns = new Map<string, { agentId: string; provider: AgentProvider }>();
  readonly #taskTurnPasses = new Map<string, Set<string>>();
  readonly #busyRetries = new Map<string, SessionRetry>();
  readonly #stoppedTurnRechecks = new Map<string, object>();
  readonly #drainCalls = new Map<string, number>();
  readonly #reportedHolds = new Map<string, string>();
  readonly #turnModels = new Map<string, { turnId: string; model: string; run: RunAccount }>();
  readonly #startingAgents = new Map<AgentProvider, readonly string[]>();
  readonly #scheduledDrains = new Set<string>();
  readonly #settlingTurns = new Set<string>();
  readonly #recoveringLanes = new Set<string>();
  readonly #drainTasks = new Map<string, Deferred.Deferred<void, DeliveryStartFailed>>();
  readonly #unconfirmedStarts = new Map<string, Deferred.Deferred<void>>();
  readonly #startAttempts = new Map<string, StartAttempt>();
  readonly #busyPeriods = new BusyDatabasePeriods();
  readonly #startRetry = new RoutineStartRetry({
    retry: (deliveryId, agentId, provider) => Effect.runFork(this.#retryRoutineStart(deliveryId, agentId, provider)),
  });
  readonly #replyRetry = new RoutineStartRetry({
    retry: (deliveryId, agentId, provider) => Effect.runFork(this.#retryReplyStart(deliveryId, agentId, provider)),
    delays: REPLY_DELAYS_MS,
  });

  constructor(options: DrainSchedulerOptions) {
    this.#store = options.store;
    this.#mailbox = options.mailbox;
    this.#mailbox.useReplyRetries((deliveryId) => this.#replyRetry.tried(deliveryId));
    this.#mailboxSync = options.mailboxSync;
    this.#conversation = options.conversation;
    this.#providers = options.providers;
    this.#duplication = options.duplication;
    this.#profileSave = options.profileSave;
    this.#compaction = options.compaction;
    this.#routines = options.routines;
    this.#threads = options.threads;
    this.#memory = options.memory;
    this.#usageLimits = options.usageLimits;
    this.#planContinuation = options.planContinuation;
    this.#tasks = options.tasks;
    this.#hooks = options.hooks;
    this.#channels = options.channels;
    this.#messaging = options.messaging;
    this.#slots = new TurnSlots({
      limit: () => this.#memory.turnLimit(),
      lanes: () =>
        this.#store
          .list()
          .flatMap((agent) => this.#lanesOf(agent.id))
          .map(laneKey),
      isRunning: (key) => {
        const lane = laneOf(key);
        return this.#compactionHolds(lane) || (this.#laneRunning(lane) && !this.#waitsOnlyForPerson(lane));
      },
      isWaiting: (key) => {
        const lane = laneOf(key);
        return (
          this.#mailbox.nextQueued(lane.agentId, lane.taskId) !== null &&
          this.#memory.mayDrain() &&
          this.#mayStartNow(lane)
        );
      },
      head: (key) => {
        const lane = laneOf(key);
        const delivery = this.#mailbox.nextQueued(lane.agentId, lane.taskId)?.delivery;
        if (!delivery) return null;
        const fromPerson =
          delivery.sender.kind === "user" &&
          (laneChannelId(lane.taskId) === null || this.#channels?.deliveryAnswersPerson(delivery.id) !== false);
        return { createdAt: delivery.createdAt, fromPerson };
      },
    });
  }

  meetingContext(agent: AgentSummary, threadId: string | null, question: string) {
    if (!threadId || !this.#hooks.hasMeetingTranscript(threadId)) return;
    const context = savedMeetingContext(this.#store.database, agent, threadId, question);
    return context ? this.#hooks.redactMcp(context) : undefined;
  }

  mayDrain(agentId: string): boolean {
    return this.#heldBy(mainLane(agentId)) === null;
  }

  #lanesOf(agentId: string): Lane[] {
    const channels = new Set(this.#mailbox.channelLanes(agentId));
    for (const snapshot of this.#conversation.workingChannelSnapshots(agentId)) {
      const channelId = this.#conversation.channelForThread(snapshot.threadId);
      if (channelId) channels.add(channelLane(channelId));
    }
    return [
      mainLane(agentId),
      messagingLane(agentId),
      ...this.#tasks.openTaskIds(agentId).map((taskId) => ({ agentId, taskId })),
      ...[...channels].map((taskId) => ({ agentId, taskId })),
    ];
  }

  #runningChannelTurns(agentId: string, exceptLaneId: string | null): number {
    return this.#lanesOf(agentId).filter(
      (other) => other.taskId !== exceptLaneId && laneChannelId(other.taskId) !== null && this.#laneRunning(other),
    ).length;
  }

  #runningTasks(agentId: string, exceptTaskId: string | null): number {
    return this.#tasks
      .openTaskIds(agentId)
      .filter((other) => other !== exceptTaskId && this.#laneRunning({ agentId, taskId: other })).length;
  }

  #laneRunning(lane: Lane): boolean {
    return (
      this.#drainingLanes.has(laneKey(lane)) ||
      this.#laneTurnActive(lane) ||
      this.#mailbox.laneActive(lane.agentId, lane.taskId)
    );
  }

  #otherLaneRuns(lane: Lane): boolean {
    return this.#lanesOf(lane.agentId).some((other) => other.taskId !== lane.taskId && this.#laneRunning(other));
  }

  #processInUse(lane: Lane, run: AgentSummary): boolean {
    const account = runAccountKey(runAccountOf(run));
    return this.#lanesOf(lane.agentId).some((other) => {
      if (other.taskId === lane.taskId || !this.#laneRunning(other)) return false;
      const turnId = this.#activeTurnId(other);
      const used = turnId === null ? undefined : this.accountForTurn(lane.agentId, turnId);
      return used === undefined || runAccountKey(used) === account;
    });
  }

  #laneTurnActive(lane: Lane): boolean {
    return this.#activeTurnId(lane) !== null;
  }

  #waitsOnlyForPerson(lane: Lane): boolean {
    if (this.#drainingLanes.has(laneKey(lane))) return false;
    const turnId = this.#activeTurnId(lane);
    return turnId !== null && this.#hooks.waitsForPersonInTurn(lane.agentId, turnId);
  }

  #activeTurnId(lane: Lane): string | null {
    if (lane.taskId === null || lane.taskId === MESSAGING_LANE || laneChannelId(lane.taskId) !== null)
      return this.#heldTurnSnapshot(lane)?.activeTurnId ?? null;
    const threadId = this.#tasks.threadId(lane.taskId);
    if (threadId === null) return null;
    return (
      this.#conversation
        .workingTaskSnapshots(lane.agentId)
        .find((snapshot) => snapshot.threadId === threadId && snapshot.activeTurnId)?.activeTurnId ?? null
    );
  }

  #ownThreadTurn(agentId: string, messaging: boolean) {
    return [...this.#conversation.activeSnapshots()].find(
      ([id, snapshot]) =>
        id === agentId &&
        Boolean(snapshot.activeTurnId) &&
        !this.#conversation.isSideThread(snapshot.threadId) &&
        messaging ===
          (snapshot.threadId !== null &&
            this.#conversation.isExecutionThread(snapshot.threadId) &&
            this.#messaging?.inMessagingLane(agentId, snapshot.threadId) === true),
    )?.[1];
  }

  #heldTurnSnapshot(lane: Lane) {
    if (lane.taskId === null || lane.taskId === MESSAGING_LANE)
      return this.#ownThreadTurn(lane.agentId, lane.taskId === MESSAGING_LANE);
    const channelId = laneChannelId(lane.taskId);
    if (channelId === null) return undefined;
    return this.#conversation
      .workingChannelSnapshots(lane.agentId)
      .find((snapshot) => this.#conversation.channelForThread(snapshot.threadId) === channelId);
  }

  #settleStaleTurn(lane: Lane): void {
    const snapshot = this.#heldTurnSnapshot(lane);
    const turnId = snapshot?.activeTurnId;
    if (!snapshot?.threadId || !turnId || this.#settlingTurns.has(turnId)) return;
    const channelLaneId = lane.taskId !== null && laneChannelId(lane.taskId) !== null ? lane.taskId : undefined;
    const settlement = this.#hooks.staleTurnSettlement(lane.agentId, snapshot.threadId, turnId, channelLaneId);
    if (!settlement) return;
    this.#settlingTurns.add(turnId);
    Effect.runFork(settlement.pipe(Effect.ensuring(Effect.sync(() => this.#settlingTurns.delete(turnId)))));
  }

  #recoverIdleLane(lane: Lane): void {
    const { agentId, taskId } = lane;
    const key = laneKey(lane);
    if (
      (taskId !== null && laneChannelId(taskId) === null) ||
      this.#recoveringLanes.has(key) ||
      this.#laneTurnActive(lane) ||
      !this.#mailbox.laneActive(agentId, taskId)
    )
      return;
    const recovery = this.#hooks.orphanedDeliveryRecovery(agentId, taskId);
    if (!recovery) return;
    this.#recoveringLanes.add(key);
    Effect.runFork(recovery.pipe(Effect.ensuring(Effect.sync(() => this.#recoveringLanes.delete(key)))));
  }

  #recoverOtherChannelLanes(lane: Lane): void {
    for (const taskId of this.#mailbox.channelLanes(lane.agentId))
      if (taskId !== lane.taskId) this.#recoverIdleLane({ agentId: lane.agentId, taskId });
  }

  #compactionHolds(lane: Lane): boolean {
    const taskId = laneTaskId(lane);
    const channelId = laneChannelId(lane.taskId);
    const taskThreadId = taskId === null ? null : this.#tasks.threadId(taskId);
    return this.#compaction.heldThreads(lane.agentId).some((externalThreadId) => {
      const publicThreadId = this.#conversation.publicThreadId(lane.agentId, externalThreadId);
      const threadChannelId = this.#conversation.channelForThread(publicThreadId);
      if (threadChannelId !== null) return threadChannelId === channelId;
      if (this.#messaging?.inMessagingLane(lane.agentId, publicThreadId)) return lane.taskId === MESSAGING_LANE;
      if (!this.#conversation.isTaskThread(publicThreadId)) return lane.taskId === null;
      return taskThreadId !== null && publicThreadId === taskThreadId;
    });
  }

  #runAgent(lane: Lane): AgentSummary | undefined {
    const agent = this.#store.get(lane.agentId);
    return agent && this.#hooks.runAgent(agent, laneTaskId(lane));
  }

  #ownRun(lane: Lane): AgentSummary | null {
    const agent = this.#store.get(lane.agentId);
    const run = agent && this.#hooks.runAgent(agent, laneTaskId(lane));
    return run && run !== agent ? run : null;
  }

  #mayFailOver(lane: Lane, run: AgentSummary | null): boolean {
    const agent = this.#store.get(lane.agentId);
    const taskId = laneTaskId(lane);
    return run && agent && taskId !== null
      ? this.#hooks.runFailsOver(agent, taskId, run)
      : this.#hooks.mayFailOver(lane.agentId);
  }

  #heldBy(lane: Lane): string | null {
    const { agentId, taskId } = lane;
    if (this.#hooks.isDeleting(agentId)) return "deleting";
    if (this.#settingsHolds.has(agentId)) return "session-settings";
    if (this.#laneTurnActive(lane)) return "active-turn";
    if (this.#refusedStarts.get(laneKey(lane)) === "waits") return "provider-start";
    if (this.#providerTurnHolds.has(laneKey(lane))) return "provider-turn";
    if (this.#tasks.oneTurnAtATime(agentId) && this.#otherLaneRuns(lane)) return "one-turn";
    const channelId = laneChannelId(taskId);
    if (channelId !== null && this.#runningChannelTurns(agentId, taskId) >= this.channelTurnLimit(agentId))
      return "channel-turn";
    const ownTaskId = laneTaskId(lane);
    if (ownTaskId !== null) {
      if (this.#tasks.threadId(ownTaskId) === null) return "task-closed";
      const extraChannelTurns = Math.max(0, this.#runningChannelTurns(agentId, null) - 1);
      if (
        this.#runningTasks(agentId, ownTaskId) + extraChannelTurns >= this.#tasks.limit(agentId) &&
        !this.#passesTaskLimit(lane)
      )
        return "task-limit";
    }
    const ownRun = this.#ownRun(lane);
    const agent = ownRun ?? this.#store.get(agentId);
    if (agent && !this.#providers.agentClientCurrent(agent) && this.#processInUse(lane, agent))
      return "agent-client-changing";
    if (agent && this.#startRetry.agentWaits(agentId)) {
      const head = this.#mailbox.nextQueued(agentId, taskId)?.delivery;
      if (head && this.#startRetry.waiting(head.id, agent.provider) && this.#onlyRoutineRunsQueued(agentId, taskId))
        return "provider-start";
    }
    if (
      agent &&
      this.#signInMissing(agent, this.#mailbox.nextQueued(agentId, taskId)?.delivery) &&
      this.#waitsForSignIn(this.#mailbox.nextQueued(agentId, taskId)?.delivery) &&
      (ownRun !== null || !this.#leavesMoveUp(agentId, agent.model, undefined))
    )
      return "sign-in";
    if (taskId === null && this.#tasks.oneTurnAtATime(agentId) && !(this.#channels?.mayDrain(agentId) ?? true))
      return "channel";
    if (!this.#profileSave.mayDrain(agentId)) return "profile-save";
    if (!this.#duplication.mayDrain(agentId)) return "duplication";
    if (this.#compactionHolds(lane)) return "compaction";
    if (!this.#routines.mayDrain(agentId)) return "routine";
    if (ownRun) {
      if (this.#usageLimits.atLimit({ ...runAccountOf(ownRun), model: ownRun.model })) return "usage-limit";
    } else if (
      !this.#usageLimits.mayDrain(agentId) &&
      !this.#usageLimits.mayTry(agentId) &&
      !this.#chatAppRunsAtSpendLimit(lane)
    )
      return "usage-limit";
    else if (this.#usageLimits.passesOver(agentId) && this.#hooks.mayFailOver(agentId))
      return this.#usageLimits.failedWithoutLimit(agentId) ? "provider-failover" : "usage-limit";
    if (this.#hooks.pendingRuntimeWaits(agentId)) return "pending-runtime";
    if (taskId === null && this.#nextRunsOnMainThread(agentId) && this.#hooks.waitsForStoppedTurn(agentId))
      return "stopped-turn";
    if (agent && this.#hooks.waitsForConnection(agent))
      return this.#hooks.offlineBackupReady(agentId) ? "provider-failover" : "offline";
    return null;
  }

  #chatAppRunsAtSpendLimit({ agentId, taskId }: Lane): boolean {
    if (taskId !== MESSAGING_LANE || !this.#usageLimits.waitsForSpendReset(agentId)) return false;
    const continuesWork = this.#mailbox.nextQueued(agentId, taskId)?.resumeAfterUsageLimit !== undefined;
    return !(continuesWork ? this.#hooks.mayContinueOnBackup(agentId) : this.#hooks.mayFailOver(agentId));
  }

  #passesTaskLimit(lane: Lane): boolean {
    const pass = this.#taskTurnPasses.get(laneKey(lane));
    if (!pass) return false;
    const head = this.#mailbox.nextQueued(lane.agentId, lane.taskId)?.delivery.id;
    return head !== undefined && pass.has(head);
  }

  releaseTaskQueue(agentId: string, taskId: string, turnDeliveryIds: readonly string[]): void {
    const waiting = this.#mailbox.laneQueuedIds(agentId, taskId, true);
    this.#taskTurnPasses.set(laneKey({ agentId, taskId }), new Set([...waiting, ...turnDeliveryIds]));
  }

  #reportHold(lane: Lane, reason: string, moveFailed = false): void {
    if (reason === "usage-limit")
      this.#routines.noteUsageLimitHold(this.#mailbox.laneQueuedIds(lane.agentId, lane.taskId));
    const offlineAgent = reason === "offline" ? this.#runAgent(lane) : null;
    if (offlineAgent)
      this.#hooks.offlineWait(
        lane.agentId,
        this.#mailbox.laneQueuedIds(lane.agentId, lane.taskId),
        offlineAgent.provider,
        offlineAgent.model,
      );
    const key = laneKey(lane);
    const waits = this.#mailbox.nextQueued(lane.agentId, lane.taskId) !== null;
    const provider = reason === "sign-in" ? this.#laneProvider(lane) : null;
    if (
      provider &&
      (moveFailed ? this.waitsForMissingSignIn(lane.agentId) : waits && !this.#mayFailOver(lane, this.#ownRun(lane)))
    )
      this.#hooks.signInWait(lane.agentId, provider);
    const reported =
      reason === "machine" ? `machine:${this.#memory.mayDrain()}:${this.#memory.turnLimitChosen()}` : reason;
    const previous = this.#reportedHolds.get(key);
    if (!waits || previous === reported) return;
    this.#reportedHolds.set(key, reported);
    const shownHoldMayChange =
      !OWN_LANE_HOLDS.has(reported) || (previous !== undefined && !OWN_LANE_HOLDS.has(previous));
    if (reason === "endpoint-reload" || (lane.taskId === null && shownHoldMayChange))
      this.#mailboxSync.emitQueue(lane.agentId);
    const working =
      reason === "active-turn" && lane.taskId === null ? this.#conversation.workingSnapshot(lane.agentId) : undefined;
    const channelId = laneChannelId(lane.taskId);
    if (channelId !== null) this.#channels?.queueHoldChanged(channelId);
    if (reason === "usage-limit") this.#usageLimits.announceHeld(lane.agentId);
    logger.info("A queued message waits.", {
      agentId: lane.agentId,
      ...(lane.taskId === null
        ? {}
        : lane.taskId === MESSAGING_LANE
          ? { lane: "messaging" }
          : channelId !== null
            ? { channelId }
            : { taskId: lane.taskId }),
      reason,
      ...(provider ? { provider } : {}),
      ...(working ? { threadId: working.threadId, turnId: working.activeTurnId } : {}),
    });
  }

  #laneProvider(lane: Lane): AgentProvider | null {
    const agent = this.#runAgent(lane);
    return agent ? agent.provider : null;
  }

  messagingTurnActive(agentId: string): boolean {
    return this.#ownThreadTurn(agentId, true) !== undefined;
  }

  channelTurnLimit(agentId: string): number {
    return Math.max(1, this.#tasks.limit(agentId) - this.#runningTasks(agentId, null));
  }

  channelTurnFull(agentId: string, channelId: string): boolean {
    const channelLanes = this.#lanesOf(agentId).filter((lane) => laneChannelId(lane.taskId) !== null);
    for (const lane of channelLanes) {
      if (this.#mailbox.laneActive(agentId, lane.taskId)) this.#recoverIdleLane(lane);
      else this.#settleStaleTurn(lane);
    }
    return (
      channelLanes.some((lane) => laneChannelId(lane.taskId) === channelId) ||
      channelLanes.length >= this.channelTurnLimit(agentId)
    );
  }

  busyWithOtherWork(agentId: string, taskId: string | null): boolean {
    const hold = this.#heldBy({ agentId, taskId });
    return hold !== null && OTHER_WORK_HOLDS.has(hold);
  }

  waitsForMissingSignIn(agentId: string): boolean {
    const agent = this.#store.get(agentId);
    if (!agent) return false;
    if (this.#providers.signInRecheckPending(agent.provider)) return false;
    return [null, ...this.#mailbox.queuedTaskIds(agentId)].some((taskId) => {
      const next = this.#mailbox.nextQueued(agentId, taskId);
      return (
        next !== null &&
        this.#signInMissing(agent, next.delivery) &&
        this.#waitsForSignIn(next.delivery) &&
        this.#ownRun({ agentId, taskId }) === null
      );
    });
  }

  hasWorkForSignIn(agentId: string, provider: AgentProvider): boolean {
    const taskIds = new Set([null, ...this.#tasks.openTaskIds(agentId), ...this.#mailbox.queuedTaskIds(agentId)]);
    return [...taskIds].some(
      (taskId) =>
        this.#laneProvider({ agentId, taskId }) === provider &&
        (this.#mailbox.laneActive(agentId, taskId) ||
          this.#mailbox
            .laneQueuedIds(agentId, taskId, true)
            .some((id) => this.#waitsForSignIn(this.#mailbox.getDelivery(id)?.delivery))),
    );
  }

  ownSignInRefused(agent: AgentSummary): boolean {
    return runAccountOf(agent).accountId === null && this.#providers.ownCredentialRefused(agent.provider);
  }

  holdForSignIn(agentId: string, provider: AgentProvider, deliveryIds: readonly string[]): void {
    for (const id of [...this.#refusedSignIns.keys()])
      if (this.#mailbox.getDelivery(id)?.delivery.status !== "queued") this.#refusedSignIns.delete(id);
    for (const id of deliveryIds) this.#refusedSignIns.set(id, { agentId, provider });
  }

  trySignInAgain(agentId: string): void {
    for (const [id, held] of this.#refusedSignIns) if (held.agentId === agentId) this.#refusedSignIns.delete(id);
  }

  releaseEndedSignInRefusals(): void {
    const released = new Set<string>();
    for (const [id, { agentId, provider }] of this.#refusedSignIns) {
      if (this.#providers.ownCredentialRefused(provider) || this.#providers.signInRequired(provider)) continue;
      this.#refusedSignIns.delete(id);
      released.add(agentId);
    }
    this.scheduleDrains([...released]);
  }

  #signInMissing(agent: AgentSummary, delivery: DeliveryContext["delivery"] | undefined): boolean {
    const provider = agent.provider;
    if (this.#providers.signInRequired(provider)) return true;
    return (
      delivery !== undefined &&
      this.#refusedSignIns.get(delivery.id)?.provider === provider &&
      this.ownSignInRefused(agent)
    );
  }

  ownChatHold(agentId: string): string | null {
    return this.#heldBy({ agentId, taskId: null });
  }

  ownChatQueueHold(agentId: string): string | null {
    return this.#mailbox.nextQueued(agentId, null) ? this.laneHold(agentId, null) : null;
  }

  taskHold(agentId: string, taskId: string): string | null {
    if (!this.#mailbox.nextQueued(agentId, taskId)) return null;
    return this.laneHold(agentId, taskId);
  }

  laneHold(agentId: string, taskId: string | null): string | null {
    const lane = { agentId, taskId };
    const heldByMachine = !this.#memory.mayDrain() || this.#slotWaiters.has(laneKey(lane));
    return this.#heldBy(lane) ?? this.#providerHold(lane) ?? (heldByMachine ? "machine" : null);
  }

  startWait(deliveryId: string): WorkflowStepStartWait | null {
    const delivery = this.#mailbox.getDelivery(deliveryId)?.delivery;
    if (delivery?.status !== "queued") return null;
    const taskId = this.#mailbox.taskIdForDelivery(deliveryId);
    const agent = this.#runAgent({ agentId: delivery.recipientAgentId, taskId });
    if (!agent) return null;
    const hold = this.laneHold(agent.id, taskId);
    const provider = agentProviderName(agent.provider);
    if (hold === "provider-start") {
      const head = this.#mailbox.nextQueued(agent.id, taskId)?.delivery.id;
      return { provider, retryAt: head ? this.#startRetry.retryAt(head) : null };
    }
    return hold === "providers-not-ready" && this.#providers.isBlocked() ? { provider, retryAt: null } : null;
  }

  #mayStartProvider(lane: Lane): boolean {
    return this.#providers.isReady() || this.#refusedStarts.has(laneKey(lane));
  }

  #providerHold(lane: Lane): "providers-not-ready" | "provider-cli-replaced" | "endpoint-reload" | null {
    const { agentId } = lane;
    if (!this.#mayStartProvider(lane)) return "providers-not-ready";
    if (this.#deliveryProviders(lane).some((provider) => this.#providers.isReplacingCli(provider)))
      return "provider-cli-replaced";
    if (this.retiredAgentProcessInUse(agentId, laneTaskId(lane))) return "provider-cli-replaced";
    if (this.awaitsEndpointReload(agentId, laneTaskId(lane))) return "endpoint-reload";
    return null;
  }

  #otherWorkUsesRetiredAgentProcess(
    agent: AgentSummary,
    batch: readonly { readonly delivery: { readonly id: string } }[],
  ): boolean {
    if (!this.#providers.agentProcessHoldsRetiredMcpServers(agent)) return false;
    const agentId = agent.id;
    const own = new Set(batch.map((item) => item.delivery.id));
    return (
      this.#runsTurnOrCompaction(agentId) ||
      this.#mailbox.startingDeliveriesForAgent(agentId).some((item) => !own.has(item.delivery.id))
    );
  }

  #runsTurnOrCompaction(agentId: string): boolean {
    return this.#conversation.anyWorkingSnapshot(agentId) !== undefined || !this.#compaction.mayDrain(agentId);
  }

  retiredAgentProcessInUse(agentId: string, taskId: string | null = null): boolean {
    const agent = this.#runAgent({ agentId, taskId });
    return (
      agent !== undefined &&
      this.#providers.agentProcessHoldsRetiredMcpServers(agent) &&
      (this.#runsTurnOrCompaction(agentId) || [...this.#drainingLanes].some((key) => laneOf(key).agentId === agentId))
    );
  }

  awaitsEndpointReload(agentId: string, taskId: string | null = null): boolean {
    const agent = this.#runAgent({ agentId, taskId });
    if (!agent) return false;
    const provider = agent.provider;
    if (!this.#providers.reloadPending(provider)) return false;
    const client = this.#providers.runningAgentClient(agent);
    return (
      client !== null &&
      this.#hooks.servesModel(agent.model, provider, null) &&
      !this.#hooks.servesModel(agent.model, provider, this.#providers.configRevision(client))
    );
  }

  scheduleDrain(agentId: string, followUsageLimit = true): void {
    this.#drainCalls.set(agentId, (this.#drainCalls.get(agentId) ?? 0) + 1);
    for (const key of [...this.#providerTurnHolds])
      if (laneOf(key).agentId === agentId) this.#providerTurnHolds.delete(key);
    if (!this.#scheduleLane(mainLane(agentId), followUsageLimit)) this.#scheduleSideLanes(agentId);
    this.retrySlotWaiters();
  }

  scheduleChannelDrain(agentId: string, channelId: string): void {
    this.#scheduleLane({ agentId, taskId: channelLane(channelId) }, false);
  }

  scheduleDrains(agentIds: Iterable<string>): void {
    this.#slots.round(() => {
      for (const agentId of agentIds) this.scheduleDrain(agentId);
    });
  }

  #leavesMoveUp(agentId: string, model: string | null, run: RunAccount | undefined): boolean {
    if (model === null || !this.#usageLimits.movedUpTo(agentId, model, run)) return false;
    const left = this.#usageLimits.failureKey(agentId) !== this.#usageLimits.failureKey(agentId, model, run);
    return left || this.#hooks.mayFailOver(agentId);
  }

  #followBackup(
    lane: Lane,
    ownRun: AgentSummary | null,
    requestedModel: string | null,
    requestedRun: RunAccount | undefined,
  ): void {
    const { agentId } = lane;
    if (ownRun) {
      this.scheduleDrain(agentId);
      return;
    }
    if (this.#hooks.followUsageLimit(agentId)) return;
    const failed = this.#usageLimits.failureKey(agentId, requestedModel, requestedRun);
    if (failed === null) return;
    if (this.#usageLimits.failureKey(agentId) !== failed) this.scheduleDrain(agentId);
    else this.#providerTurnHolds.add(laneKey(lane));
  }

  #retryBusySession(agentId: string): Effect.Effect<void> {
    const entry = this.#busyRetryEntry(agentId);
    if (entry.waiting) return Effect.void;
    entry.waiting = true;
    entry.refusals += 1;
    const delay = this.#hooks.stoppedTurnBlocks(agentId)
      ? STOPPED_TURN_RECHECK_MS
      : Math.min(PROVIDER_SESSION_BUSY_RETRY_MS * 2 ** (entry.refusals - 1), PROVIDER_SESSION_BUSY_RETRY_MAX_MS);
    const retry = Effect.sync(() => {
      if (this.#busyRetries.get(agentId) !== entry) return;
      entry.waiting = false;
      for (const key of this.#refusedStarts.keys())
        if (laneOf(key).agentId === agentId) this.#refusedStarts.set(key, "due");
      this.scheduleDrain(agentId);
    });
    return Effect.asVoid(Effect.forkDetach(retry.pipe(Effect.delay(delay))));
  }

  #clearRefusals(agentId: string): void {
    this.#busyPeriods.ended(agentId);
    const entry = this.#busyRetries.get(agentId);
    if (!entry?.waiting) {
      this.#busyRetries.delete(agentId);
      return;
    }
    entry.refusals = 0;
    entry.startFailureReported = false;
    entry.resumeTimeouts.clear();
  }

  #holdUntilRetry(lane: Lane): Effect.Effect<void> {
    return Effect.suspend(() => {
      this.#providerTurnHolds.add(laneKey(lane));
      return this.#retryBusySession(lane.agentId);
    });
  }

  #holdFailedDrain(lane: Lane, cause: Cause.Cause<DeliveryStartFailed>): Effect.Effect<void> {
    if (Cause.hasInterruptsOnly(cause) || this.#hooks.isStopping() || this.#hooks.isDeleting(lane.agentId))
      return Effect.void;
    return this.#holdUntilRetry(lane).pipe(
      Effect.andThen(
        reportOriginalFailure(cause, (failure) => {
          logger.warn("A message did not start. The message stays in the queue.", {
            agentId: lane.agentId,
            reason: this.#hooks.redactMcp(failure instanceof Error ? failure.message : String(failure)),
          });
          this.#reportHeldStart(lane.agentId, failure);
        }),
      ),
      Effect.catchCause(() =>
        Effect.sync(() => logger.warn("The failed start of a message was not reported.", { agentId: lane.agentId })),
      ),
    );
  }

  #reportHeldStart(agentId: string, failure: unknown): void {
    const shown = isDatabaseBusy(failure) ? this.#busyPeriods.errorToReport(agentId, failure) : failure;
    const entry = this.#busyRetryEntry(agentId);
    if (shown === null || entry.startFailureReported) return;
    this.#hooks.emitError("delivery_start_failed", shown, agentId);
    entry.startFailureReported = true;
  }

  readonly #returnToQueue = Effect.fn("DrainScheduler.returnToQueue")(function* (
    this: DrainScheduler,
    agentId: string,
    deliveryIds: readonly string[],
    reportsFailure: boolean,
  ): Effect.fn.Return<boolean> {
    const starting = deliveryIds.filter((id) => this.#mailbox.getDelivery(id)?.delivery.status === "starting");
    const returned = yield* Effect.result(
      Effect.forEach(starting, (id) => this.#mailbox.restoreQueued(id), { discard: true }),
    );
    if (Result.isFailure(returned)) {
      if (reportsFailure) this.#reportHeldStart(agentId, returned.failure.cause);
      return false;
    }
    this.#busyPeriods.ended(agentId);
    yield* Effect.try(() => this.#mailboxSync.emitQueue(agentId)).pipe(
      Effect.catch((failure) =>
        Effect.sync(() =>
          logger.warn("The queue was not shown after a message returned to it.", {
            agentId,
            error: toLogValue(failure.cause),
          }),
        ),
      ),
    );
    return true;
  });

  readonly #returnToQueueLater = Effect.fn("DrainScheduler.returnToQueueLater")(function* (
    this: DrainScheduler,
    agentId: string,
    deliveryIds: readonly string[],
    reportsFailure: boolean,
  ) {
    while (true) {
      yield* Effect.sleep(PROVIDER_SESSION_BUSY_RETRY_MS);
      if (this.#hooks.isStopping()) return;
      if (this.#hooks.isDeleting(agentId)) continue;
      if (yield* this.#returnToQueue(agentId, deliveryIds, reportsFailure)) break;
    }
    this.scheduleDrain(agentId);
  });

  #recheckStoppedTurn(agentId: string): void {
    if (this.#stoppedTurnRechecks.has(agentId) || !this.#mailbox.nextQueued(agentId, null)) return;
    const token = {};
    this.#stoppedTurnRechecks.set(agentId, token);
    const recheck = Effect.sync(() => {
      if (this.#stoppedTurnRechecks.get(agentId) !== token) return;
      this.#stoppedTurnRechecks.delete(agentId);
      this.scheduleDrain(agentId);
    });
    Effect.runFork(recheck.pipe(Effect.delay(STOPPED_TURN_RECHECK_MS)));
  }

  #mayRetryResume(agentId: string, lane: string, limit: number): boolean {
    const entry = this.#busyRetryEntry(agentId);
    const tries = entry.resumeTimeouts.get(lane) ?? 0;
    if (tries >= limit) {
      entry.resumeTimeouts.delete(lane);
      if (entry.resumeTimeouts.size === 0 && !entry.waiting) this.#busyRetries.delete(agentId);
      return false;
    }
    entry.resumeTimeouts.set(lane, tries + 1);
    return true;
  }

  #busyRetryEntry(agentId: string): SessionRetry {
    const entry = this.#busyRetries.get(agentId) ?? {
      refusals: 0,
      waiting: false,
      startFailureReported: false,
      resumeTimeouts: new Map(),
    };
    this.#busyRetries.set(agentId, entry);
    return entry;
  }

  retrySlotWaiters(): void {
    if (this.#wakingSlotWaiters || this.#slotWaiters.size === 0) return;
    this.#wakingSlotWaiters = true;
    try {
      const waiters = [...this.#slotWaiters];
      this.#slotWaiters.clear();
      this.#slots.round(() => {
        for (const key of waiters) this.#scheduleLane(laneOf(key));
      });
    } finally {
      this.#wakingSlotWaiters = false;
    }
  }

  #scheduleSideLanes(agentId: string): void {
    for (const taskId of [...this.#mailbox.queuedTaskIds(agentId), ...this.#mailbox.sideLanes(agentId, true)])
      if (this.#mailbox.nextQueued(agentId, taskId)) this.#scheduleLane({ agentId, taskId }, false);
      else this.#recoverIdleLane({ agentId, taskId });
  }

  #scheduleLane(lane: Lane, followUsageLimit = true): boolean {
    const key = laneKey(lane);
    if (this.#hooks.isStopping() || this.#scheduledDrains.has(key)) return false;
    const hold =
      (!this.#mayStartProvider(lane) && "providers-not-ready") ||
      (this.#drainingLanes.has(key) && "drain-running") ||
      this.#heldBy(lane) ||
      (this.#heldByMachine(lane) && "machine");
    const onlyWaitsForSignIn =
      hold === "providers-not-ready" && this.#providers.isBlocked() && this.#heldBy(lane) === "sign-in";
    if (
      followUsageLimit &&
      hold === "sign-in" &&
      this.#hooks.followUsageLimit(lane.agentId, !this.waitsForMissingSignIn(lane.agentId))
    )
      return true;
    if (followUsageLimit && hold === "provider-start" && this.#hooks.followPendingRuntime(lane.agentId)) return true;
    const moveFailed = lane.taskId === null && !followUsageLimit;
    if (hold) this.#reportHold(lane, onlyWaitsForSignIn ? "sign-in" : hold, moveFailed);
    if (hold === "stopped-turn") this.#recheckStoppedTurn(lane.agentId);
    if (hold === "active-turn") this.#settleStaleTurn(lane);
    if (hold === "pending-runtime") this.#hooks.settleStaleTaskTurns(lane.agentId);
    if (hold === "machine") this.#recoverIdleLane(lane);
    if (hold === "channel-turn" || hold === "one-turn") this.#recoverOtherChannelLanes(lane);
    if (hold === "pending-runtime") queueMicrotask(() => this.#recoverIdleLane(lane));
    if (
      followUsageLimit &&
      (!hold || hold === "usage-limit" || hold === "provider-failover") &&
      this.#hooks.followUsageLimit(lane.agentId)
    )
      return true;
    if (hold) return false;
    this.#scheduledDrains.add(key);
    const completion = Deferred.makeUnsafe<void, DeliveryStartFailed>();
    this.#drainTasks.set(key, completion);
    queueMicrotask(() => {
      Effect.runFork(
        Effect.gen({ self: this }, function* () {
          this.#scheduledDrains.delete(key);
          const exit = yield* Effect.exit(this.#hooks.isStopping() ? Effect.void : this.#drainLane(lane));
          if (Exit.isFailure(exit)) yield* this.#holdFailedDrain(lane, exit.cause);
          yield* Deferred.done(completion, exit);
          if (this.#drainTasks.get(key) === completion) this.#drainTasks.delete(key);
        }),
      );
    });
    return false;
  }

  holdSessionSettings(agentId: string): () => void {
    this.#settingsHolds.set(agentId, (this.#settingsHolds.get(agentId) ?? 0) + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      const remaining = (this.#settingsHolds.get(agentId) ?? 1) - 1;
      if (remaining > 0) this.#settingsHolds.set(agentId, remaining);
      else this.#settingsHolds.delete(agentId);
      this.scheduleDrain(agentId);
    };
  }

  holdsSessionSettings(agentId: string): boolean {
    return this.#settingsHolds.has(agentId);
  }

  pendingTasks(): Effect.Effect<void, DeliveryStartFailed>[] {
    return [...this.#drainTasks.values()].map(Deferred.await);
  }

  endStarts(deliveryIds: readonly string[]): Effect.Effect<void, DeliveryStartFailed> | undefined {
    const lanes = new Set<string>();
    for (const id of deliveryIds) {
      const attempt = this.#startAttempts.get(id);
      if (attempt) Deferred.doneUnsafe(attempt.mcpServerWaitEnded, Effect.void);
      const agentId = this.#mailbox.getDelivery(id)?.delivery.recipientAgentId;
      if (agentId) lanes.add(laneKey({ agentId, taskId: this.#mailbox.laneIdForDelivery(id) }));
    }
    const completions = [...lanes].flatMap((key) => {
      const completion = this.#drainTasks.get(key);
      return completion ? [Deferred.await(completion)] : [];
    });
    return completions.length > 0 ? Effect.all(completions, { discard: true }) : undefined;
  }

  taskFor(agentId: string): Effect.Effect<void, DeliveryStartFailed> | undefined {
    const completions = [...this.#drainTasks].flatMap(([key, completion]) =>
      laneOf(key).agentId === agentId ? [Deferred.await(completion)] : [],
    );
    return completions.length > 0 ? Effect.all(completions, { discard: true }) : undefined;
  }

  mainLaneTaskFor(agentId: string): Effect.Effect<void, DeliveryStartFailed> | undefined {
    const completion = this.#drainTasks.get(laneKey(mainLane(agentId)));
    return completion ? Deferred.await(completion) : undefined;
  }

  forgetAgent(agentId: string): void {
    const ofAgent = (key: string) => laneOf(key).agentId === agentId;
    for (const keys of [this.#drainingLanes, this.#scheduledDrains, this.#slotWaiters, this.#providerTurnHolds])
      for (const key of [...keys]) if (ofAgent(key)) keys.delete(key);
    for (const key of [...this.#reportedHolds.keys()]) if (ofAgent(key)) this.#reportedHolds.delete(key);
    for (const key of [...this.#refusedStarts.keys()]) if (ofAgent(key)) this.#refusedStarts.delete(key);
    for (const key of [...this.#taskTurnPasses.keys()]) if (ofAgent(key)) this.#taskTurnPasses.delete(key);
    for (const key of [...this.#turnModels.keys()]) if (ofAgent(key)) this.#turnModels.delete(key);
    this.#requeuedAtLimit.delete(agentId);
    this.#drainCalls.delete(agentId);
    this.#startRetry.forgetAgent(agentId);
    this.#replyRetry.forgetAgent(agentId);
    this.#busyRetries.delete(agentId);
    this.#busyPeriods.ended(agentId);
    this.#stoppedTurnRechecks.delete(agentId);
    this.retrySlotWaiters();
  }

  dispose(): void {
    for (const attempt of this.#startAttempts.values()) Deferred.doneUnsafe(attempt.mcpServerWaitEnded, Effect.void);
    this.#startRetry.dispose();
    this.#replyRetry.dispose();
    this.#busyRetries.clear();
    this.#taskTurnPasses.clear();
    this.#stoppedTurnRechecks.clear();
    this.#drainingLanes.clear();
    this.#scheduledDrains.clear();
    this.#slotWaiters.clear();
    this.#refusedStarts.clear();
    this.#reportedHolds.clear();
    this.#requeuedAtLimit.clear();
  }

  #heldByMachine(lane: Lane): boolean {
    if (!this.#memory.mayDrain()) {
      if (this.#mailbox.nextQueued(lane.agentId, lane.taskId))
        this.#memory.held(lane.agentId, this.#agentChatMessageWaits(lane));
      return true;
    }
    const key = laneKey(lane);
    if (this.#slots.mayStart(key)) return false;
    this.#slotWaiters.add(key);
    return true;
  }

  #agentChatMessageWaits(lane: Lane): boolean {
    const inAgentChat = (deliveryId: string) => this.#messaging?.outsideAgentChat(deliveryId) !== true;
    return this.#mailbox.nextQueued(lane.agentId, lane.taskId, inAgentChat) !== null;
  }

  #mayStartNow(lane: Lane): boolean {
    return (
      !this.#hooks.isStopping() &&
      !this.#drainingLanes.has(laneKey(lane)) &&
      this.#providerHold(lane) === null &&
      this.#heldBy(lane) === null
    );
  }

  #nextOpenQueued({ agentId, taskId }: Lane): DeliveryContext | null {
    let context = this.#mailbox.nextQueued(agentId, taskId);
    while (
      context &&
      (this.#hooks.dropClosedTeammateQuestion(context.delivery.id) || this.#routines.skipStaleRun(context.delivery.id))
    )
      context = this.#mailbox.nextQueued(agentId, taskId);
    return context;
  }

  readonly #drainLane = Effect.fn("DrainScheduler.drainLane")(function* (this: DrainScheduler, lane: Lane) {
    if (this.#hooks.isStopping()) return;
    const { agentId, taskId } = lane;
    const key = laneKey(lane);
    const hold =
      (this.#drainingLanes.has(key) && "drain-running") ||
      this.#heldBy(lane) ||
      this.#providerHold(lane) ||
      (this.#heldByMachine(lane) && "machine");
    if (hold) {
      this.#reportHold(lane, hold);
      if (hold === "stopped-turn") this.#recheckStoppedTurn(agentId);
      if (hold === "active-turn") this.#settleStaleTurn(lane);
      if (hold === "pending-runtime") this.#hooks.settleStaleTaskTurns(agentId);
      if (hold === "machine" || hold === "pending-runtime") this.#recoverIdleLane(lane);
      if (hold === "channel-turn" || hold === "one-turn") this.#recoverOtherChannelLanes(lane);
      return;
    }
    this.#reportedHolds.delete(key);
    this.#refusedStarts.delete(key);
    this.#drainingLanes.add(key);
    yield* Effect.gen({ self: this }, function* () {
      if (this.#laneTurnActive(lane)) return;
      const context = yield* drainStep(() => this.#nextOpenQueued(lane));
      if (!context) {
        this.#recoverIdleLane(lane);
        const channelId = laneChannelId(taskId);
        if (taskId === null) yield* this.#hooks.startRequestedNewChat(agentId);
        else if (channelId !== null) yield* this.#hooks.startRequestedChannelContext(agentId, channelId);
        return;
      }
      const stoppedRun =
        context.planContinuation?.queued &&
        context.delivery.sender.kind === "routine" &&
        !this.#hooks.routineRunOpen(context.delivery.id);
      const planNote =
        context.planContinuation?.queued && !stoppedRun
          ? this.#planContinuation.claim(
              agentId,
              taskId,
              context.delivery.id,
              this.#mailbox.laneQueuedIds(agentId, taskId).length > 0,
            )
          : null;
      if (context.planContinuation?.queued && planNote === null) {
        yield* this.endPlanContinuation(agentId, taskId);
        if (this.#mailbox.nextQueued(agentId, taskId)?.delivery.id === context.delivery.id)
          yield* this.#holdUntilRetry(lane);
        return;
      }
      if (laneTaskId(lane) === null) {
        const agent = this.#store.get(agentId);
        const assignment = this.#channels?.store.assignmentForDelivery(context.delivery.id);
        const publicThreadId = this.#publicThreadId(context, agent?.threadId);
        if (assignment && publicThreadId)
          this.#conversation.registerChannelThread(agentId, publicThreadId, assignment.channelId);
        if (assignment) yield* this.#hooks.startRequestedChannelContext(agentId, assignment.channelId);
        const ownSession = this.#runsInOwnSession(context);
        const continuesTeammateRequest = planNote !== null && context.delivery.sender.kind === "agent";
        if (agent && publicThreadId === agent.threadId && !continuesTeammateRequest) {
          const queued = this.#mailbox.laneQueuedIds(agentId, null);
          const waiting = [...new Set([context.delivery.id, ...queued])];
          if (
            (ownSession &&
              queued.every((id) => {
                const queuedContext = this.#mailbox.getDelivery(id);
                return queuedContext !== null && this.#runsInOwnSession(queuedContext);
              })) ||
            this.#hooks.newChatBeforeQueued(agentId, waiting)
          )
            yield* this.#hooks.startRequestedNewChat(agentId, ownSession ? queued : waiting);
          this.#hooks.dropRequestedNewChat(agentId);
        }
        const session =
          agent && publicThreadId && !ownSession
            ? this.#store.database.activeProviderSession(publicThreadId, agent.provider)
            : null;
        if (session) this.#compaction.expectInput(session.externalSessionId, context.delivery.text.length);
        const typedCompact = agent !== undefined && this.compactsTypedCommand(agent, context.delivery.id);
        if (session && !typedCompact && (yield* this.#compaction.reserveAtLimit(agentId, session.externalSessionId))) {
          yield* this.#compaction.request(agentId, session.externalSessionId);
          return;
        }
      }
      this.#usageLimits.tryStarted(agentId);
      yield* this.startDelivery(
        context,
        planNote ?? undefined,
        planNote !== null && this.#planContinuation.mayEndEmpty(agentId, taskId),
      );
    }).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          this.#drainingLanes.delete(key);
          if (
            this.#requeuedAtLimit.delete(agentId) ||
            this.#mailbox.nextQueued(agentId) ||
            (laneTaskId(lane) !== null && this.waitsForMissingSignIn(agentId))
          )
            this.#scheduleLane(mainLane(agentId));
          this.#scheduleSideLanes(agentId);
          this.retrySlotWaiters();
        }),
      ),
    );
  }, Effect.uninterruptible);

  readonly endPlanContinuation = Effect.fn("DrainScheduler.endPlanContinuation")(
    function* (this: DrainScheduler, agentId: string, taskId: string | null) {
      this.#planContinuation.cancel(agentId, taskId);
      const settled = yield* this.#mailbox.settlePlanContinuations(agentId, taskId);
      if (settled.length === 0) return;
      for (const deliveryId of settled) {
        const deliveryTaskId = this.#mailbox.taskIdForDelivery(deliveryId);
        const taskThreadId = deliveryTaskId === null ? null : this.#tasks.threadId(deliveryTaskId);
        const snapshot =
          deliveryTaskId === null
            ? this.#conversation.loadedSnapshot(agentId)
            : taskThreadId
              ? this.#conversation.executionSnapshot(taskThreadId)
              : undefined;
        if (!snapshot) continue;
        this.#mailboxSync.syncDeliveryMessage(snapshot, deliveryId);
        this.#conversation.emitConversation(snapshot);
      }
      this.#mailboxSync.emitQueue(agentId);
      yield* this.#hooks.continuationsSettled(agentId, settled);
    },
    (settle, agentId) =>
      settle.pipe(
        Effect.catch((failure) =>
          Effect.sync(() => this.#hooks.emitError("delivery_reconciliation_pending", failure, agentId)),
        ),
      ),
  );

  #startsNewSessionToCompact(agent: AgentSummary): boolean {
    return (this.#providers.lastCompactionMode(agent) ?? fixedContextCompaction(agent.provider)) === "handoff";
  }

  #commandStartsAlone(lane: Lane): ((text: string) => boolean) | undefined {
    const agent = this.#runAgent(lane);
    if (agent?.provider === "claude") return isSlashCommand;
    return agent && lane.taskId === null && this.#startsNewSessionToCompact(agent) ? isBareCompactCommand : undefined;
  }

  compactsTypedCommand(agent: AgentSummary, deliveryId: string): boolean {
    return this.#startsNewSessionToCompact(agent) && this.#mailbox.isMainChatCompactCommand(deliveryId);
  }

  readonly #compactForCommand = Effect.fn("DrainScheduler.compactForCommand")(function* (
    this: DrainScheduler,
    agent: AgentSummary,
    deliveryId: string,
  ) {
    const snapshot = this.#conversation.ensureSnapshot(agent.id, agent.threadId);
    if (snapshot.activeTurnId) {
      yield* this.#mailbox.restoreQueued(deliveryId).pipe(toDeliveryStartFailed);
      this.#mailboxSync.emitQueue(agent.id);
      return;
    }
    yield* this.#mailbox.markTerminal(deliveryId, "completed").pipe(toDeliveryStartFailed);
    this.#mailboxSync.syncDeliveryMessage(snapshot, deliveryId);
    this.#mailboxSync.emitQueue(agent.id);
    this.#conversation.emitConversation(snapshot);
    const session = agent.threadId ? this.#store.database.activeProviderSession(agent.threadId, agent.provider) : null;
    if (session && this.#compaction.reserve(agent.id, session.externalSessionId, true))
      yield* this.#compaction.request(agent.id, session.externalSessionId);
    else
      this.#hooks.emitError(
        "context_compaction_failed",
        new Error(sourceText("error.agent.compactContextUnavailable")),
        agent.id,
      );
  });

  readonly startDelivery = Effect.fn("DrainScheduler.startDelivery")(function* (
    this: DrainScheduler,
    context: DeliveryContext,
    planNote?: string,
    continuationMayEndEmpty = false,
  ) {
    const { delivery } = context;
    const reminder = this.#mailbox.isReminderDelivery(delivery.id);
    const ref = this.#mailbox.reminderReference(delivery.id);
    const channelDelivery = this.#channels ? this.#channels.store.assignmentForDelivery(delivery.id) !== null : false;
    const messagingDelivery = this.#messaging?.ownsDelivery(delivery.id) ?? false;
    const taskId = this.#mailbox.taskIdForDelivery(delivery.id);
    const laneId = this.#mailbox.laneIdForDelivery(delivery.id);
    const drainCallsAtStart = this.#drainCalls.get(delivery.recipientAgentId) ?? 0;
    const ownSession = this.#runsInOwnSession(context);
    const replies =
      planNote !== undefined || channelDelivery || ownSession || delivery.sender.kind !== "agent"
        ? []
        : [...this.#mailbox.repliesToStartWith(delivery.id), ...this.#mailbox.ownTaskReportsToStartWith(delivery.id)];
    const laterMessages =
      planNote !== undefined
        ? this.#mailbox.planContinuationsToStartWith(delivery.id)
        : channelDelivery || ownSession || messagingDelivery
          ? []
          : this.#mailbox.userMessagesToStartWith(
              delivery.id,
              this.#commandStartsAlone({ agentId: delivery.recipientAgentId, taskId: laneId }),
            );
    const retried =
      planNote !== undefined || reminder || channelDelivery || ownSession || messagingDelivery
        ? []
        : this.#mailbox.retriedMessagesToStartWith(delivery.id).filter((item) => !this.#runsInOwnSession(item));
    const retriedIds = new Set(retried.map((item) => item.delivery.id));
    const startsAlone = (id: string) => this.#mailbox.startsAlone(id) || this.#routines.answersWorkflowStep(id);
    const waiting = startsAlone(delivery.id)
      ? []
      : [...replies, ...laterMessages].filter(
          (item) => !retriedIds.has(item.delivery.id) && !startsAlone(item.delivery.id),
        );
    const companions = [...retried, ...waiting].sort(
      (left, right) => (left.delivery.position ?? 0) - (right.delivery.position ?? 0),
    );
    let batch = [context, ...companions];
    let confirmedTurnId: string | null = null;
    let transientRoutineId: string | null = null;
    const lane = { agentId: delivery.recipientAgentId, taskId: laneId };
    const claimed = this.#deliveryProviders(lane);
    for (const provider of claimed)
      this.#startingAgents.set(provider, [...this.startingAgentIds(provider), delivery.recipientAgentId]);
    let releaseRuntimeRefresh: () => void = () => {};
    const releaseReservation = this.#memory.reserveTurn(
      () => confirmedTurnId !== null && this.#hooks.turnEndState(confirmedTurnId) !== null,
    );
    let turnMayRun = false;
    let startSaved = false;
    let providerStartFailed = false;
    let keepsStartRetry = false;
    let startClient: Pick<AgentClient, "running" | "failedStartWasUnsent"> | null = null;
    let requestedThreadId: string | null = null;
    let requestedModel: string | null = null;
    let requestedRun: RunAccount | undefined;
    let ownRun: AgentSummary | null = null;
    const pickedAt = Date.now();
    const attempt: StartAttempt = {
      startedAt: pickedAt,
      mcpServerWaitEnded: Deferred.makeUnsafe<void>(),
      ended: false,
    };
    let shownThread: ShownTaskMessages | null = null;
    let unreadReplies: DeliveryContext[] = [];
    yield* Effect.gen({ self: this }, function* () {
      for (const item of batch) {
        yield* this.#mailbox
          .markStarting(item.delivery.id, {
            takenAt: new Date(pickedAt).toISOString(),
            ...(retriedIds.has(item.delivery.id)
              ? { joinsRetriedTurnAt: this.#mailbox.getDelivery(delivery.id)?.shownAt ?? delivery.createdAt }
              : {}),
          })
          .pipe(toDeliveryStartFailed);
        startSaved = true;
        yield* this.withdrawLimitWaitNotes(item.delivery.id, delivery.recipientAgentId);
        this.#startAttempts.set(item.delivery.id, attempt);
        if (channelDelivery) this.#channels?.queueDeliveryStarted(item.delivery.id);
      }
      this.#mailboxSync.emitQueue(delivery.recipientAgentId);
      shownThread = this.#showStartingTaskMessages(delivery.recipientAgentId, taskId, batch, channelDelivery);
      yield* this.#mailbox.verifyDeliveryAttachments(delivery.id).pipe(toDeliveryStartFailed);
      const failedCompanions = new Set<string>();
      for (const { delivery: companion } of companions) {
        const verified = yield* Effect.result(
          this.#mailbox.verifyDeliveryAttachments(companion.id).pipe(toDeliveryStartFailed),
        );
        if (Result.isFailure(verified)) {
          const error = verified.failure.cause;
          const reason = this.#hooks.redactMcp(error instanceof Error ? error.message : String(error));
          yield* this.#mailbox.markTerminal(companion.id, "failed", reason).pipe(toDeliveryStartFailed);
          if (retriedIds.has(companion.id)) yield* this.#answerFailedRequest(companion.id, delivery.recipientAgentId);
          failedCompanions.add(companion.id);
        }
      }
      if (failedCompanions.size > 0) {
        batch = batch.filter((item) => !failedCompanions.has(item.delivery.id));
        this.#mailboxSync.emitQueue(delivery.recipientAgentId);
      }
      const savedAgent = yield* this.#store.getOrCreate(delivery.recipientAgentId).pipe(toDeliveryStartFailed);
      const agent = this.#hooks.runAgent(savedAgent, laneTaskId(lane));
      if (agent !== savedAgent) ownRun = agent;
      yield* checkAgentFolders(agent);
      requestedModel = agent.model;
      requestedRun = runAccountOf(agent);
      const requireServedModel = (configRevision: number | null) => () => {
        if (!this.#hooks.servesModel(agent.model, agent.provider, configRevision))
          throw new Error(REMOVED_ENDPOINT_MESSAGE);
      };
      yield* drainStep(requireServedModel(null));
      yield* this.#threads.applyPendingRuntimeRefresh(agent, new Set(batch.map((item) => item.delivery.id)));
      releaseRuntimeRefresh = this.#threads.holdRuntimeRefresh(agent.id, laneId !== null && laneId !== MESSAGING_LANE);
      if (this.#otherWorkUsesRetiredAgentProcess(agent, batch)) {
        for (const item of batch) yield* this.#mailbox.restoreQueued(item.delivery.id).pipe(toDeliveryStartFailed);
        this.#mailboxSync.emitQueue(agent.id);
        return;
      }
      const runningClient = this.#providers.runningAgentClient(agent);
      const providerStartedAt = Date.now();
      const otherWorkRuns = () => this.#processInUse(lane, agent) || !this.#compaction.mayDrain(agent.id);
      const client = yield* this.#providers.ensureAgentClient(agent, otherWorkRuns).pipe(
        Effect.tapError(() =>
          Effect.sync(() => {
            providerStartFailed = true;
          }),
        ),
        toDeliveryStartFailed,
      );
      if (this.compactsTypedCommand(agent, delivery.id)) return yield* this.#compactForCommand(agent, delivery.id);
      const deliveryStart: DeliveryStart = {
        pickedAt,
        providerStartMs: client === runningClient ? null : Date.now() - providerStartedAt,
        session: null,
      };
      startClient = client;
      this.#hooks.deliveriesStarting(
        batch.map((item) => item.delivery.id),
        deliveryStart,
      );
      const messaging = this.#messaging;
      const channels = this.#channels;
      const taskThreadId = taskId === null ? null : this.#tasks.threadId(taskId);
      if (taskId !== null)
        this.#hooks.runStarted(
          savedAgent,
          taskId,
          agent,
          batch.map((item) => item.delivery.id),
        );
      const execution: { threadId: string; text?: string; preface?: string } | null | undefined =
        taskId !== null
          ? taskThreadId
            ? { threadId: taskThreadId }
            : null
          : messagingDelivery
            ? messaging
              ? yield* messaging.prepare(context).pipe(toDeliveryStartFailed)
              : undefined
            : channels
              ? yield* channels.prepare(context).pipe(toDeliveryStartFailed)
              : null;
      if ((channelDelivery || messagingDelivery || taskId !== null) && !execution) {
        for (const item of batch) {
          const current = this.#mailbox.getDelivery(item.delivery.id)?.delivery;
          if (current?.status === "starting")
            yield* this.#mailbox
              .markTerminal(
                item.delivery.id,
                "interrupted",
                taskId !== null
                  ? sourceText("error.backend.threadArchived")
                  : channelDelivery
                    ? "The channel was deleted before starting."
                    : "The messaging thread was removed before starting.",
              )
              .pipe(toDeliveryStartFailed);
        }
        this.#mailboxSync.emitQueue(agent.id);
        return;
      }
      if (taskThreadId) this.#conversation.registerTaskThread(agent.id, taskThreadId);
      const channelId = laneChannelId(laneId);
      if (channelDelivery && channelId !== null && execution)
        this.#conversation.registerChannelThread(agent.id, execution.threadId, channelId);
      if (ownSession) {
        const publicThreadId =
          execution?.threadId ?? (yield* this.#store.ensureThreadId(agent.id).pipe(toDeliveryStartFailed));
        if (this.#conversation.ensureSnapshot(agent.id, publicThreadId).activeTurnId) {
          for (const item of batch) yield* this.#mailbox.restoreQueued(item.delivery.id).pipe(toDeliveryStartFailed);
          this.#mailboxSync.emitQueue(agent.id);
          return;
        }
        if (!taskThreadId)
          transientRoutineId = yield* this.#threads.startTransientRoutine(agent, client).pipe(toDeliveryStartFailed);
      }
      const channelRoutineRun = this.#channels?.runsRoutine(delivery.id) === true;
      const replacesHeldSession = ownSession || this.#channels?.runsRoutineWithoutPerson(delivery.id) === true;
      let threadId =
        transientRoutineId ??
        (yield* this.#threads
          .ensureThread(agent, client, execution?.threadId, replacesHeldSession)
          .pipe(toDeliveryStartFailed));
      if (!transientRoutineId && !this.#hooks.stopNote(threadId) && this.#compaction.preparedReady(threadId)) {
        const adopted = yield* Effect.result(this.#threads.adoptCompactedSession(agent.id, client, threadId, false));
        if (Result.isSuccess(adopted)) threadId = adopted.success ?? threadId;
        else {
          logger.warn("OpenBot could not switch to the compaction prepared beside the session.", {
            provider: client.provider,
            error: String(adopted.failure.cause),
          });
          threadId = yield* this.#threads
            .ensureThread(agent, client, execution?.threadId, replacesHeldSession)
            .pipe(toDeliveryStartFailed);
        }
      }
      const routineRun = delivery.sender.kind === "routine" || channelRoutineRun;
      const turnTimezone = channelRoutineRun
        ? this.#channels?.routineTimezone(delivery.id)
        : delivery.sender.kind === "routine"
          ? this.#routines.timezoneForDelivery(delivery.id)
          : this.#routines.deliveryTimezone(delivery.id).timezone;
      const prepareRoutineTools = Effect.fnUntraced(function* (providerThreadId: string) {
        if (!routineRun) return;
        if (client.refreshAppTools) yield* client.refreshAppTools(providerThreadId);
        if (client.connectMcpServers)
          yield* Effect.raceFirst(
            Deferred.await(attempt.mcpServerWaitEnded),
            Effect.interruptible(client.connectMcpServers(providerThreadId)),
          );
      });
      yield* prepareRoutineTools(threadId);
      const separatesCommand =
        batch.length === 1 &&
        planNote === undefined &&
        delivery.sender.kind === "user" &&
        client.runsTypedCommand !== undefined &&
        (yield* client.runsTypedCommand(threadId, delivery.text));
      deliveryStart.session = this.#threads.takeSessionStart(threadId);
      const pastedTexts = yield* readPastedTexts(batch);
      const snapshot = this.#conversation.ensureSnapshot(agent.id, threadId);
      if (snapshot.activeTurnId) {
        for (const item of batch) yield* this.#mailbox.restoreQueued(item.delivery.id).pipe(toDeliveryStartFailed);
        this.#mailboxSync.emitQueue(agent.id);
        return;
      }

      const agentNames = agentNamesById(this.#store.list());
      const tags = this.#hooks.tagReferences(agent.id, this.#conversation.publicThreadId(agent.id, threadId));
      const requestIds = new Set(
        batch.flatMap(({ delivery: item }) =>
          item.sender.kind === "agent" && item.replyToMessageId ? [item.replyToMessageId] : [],
        ),
      );
      const stillWorking = new Set(
        [...requestIds].flatMap((requestId) => this.#mailbox.stillWorkingRecipients(agent.id, requestId)),
      );
      const unanswered = new Set(
        [...requestIds]
          .flatMap((requestId) => this.#mailbox.unansweredRecipients(requestId))
          .filter((recipientId) => !stillWorking.has(recipientId)),
      );
      const sentRecapWorkSteps = new Map<string, string>();
      const mainLane = taskId === null && !channelDelivery && !messagingDelivery;
      const compacts = separatesCommand && isCompactCommand(delivery.text);
      const shownReports =
        mainLane && !reminder && !compacts
          ? this.#tasks.shownReports(agent.id, snapshot.messages, new Set(batch.map((item) => item.delivery.id)))
          : [];
      const openThreads = mainLane && !reminder ? this.#tasks.openThreads(agent.id) : [];
      const openThreadsItem = batch.findIndex((item) => item.delivery.sender.kind === "user");
      const question = batch[openThreadsItem]?.delivery.text;
      const meetingContext =
        taskThreadId && question !== undefined ? this.meetingContext(agent, taskThreadId, question) : undefined;
      const appChrome = this.#hooks.appChrome(agent.id, snapshot.threadId, batch);
      let shownReportsSent = false;
      const forgottenWaits =
        question !== undefined &&
        !isSlashCommand(question) &&
        !reminder &&
        !channelDelivery &&
        !batch.some((item) => this.#messaging?.ownsDelivery(item.delivery.id) === true)
          ? this.#routines.forgottenWaits(agent.id, taskId)
          : [];
      let forgottenWaitsSent = false;
      const externalChatPlatforms =
        question !== undefined &&
        !isSlashCommand(question) &&
        !reminder &&
        !channelDelivery &&
        batch.every(
          (item) => item.delivery.sender.kind === "user" && this.#messaging?.ownsDelivery(item.delivery.id) !== true,
        )
          ? (this.#messaging?.externalChatPlatforms(agent.id) ?? [])
          : [];
      const quietChannelReturns =
        !this.#conversation.isExecutionThread(snapshot.threadId) &&
        batch.every((item) => this.#mailbox.isChannelReturn(item.delivery));
      const skippableTaskReports = batch.every((item) => this.#mailbox.isSkippableTaskReport(item.delivery.id));
      const promptInput = (executionText: string | undefined) => {
        const continued = new Set<string>();
        const routineTasksSent = new Set<string>();
        shownReportsSent ||= shownReports.length > 0;
        forgottenWaitsSent ||= forgottenWaits.length > 0;
        const input = combinedPromptInput(
          batch.map((item, index) => {
            const { resumeAfterUsageLimit, ...rest } = item;
            const repeated =
              resumeAfterUsageLimit !== undefined &&
              (resumeAfterUsageLimit.recapSent === true || continued.has(resumeAfterUsageLimit.turnId));
            if (resumeAfterUsageLimit && !repeated) {
              continued.add(resumeAfterUsageLimit.turnId);
              sentRecapWorkSteps.set(resumeAfterUsageLimit.turnId, resumeAfterUsageLimit.workSteps);
            }
            const routineRun =
              item.delivery.sender.kind === "routine" ? this.#routines.runForDelivery(item.delivery.id) : null;
            const followsUpOwnAnswer = this.#mailbox.followsUpOwnAnswer(item.delivery);
            return deliveryPromptInput(repeated ? rest : item, {
              agentNames,
              snapshot,
              latestTurnId: (deliveryId) => this.#mailbox.getDelivery(deliveryId)?.delivery.turnId ?? null,
              referencedMessage: this.#conversation.messageRepliedToByUser(snapshot, item.delivery),
              routineRun: routineRun ?? this.#routines.linkedRunForDelivery(item.delivery.id),
              skippedRoutineRuns: routineRun ? this.#routines.skippedBefore(routineRun) : null,
              workflowRunSource:
                item.delivery.sender.kind === "routine" ? this.#routines.workflowRunSource(item.delivery.id) : null,
              workflowStepFeedsWork:
                item.delivery.sender.kind === "routine" && this.#routines.workflowStepFeedsWork(item.delivery.id),
              feedsNextAgent:
                item.delivery.sender.kind === "routine" && this.#routines.feedsNextAgent(item.delivery.id),
              wokenWaits: item.delivery.sender.kind === "routine" ? this.#routines.wokenWaits(item.delivery.id) : [],
              continuesWait: item.delivery.sender.kind === "routine" && this.#routines.continuesWait(item.delivery.id),
              endedRun: this.#routines.endedRunOfWake(item.delivery.id),
              routineTimezone:
                item.delivery.sender.kind === "routine"
                  ? this.#routines.timezoneForDelivery(item.delivery.id)
                  : undefined,
              routineEndsAt:
                item.delivery.sender.kind === "routine"
                  ? this.#routines.endTimeForDelivery(item.delivery.id)
                  : undefined,
              answeredRoutine: followsUpOwnAnswer
                ? null
                : routineTaskOnce(this.answeredRoutine(item.delivery), item.delivery, routineTasksSent),
              followsUpOwnAnswer,
              repeatsHandledResult: this.#mailbox.answersHandledRequest(item.delivery.id),
              channelReturn: quietChannelReturns,
              taskReport: this.taskReport(item),
              taskReportWaiting: this.taskReportWaiting(item),
              skippableTaskReport: skippableTaskReports,
              shownTaskReport: this.#mailbox.isShownTaskReport(item.delivery.id),
              teammateQuestion: this.#mailbox.isTeammateQuestion(item.delivery.id),
              personAnswers: this.#hooks.personAnswers(item.delivery),
              meetingContext: index === openThreadsItem ? meetingContext : undefined,
              openThreads: index === openThreadsItem ? openThreads : [],
              externalChatPlatforms: index === openThreadsItem ? externalChatPlatforms : [],
              shownReports: index === 0 ? shownReports : [],
              forgottenWaits: index === openThreadsItem ? forgottenWaits : [],
              tags,
              liveVoice: this.#hooks.liveVoiceRelayed(item.delivery.id),
              personInMcpTask: personWritesInMcpTask(this.#mailbox, item.delivery),
              spoken: this.#hooks.spoken(item.delivery.id),
              fromChrome: this.#hooks.fromChrome(item.delivery.id),
              appChrome: appChrome && index === openThreadsItem,
              sendsVoiceAudio: this.#hooks.sendsVoiceAudio(agent.provider),
              provider: agent.provider,
              ...(client.turnContext
                ? {}
                : {
                    sharedComputers: this.#hooks.sharedComputers(
                      this.#mailbox.senderMember(item.delivery.messageId)?.id,
                    ),
                  }),
              sender: this.#mailbox.senderMember(item.delivery.messageId),
              senderRole: this.#hooks.senderRole(this.#mailbox.senderMember(item.delivery.messageId)?.id),
              closedQuestions: this.#hooks.closedQuestions(item.delivery.id),
              answeredWorkflowStep: this.#routines.answeredWorkflowStep(item.delivery.id),
              chatGuidance:
                mainLane && index === openThreadsItem && !item.resumeAfterUsageLimit
                  ? this.#hooks.chatGuidance
                  : undefined,
              externalChat: this.#messaging?.chatReader(item.delivery.id) ?? null,
              pastedTexts,
              separatesCommand,
              ...(executionText === undefined ? {} : { executionText }),
            });
          }),
          [...unanswered],
          agentNames,
          [...stillWorking],
        );
        const restarted = batch.filter((item) => item.restartedResult);
        const emptyAnswer = batch.every(
          (item) =>
            !item.restartedResult &&
            !item.resumeAfterUsageLimit &&
            !item.planContinuation &&
            this.#hooks.runsAgainAfterEmptyAnswer(item.delivery.id),
        );
        return restarted.length || emptyAnswer
          ? restartedResultInput(input, {
              routine: restarted.some((item) => item.delivery.sender.kind === "routine"),
              result: restarted.some((item) => item.delivery.sender.kind === "agent"),
              message: restarted.some((item) => item.delivery.sender.kind === "user"),
              emptyAnswer,
            })
          : input;
      };
      const completeInput = reminder
        ? []
        : planNote === undefined
          ? promptInput(execution?.text)
          : [{ type: "text" as const, text: planNote }];
      const shortened = channelDelivery ? channels : messagingDelivery ? messaging : undefined;
      const delta = shortened?.delta(delivery.id);
      const deltaInput = delta ? promptInput(delta.text) : null;
      const sentHandoffs = new Map<string, string>();
      let acceptRoutineContext: (() => void) | undefined;
      const sentStopNotes = new Map<string, StopNote>();
      const startsOwnThreadTurn =
        !reminder &&
        planNote === undefined &&
        !channelDelivery &&
        !messagingDelivery &&
        !ownSession &&
        !batch.some((item) => isSlashCommand(item.delivery.text));
      const stoppedPrograms = startsOwnThreadTurn ? this.#hooks.stoppedProgramsNote(agent.id) : undefined;
      if (startsOwnThreadTurn)
        unreadReplies = this.#mailbox
          .unreadReplies(agent.id, laneId)
          .filter(({ delivery: reply }) => !this.#keepsOwnRetry(reply.id))
          .filter((reply) => this.#inCurrentChat(reply, this.#conversation.publicThreadId(agent.id, threadId)))
          .slice(0, UNREAD_REPLIES_IN_TURN);
      const stopNoteFor = (providerThreadId: string) => {
        const stopNote = reminder ? undefined : this.#hooks.stopNote(providerThreadId);
        if (stopNote) sentStopNotes.set(providerThreadId, stopNote);
        const notes = [stopNote, stoppedPrograms].flatMap((note) => (note ? [note.text] : []));
        return notes.length > 0 ? { openBotStopNote: notes.join("\n") } : {};
      };
      const smallPaymentTurnNoteFor = (providerThreadId: string): string | null => {
        const latestSnapshot = this.#hooks.smallPaymentPolicy?.();
        if (!latestSnapshot) return null;
        const deliveries: SmallPaymentDeliveryContext[] = batch.map((item) => {
          const sender = this.#mailbox.senderMember(item.delivery.messageId);
          const trustedOwner = this.#hooks.isTrustedOwner
            ? this.#hooks.isTrustedOwner(sender?.id)
            : sender !== undefined && this.#hooks.senderRole(sender.id) === "owner";
          return {
            senderKind: item.delivery.sender.kind,
            trustedOwner,
            externalChat: this.#messaging?.ownsDelivery(item.delivery.id) === true,
            channelId: item.channelId ?? null,
            isReminder: this.#mailbox.isReminderDelivery(item.delivery.id),
            isLiveVoice: this.#hooks.liveVoiceRelayed(item.delivery.id) !== null,
          };
        });
        return evaluateSmallPaymentTurnNote(latestSnapshot.policy, {
          agentId: agent.id,
          deliveries,
          isSideThread: !mainLane || ownSession,
          sessionHadSmallPaymentPolicy: this.#threads.sessionHasSmallPaymentPolicy(providerThreadId),
          sessionPolicyFingerprint: this.#threads.sessionSmallPaymentFingerprint(providerThreadId),
          currentPolicyFingerprint: latestSnapshot.fingerprint,
        });
      };
      const prependSmallPaymentNote = (items: DeliveryInputItem[], note: string | null): DeliveryInputItem[] => {
        if (!note) return items;
        return items.map((item, index) =>
          index === 0 && item.type === "text"
            ? { ...item, text: `${note}${CURRENT_MESSAGE_SEPARATOR}${item.text}` }
            : item,
        );
      };
      const inputForThread = (providerThreadId: string) => {
        if (reminder) {
          const thread = this.#conversation.publicThreadId(agent.id, providerThreadId);
          const restartNote = ref ? undefined : this.#hooks.restartWakeNote(thread);
          const text =
            mainLane &&
            (ref ? this.#hooks.reminderText(agent, thread, ref) : restartNote && restartWakeText(restartNote));
          if (!text) throw new ReminderCancelled();
          if (restartNote) sentStopNotes.set(providerThreadId, restartNote);
          return prependSmallPaymentNote([{ type: "text" as const, text }], smallPaymentTurnNoteFor(providerThreadId));
        }
        const current = this.#threads.pendingHandoff(providerThreadId);
        if (current) sentHandoffs.set(providerThreadId, current);
        const unsent = client.unsentPrompt?.(providerThreadId);
        const pending = current && unsent ? unsentHandoff(current, unsent.handoff) : current;
        const update = ownSession
          ? this.#threads.routineHandoff(
              agent,
              providerThreadId,
              this.#routines.sourceThreadId(delivery.id),
              pending,
              agentNames,
            )
          : undefined;
        acceptRoutineContext = update?.accepted;
        const handoff = update?.text ?? pending;
        const baseInput =
          deltaInput && shortened?.sendsDelta(delivery.id, providerThreadId)
            ? deltaInput
            : planNote !== undefined && handoff && handoffHasHistory(handoff)
              ? restatedContinuationInput(promptInput(execution?.text), planNote)
              : completeInput;
        const input = prependSmallPaymentNote(baseInput, smallPaymentTurnNoteFor(providerThreadId));
        const note = this.#threads.refusedInputNote(agent.id, providerThreadId);
        const missed = unreadRepliesNote(
          unreadReplies.filter(({ delivery: reply }) => !handoff?.includes(`[messageId: ${reply.id}]`)),
          agentNames,
        );
        const preface = [handoff, note, missed, execution?.preface]
          .flatMap((text) => (text ? [`${text}${CURRENT_MESSAGE_SEPARATOR}`] : []))
          .join("");
        if (!preface) return input;
        const withPreface = prependPromptText(handoff ? joinCompactCommand(input) : input, preface);
        if (!handoff || input.some((item) => item.type === "localImage")) return withPreface;
        const failedTurnImages = this.#threads.failedTurnImages(agent.id, providerThreadId);
        const shownImages = failedTurnImages.slice(0, INPUT_LIMITS.inlineMessagePictures);
        return [...withPreface, ...shownImages.map((path) => ({ type: "localImage" as const, path }))];
      };

      this.#pushStartingMessages(snapshot, batch, channelDelivery);
      this.#conversation.emitConversation(snapshot);

      const inOwnChat = (providerThreadId: string) =>
        !reminder &&
        planNote === undefined &&
        taskId === null &&
        !ownSession &&
        !channelDelivery &&
        !messagingDelivery &&
        batch.every((item) => item.delivery.sender.kind === "user" || retriedIds.has(item.delivery.id)) &&
        this.#conversation.publicThreadId(agent.id, providerThreadId) === this.#store.get(agent.id)?.threadId;
      let reference = null;
      if (
        batch.length === retriedIds.size + 1 &&
        inOwnChat(threadId) &&
        !context.resumeAfterUsageLimit &&
        !context.restartedResult
      ) {
        reference = yield* this.#hooks.apiReference(client, delivery.text).pipe(Effect.interruptible);
        if (this.#hooks.isStopping() || this.#mailbox.getDelivery(delivery.id)?.delivery.status !== "starting") return;
      }
      const userText =
        reminder || channelDelivery || messagingDelivery
          ? undefined
          : batch.findLast((item) => item.delivery.sender.kind === "user" && isLanguageSample(item.delivery.text))
              ?.delivery.text;
      const startTurn = (providerThreadId: string, networkAccess: boolean) =>
        Effect.gen({ self: this }, function* () {
          yield* drainStep(requireServedModel(this.#providers.configRevision(client)));
          const writeAreas = this.#threads.writeAreas();
          const threadAgent = this.#threads.withThreadFolders(
            agent,
            this.#conversation.publicThreadId(agent.id, providerThreadId),
          );
          const { cwd, runtimeWorkspaceRoots } = yield* providerWorkspace(
            threadAgent,
            client.provider,
            this.#store.sharedRoot,
            writeAreas,
          ).pipe(toDeliveryStartFailed);
          const sandboxPolicy = yield* codexSandboxPolicy(
            threadAgent,
            client.provider,
            this.#store.sharedRoot,
            writeAreas,
            runtimeWorkspaceRoots,
            networkAccess,
          ).pipe(toDeliveryStartFailed);
          const senderId = this.#mailbox.senderMember(delivery.messageId)?.id;
          if (senderId && isMcpTaskSender(senderId)) {
            const grant = yield* readMcpTaskGrant(this.#store.mcpRoot, senderId);
            const current = this.#store.get(agent.id);
            if (!grant || !current || !permitsMcpTasks(grant, current) || !permitsMcpTasks(grant, agent))
              return yield* new DeliveryStartFailed({ cause: new Error(sourceText("error.backend.threadNotFound")) });
          }
          const taskUpdate = informationalTaskTurn(batch);
          const resendsPersonMessage = delivery.sender.kind === "user" && context.restartedTurnId !== undefined;
          const hasRunClock = batch.some(
            (item) => item.delivery.sender.kind === "routine" && !this.#routines.continuesWait(item.delivery.id),
          );
          const localTime = hasRunClock ? null : zonedTime(new Date().toISOString(), turnTimezone);
          const sharedComputersEntry = client.turnContext
            ? batch.reduce<{ computers: readonly ClientComputerInfo[]; senderName: string | undefined } | null>(
                (found, item) => {
                  if (found || item.delivery.sender.kind !== "user") return found;
                  const member = this.#mailbox.senderMember(item.delivery.messageId);
                  const computers = this.#hooks.sharedComputers(member?.id);
                  return computers.length > 0 ? { computers, senderName: member?.name } : null;
                },
                null,
              )
            : null;
          const sharedComputersNote = client.turnContext
            ? sharedComputersEntry
              ? userComputerTurnNote(sharedComputersEntry.computers, sharedComputersEntry.senderName)
              : ""
            : undefined;
          const params = {
            threadId: providerThreadId,
            model: agent.model,
            effort: agent.reasoningEffort,
            sessionSettings: sessionSettingsOverrides(ownRun ?? this.#store.get(agent.id) ?? agent),
            clientUserMessageId: delivery.id,
            ...(client.provider === "claude" &&
            (this.#routines.fromScheduledRun(delivery) || this.#channels?.fromScheduledRun(delivery.id))
              ? { scheduledRoutine: true }
              : {}),
            ...((context.resumeAfterUsageLimit || resendsPersonMessage || planNote !== undefined) &&
            client.provider !== "codex"
              ? { clientTurnId: randomUUID() }
              : {}),
            ...(taskUpdate ? { taskUpdate: true } : {}),
            answerOptional:
              (continuationMayEndEmpty && client.provider === "acp") ||
              batch.every(
                ({ delivery: item, informationalTaskUpdate, senderTaskId, workflowRunReport }) =>
                  item.sender.kind === "agent" &&
                  item.expectsReply === false &&
                  (taskId === null ||
                    item.sender.agentId !== item.recipientAgentId ||
                    informationalTaskUpdate === true ||
                    senderTaskId !== undefined ||
                    workflowRunReport !== undefined) &&
                  (!item.replyToMessageId || this.#mailbox.followsUpOwnAnswer(item)),
              ),
            wakeAfterCommands: inOwnChat(providerThreadId),
            continueCutAnswer: inOwnChat(providerThreadId),
            promptSuggestions: inOwnChat(providerThreadId),
            ...(client.provider === "claude" && batch.some((item) => this.#hooks.spoken(item.delivery.id))
              ? { speaksReply: true }
              : {}),
            ...this.#threads.writeAreasParam(agent, client),
            input: yield* drainStep(() => inputForThread(providerThreadId)),
            ...(client.unsentPrompt ? { handoff: sentHandoffs.get(providerThreadId) } : {}),
            ...(reference ? { openBotApiReference: referenceBlock(reference) } : {}),
            ...(userText ? { userLanguageSample: userLanguageSample(userText) } : {}),
            ...stopNoteFor(providerThreadId),
            ...(localTime ? { openBotLocalTime: localTimeBlock(localTime) } : {}),
            ...(sharedComputersNote !== undefined ? { openBotSharedComputers: sharedComputersNote } : {}),
            cwd,
            runtimeWorkspaceRoots,
            approvalPolicy: this.#threads.approvalPolicy(agent),
            approvalsReviewer: this.#threads.approvalsReviewer(client),
            sandboxPolicy,
            ...(client.provider === "codex" || client.provider === "claude" || client.provider === "openrouter"
              ? this.#serviceTier(ownRun ?? this.#store.get(agent.id) ?? agent, client.provider)
              : {}),
          };
          requestedThreadId = providerThreadId;
          return yield* this.#threads
            .requestWithArchivedThreadRecovery(
              agent,
              client,
              "turn/start",
              params,
              decodeTurnResponse,
              reminder ? () => ({ ...params, input: inputForThread(providerThreadId) }) : undefined,
            )
            .pipe(toDeliveryStartFailed);
        });
      if (isStudioProject(agent) && inOwnChat(threadId)) {
        this.#hooks.prepareGame(agent);
        if (!this.#hooks.runsSubagents(agent.id))
          yield* this.#store.studioHistory.save(agent.id, "before").pipe(Effect.interruptible);
        if (this.#hooks.isStopping() || this.#mailbox.getDelivery(delivery.id)?.delivery.status !== "starting") return;
      }
      this.#hooks.turnRestarting(delivery.id);
      const startTurnWithinPolicy = (providerThreadId: string) =>
        Effect.gen({ self: this }, function* () {
          const networkAccess = this.#threads.codexNetworkAccess(client);
          const start = yield* Effect.result(startTurn(providerThreadId, networkAccess));
          if (Result.isSuccess(start)) return start.success;
          if (
            client.provider !== "codex" ||
            !workspaceAccessEnforced(agent) ||
            !networkAccess ||
            !isCodexPolicyNetworkRefusal(start.failure.cause)
          )
            return yield* start.failure;
          const response = yield* startTurn(providerThreadId, false);
          this.#threads.turnOffCodexNetwork(client);
          logger.warn(
            "Codex refused network access in the workspace sandbox; turns of this Codex process run without it.",
            { agentId: agent.id },
          );
          return response;
        });
      const firstStart = yield* Effect.result(startTurnWithinPolicy(threadId));
      let response: Effect.Success<ReturnType<typeof startTurn>>;
      if (Result.isSuccess(firstStart)) response = firstStart.success;
      else {
        if (!transientRoutineId && isCodexCompactionRefusal(firstStart.failure.cause)) {
          for (const item of batch) yield* this.#mailbox.restoreQueued(item.delivery.id).pipe(toDeliveryStartFailed);
          this.#compaction.holdForRefusal(agent.id, threadId, client);
          this.#mailboxSync.emitQueue(agent.id);
          return;
        }
        if (transientRoutineId || !isMissingProviderSessionError(firstStart.failure.cause, client.provider))
          return yield* firstStart.failure;
        const unavailableThreadId = threadId;
        requestedThreadId = null;
        if (this.#conversation.loadedClientFor(unavailableThreadId) === client) {
          this.#conversation.unloadThread(unavailableThreadId);
        }
        threadId = yield* this.#threads
          .ensureThread(agent, client, execution?.threadId, replacesHeldSession)
          .pipe(toDeliveryStartFailed);
        deliveryStart.session = this.#threads.takeSessionStart(threadId);
        if (threadId !== unavailableThreadId)
          this.#hooks.clearStopNote(unavailableThreadId, sentStopNotes.get(unavailableThreadId));
        yield* prepareRoutineTools(threadId);
        response = yield* startTurnWithinPolicy(threadId);
        if (threadId === unavailableThreadId) {
          this.#threads.logRecovery(agent.id, client.provider, "resumed");
        }
      }
      if (this.#hooks.turnEndState(response.turn.id) === null) snapshot.activeTurnId = response.turn.id;
      confirmedTurnId = response.turn.id;
      acceptRoutineContext?.();
      if (routineRun) this.#hooks.routineRunStarts(agent.id, this.#conversation.publicThreadId(agent.id, threadId));
      this.#hooks.clearStopNote(threadId, sentStopNotes.get(threadId), response.turn.id);
      if (stoppedPrograms) this.#hooks.stoppedProgramsTold(agent.id, stoppedPrograms);
      this.#clearRefusals(agent.id);
      this.#threads.clearSmallPaymentPolicyDrift(threadId);
      this.#turnModels.set(laneKey({ agentId: agent.id, taskId: laneId }), {
        turnId: response.turn.id,
        model: agent.model,
        run: runAccountOf(agent),
      });
      const chosen = this.#runAgent(lane);
      if (
        client.changeModelForNextTurn &&
        chosen?.provider === agent.provider &&
        (chosen.model !== agent.model || chosen.reasoningEffort !== agent.reasoningEffort)
      )
        yield* client.changeModelForNextTurn(threadId, chosen.model, chosen.reasoningEffort).pipe(Effect.forkDetach);
      const turnStartedAt = new Date().toISOString();
      for (const item of batch)
        yield* this.#mailbox.markRunning(item.delivery.id, response.turn.id, turnStartedAt).pipe(toDeliveryStartFailed);
      yield* this.#saveRepliesUnread(unreadReplies, false);
      for (const item of batch) this.#replyRetry.forget(item.delivery.id);
      if (shownReportsSent) this.#tasks.reportsNoted(shownReports);
      const reminded = batch[openThreadsItem]?.delivery.id;
      if (forgottenWaitsSent && reminded) yield* this.#routines.rememberForgottenWaits(reminded, forgottenWaits);
      if (sentRecapWorkSteps.size > 0)
        yield* this.#mailbox.markContinuationRecapsSent(agent.id, sentRecapWorkSteps, laneId).pipe(
          Effect.catch((failure) =>
            Effect.sync(() =>
              logger.warn("Could not save that the continuation recap was sent.", {
                agentId: agent.id,
                error: failure.cause,
              }),
            ),
          ),
        );
      if (this.#channels)
        yield* this.#channels.accepted(delivery.id, threadId, response.turn.id).pipe(toDeliveryStartFailed);
      if (messagingDelivery) this.#messaging?.accepted(delivery.id, threadId);
      const endState = this.#hooks.turnEndState(response.turn.id);
      if (endState === "ended") {
        for (const item of batch) {
          const current = this.#mailbox.getDelivery(item.delivery.id)?.delivery;
          if (current?.turnId !== response.turn.id) continue;
          if (current.status !== "running") {
            if (channelDelivery && this.#channels)
              yield* this.#channels.settleEndedDelivery(item.delivery.id).pipe(toDeliveryStartFailed);
            continue;
          }
          const reason =
            item.delivery.sender.kind === "routine" && item.planContinuation
              ? sourceText("error.backend.turnNotStarted")
              : null;
          yield* this.#mailbox.markTerminal(item.delivery.id, "interrupted", reason).pipe(toDeliveryStartFailed);
          if (channelDelivery && this.#channels)
            yield* this.#channels
              .deliveryFailed(item.delivery.id, this.#taskTurnEndedText(agent.id))
              .pipe(toDeliveryStartFailed);
          this.#messaging?.deliverySettled(item.delivery.id, "interrupted");
        }
        const live = this.#conversation.ensureSnapshot(agent.id, threadId);
        for (const held of new Set([snapshot, live])) {
          if (held.activeTurnId === response.turn.id) held.activeTurnId = null;
        }
        for (const item of batch) this.#mailboxSync.syncDeliveryMessage(live, item.delivery.id);
        this.#mailboxSync.emitQueue(agent.id);
        this.#conversation.emitConversation(live);
      } else if (endState === null) {
        const currentDelivery = this.#mailbox.getDelivery(delivery.id)?.delivery;
        if (currentDelivery?.status === "running" && currentDelivery.turnId === response.turn.id) {
          for (const item of batch) this.#mailboxSync.syncDeliveryMessage(snapshot, item.delivery.id);
          this.#mailboxSync.emitQueue(agent.id);
          this.#conversation.emitConversation(snapshot);
        }
      }
      if (reminder) return;
      this.#threads.forgetFailedTurnImages(agent.id, threadId);
      const deleteHandoff = this.#threads.deletePendingHandoff(threadId, sentHandoffs.get(threadId)).pipe(
        Effect.catch((failure) =>
          Effect.sync(() => {
            this.#hooks.emitError("history_handoff_cleanup_failed", failure.cause, agent.id);
          }),
        ),
      );
      const unsent = client.unsentPrompt?.(threadId);
      if (!unsent) yield* deleteHandoff;
      else if (unsent.sent) Effect.runFork(unsent.sent.pipe(Effect.andThen(deleteHandoff)));
    }).pipe(
      Effect.catchDefect((cause) => Effect.fail(new DeliveryStartFailed({ cause }))),
      Effect.catch((failure) =>
        Effect.gen({ self: this }, function* () {
          const error = failure.cause;
          if (confirmedTurnId) {
            this.#hooks.emitError("delivery_reconciliation_pending", error, delivery.recipientAgentId);
            this.#mailboxSync.retryDeliveryReconciliation(
              delivery.recipientAgentId,
              confirmedTurnId,
              batch.map(({ delivery: item }) => item.id),
            );
            return;
          }
          if (error instanceof ReminderCancelled) {
            yield* this.#mailbox.markTerminal(delivery.id, "interrupted").pipe(toDeliveryStartFailed);
            this.#mailboxSync.emitQueue(delivery.recipientAgentId);
            if (ref) this.#hooks.reminderFailed(ref);
            return;
          }
          const busyBeforeRequest =
            requestedThreadId === null &&
            isDatabaseBusy(error) &&
            this.#mailbox.getDelivery(delivery.id)?.delivery.status === "starting";
          if (!startSaved || busyBeforeRequest) {
            const agentId = delivery.recipientAgentId;
            yield* this.#holdUntilRetry({ agentId, taskId: laneId });
            logger.warn("The start of a message was not saved. The message stays in the queue.", {
              agentId,
              reason: this.#hooks.redactMcp(error instanceof Error ? error.message : String(error)),
            });
            if (!reminder) this.#reportHeldStart(agentId, error);
            if (!startSaved) return;
            const ids = batch.map(({ delivery: item }) => item.id);
            this.#forgetStartAttempt(ids, attempt);
            if (!(yield* this.#returnToQueue(agentId, ids, !reminder)))
              yield* Effect.forkDetach(this.#returnToQueueLater(agentId, ids, !reminder));
            return;
          }
          const providerStopped = error instanceof ProviderStoppedError;
          if (
            this.#hooks.isStopping() &&
            (providerStopped || providerStartFailed || startClient?.running === false) &&
            (providerStopped || requestedThreadId === null || startClient?.failedStartWasUnsent?.(requestedThreadId))
          ) {
            for (const item of batch) yield* this.#mailbox.restoreQueued(item.delivery.id).pipe(toDeliveryStartFailed);
            this.#mailboxSync.emitQueue(delivery.recipientAgentId);
            logger.warn("OpenBot stopped before the turn was sent. Its messages start after the next start.", {
              agentId: delivery.recipientAgentId,
              reason: this.#hooks.redactMcp(error instanceof Error ? error.message : String(error)),
            });
            return;
          }
          const recipient = ownRun ?? this.#store.get(delivery.recipientAgentId);
          const signInUnreachable = error instanceof ProviderSignInUnreachableError;
          const leavesMoveUp = !ownRun && this.#leavesMoveUp(delivery.recipientAgentId, requestedModel, requestedRun);
          const signInRequired = recipient !== undefined && this.#providers.signInRequired(recipient.provider);
          const leavesSignedOutMoveUp = leavesMoveUp && signInRequired;
          const settingsConflict = error instanceof ProviderSettingsConflictError;
          const sessionInUse = error instanceof MuseSessionInUseError;
          const processLimited = error instanceof ProcessLimitStartError;
          const providerGone = error instanceof ProviderExitedBeforeStartError && !(yield* this.#providerReturns());
          const exitRetries = providerGone ? 0 : 1;
          const retryLimit =
            error instanceof ProviderExitedBeforeStartError ? exitRetries : SESSION_RESUME_TIMEOUT_RETRIES;
          const resumeTimedOut =
            !leavesSignedOutMoveUp &&
            (providerStopped ||
              settingsConflict ||
              sessionInUse ||
              processLimited ||
              isRequestTimeout(error, "thread/resume")) &&
            this.#mayRetryResume(
              delivery.recipientAgentId,
              laneKey({ agentId: delivery.recipientAgentId, taskId: laneId }),
              retryLimit,
            );
          if (
            error instanceof ProviderTurnActiveError ||
            resumeTimedOut ||
            (signInRequired && !leavesSignedOutMoveUp && this.#waitsForSignIn(delivery))
          ) {
            if (
              (error instanceof ProviderTurnActiveError || resumeTimedOut) &&
              (this.#drainCalls.get(delivery.recipientAgentId) ?? 0) === drainCallsAtStart
            )
              this.#providerTurnHolds.add(laneKey({ agentId: delivery.recipientAgentId, taskId: laneId }));
            for (const item of batch) {
              yield* this.#mailbox.restoreQueued(item.delivery.id).pipe(toDeliveryStartFailed);
              if (resumeTimedOut && error instanceof ProviderExitedBeforeStartError)
                this.#hooks.forgetRequeuedProviderExit(item.delivery.id);
            }
            if (resumeTimedOut && processLimited)
              this.#refusedStarts.set(laneKey({ agentId: delivery.recipientAgentId, taskId: laneId }), "waits");
            this.#mailboxSync.emitQueue(delivery.recipientAgentId);
            keepsStartRetry = signInUnreachable;
            if (resumeTimedOut)
              logger.warn(
                providerStopped
                  ? "The provider stopped before the turn was sent. Its messages try again."
                  : settingsConflict
                    ? "The provider changed the session while its settings were set. Its messages try again."
                    : sessionInUse
                      ? "Another Muse process still held the session. Its messages try again."
                      : processLimited
                        ? "The system refused to start the provider. Its messages try again."
                        : "A session did not open in time. Its messages try again.",
                { agentId: delivery.recipientAgentId, provider: error.providerName },
              );
            if (error instanceof ProviderSessionBusyError || resumeTimedOut)
              yield* this.#retryBusySession(delivery.recipientAgentId);
            return;
          }
          const modelLimited = error instanceof ProviderModelLimitedError;
          const modelNotOffered = error instanceof ProviderModelNotOfferedError;
          const mayFailOver = leavesMoveUp || (!messagingDelivery && this.#mayFailOver(lane, ownRun));
          const staysInQueue = () =>
            channelDelivery && !leavesMoveUp
              ? this.#hooks.requeueChannelDelivery(delivery.id, true, true)
              : Effect.succeed(true);
          const failsOver = (modelNotOffered || modelLimited) && mayFailOver && (yield* staysInQueue());
          if (modelNotOffered)
            this.#usageLimits.notOffered(
              delivery.recipientAgentId,
              requestedModel,
              error.message,
              requestedRun,
              error.temporary,
            );
          if (failsOver) {
            if (modelLimited) {
              logger.warn("The provider refused the agent's model at a limit. The agent moves to its backup model.", {
                agentId: delivery.recipientAgentId,
                model: requestedModel,
                reason: this.#hooks.redactMcp(error.message),
              });
              this.#usageLimits.failed(
                delivery.recipientAgentId,
                requestedModel,
                providerResetDelayMs(error.message),
                false,
                false,
                false,
                error.message,
                false,
                usageLimitCause(classifyFailure(error.message), error.message) === "usage_limit",
                requestedRun,
              );
              this.#usageLimits.refused(
                delivery.recipientAgentId,
                classifyFailure(error.message),
                isBalanceDiagnostic(error.message) && providerResetDelayMs(error.message) === null,
                requestedModel,
                requestedRun,
              );
            } else {
              logger.warn("A session does not offer the agent's model. The agent moves to its backup model.", {
                agentId: delivery.recipientAgentId,
                model: requestedModel,
              });
            }
            for (const item of batch) yield* this.#mailbox.restoreQueued(item.delivery.id).pipe(toDeliveryStartFailed);
            this.#mailboxSync.emitQueue(delivery.recipientAgentId);
            this.#followBackup(lane, ownRun, requestedModel, requestedRun);
            return;
          }
          const sessionStartTimedOut = isRequestTimeout(error, "thread/start");
          const sessionOpenTimedOut = sessionStartTimedOut || error instanceof ProviderSessionOpenTimedOutError;
          const savedSessionOpenTimedOut = error instanceof ProviderSavedSessionOpenTimedOutError;
          const windowsBlock = error instanceof WindowsBlockedStartError ? error : null;
          const blockLog = windowsBlock ? { cause: this.#hooks.redactMcp(windowsBlock.startError.message) } : {};
          const sessionSetupFailed =
            delivery.sender.kind === "routine" &&
            error instanceof RetryableSessionSetupError &&
            !isPlanLimitDiagnostic(error.message);
          if (
            (providerStartFailed ||
              sessionOpenTimedOut ||
              (savedSessionOpenTimedOut && !leavesMoveUp) ||
              sessionSetupFailed ||
              (windowsBlock && !leavesMoveUp) ||
              (signInUnreachable && !leavesMoveUp)) &&
            !leavesSignedOutMoveUp &&
            recipient &&
            batch.length === 1 &&
            this.#mayRetryStart(context, error, laneId)
          ) {
            const provider = recipient.provider;
            if (this.#startRetry.schedule(delivery.id, delivery.recipientAgentId, provider)) {
              keepsStartRetry = true;
              for (const item of batch)
                yield* this.#mailbox.restoreQueued(item.delivery.id).pipe(toDeliveryStartFailed);
              this.#mailboxSync.emitQueue(delivery.recipientAgentId);
              logger.warn(
                sessionOpenTimedOut ||
                  savedSessionOpenTimedOut ||
                  sessionSetupFailed ||
                  signInUnreachable ||
                  windowsBlock
                  ? "A routine run waits for its provider to open a session."
                  : "A routine run waits for its provider to start.",
                {
                  agentId: delivery.recipientAgentId,
                  provider,
                  reason: this.#hooks.redactMcp(error instanceof Error ? error.message : String(error)),
                  ...blockLog,
                },
              );
              return;
            }
          }
          if (isRequestTimeout(error, "turn/start")) {
            turnMayRun = true;
            this.#channels?.deliveryUncertain(delivery.id);
            this.#hooks.emitError(
              "delivery_start_unconfirmed",
              sourceText("error.backend.turnStartUnconfirmed", { provider: error.providerName }),
              delivery.recipientAgentId,
            );
            const ids = batch.map(({ delivery: item }) => item.id);
            yield* this.#saveRepliesUnread(unreadReplies, false);
            const settleNow = Deferred.makeUnsafe<void>();
            for (const id of ids) this.#unconfirmedStarts.set(id, settleNow);
            yield* Effect.forkDetach(
              Deferred.await(settleNow).pipe(
                Effect.as(true),
                Effect.timeoutOrElse({ duration: TURN_START_GRACE_MS, orElse: () => Effect.succeed(false) }),
                Effect.flatMap((resumed) =>
                  this.#settleUnstarted(
                    delivery.recipientAgentId,
                    ids,
                    releaseReservation,
                    transientRoutineId,
                    resumed,
                  ),
                ),
                Effect.andThen(
                  Effect.suspend(() =>
                    this.#mailbox.getDelivery(delivery.id)?.delivery.turnId
                      ? Effect.void
                      : this.#saveRepliesUnread(unreadReplies, true).pipe(
                          Effect.andThen(
                            Effect.sync(() => {
                              for (const reply of unreadReplies) this.#scheduleReplyRetry(reply.delivery);
                            }),
                          ),
                        ),
                  ),
                ),
                Effect.ensuring(
                  Effect.sync(() => {
                    for (const id of ids)
                      if (this.#unconfirmedStarts.get(id) === settleNow) this.#unconfirmedStarts.delete(id);
                  }),
                ),
              ),
            );
            return;
          }
          const message = error instanceof Error ? error.message : String(error);
          const startFailedAfterMoveUp =
            leavesMoveUp && (messagingDelivery || isPoolSignInText(message) || !isPlanLimitDiagnostic(message));
          const startTimedOut = error instanceof TimeoutError || sessionOpenTimedOut;
          if ((startTimedOut || startFailedAfterMoveUp) && mayFailOver && (yield* staysInQueue())) {
            this.#usageLimits.failed(
              delivery.recipientAgentId,
              requestedModel,
              null,
              false,
              false,
              false,
              message,
              false,
              false,
              requestedRun,
              signInRequired
                ? "authentication"
                : signInUnreachable
                  ? "network"
                  : error instanceof ProviderExitedBeforeStartError
                    ? "provider_exited"
                    : startTimedOut
                      ? "timeout"
                      : classifyFailure(message),
            );
            logger.warn("The turn did not start on the agent's model. The agent moves to its backup model.", {
              agentId: delivery.recipientAgentId,
              model: requestedModel,
              reason: this.#hooks.redactMcp(message),
            });
            for (const item of batch) yield* this.#mailbox.restoreQueued(item.delivery.id).pipe(toDeliveryStartFailed);
            this.#mailboxSync.emitQueue(delivery.recipientAgentId);
            this.#followBackup(lane, ownRun, requestedModel, requestedRun);
            return;
          }
          const detail = this.#hooks.redactMcp(message);
          const threadInUse = isCodexThreadInUse(error);
          const managedPolicyRefused = isCodexManagedPolicyRefusal(error);
          const historyLocked = isCodexHistoryLocked(error);
          const stoppedKey =
            providerStopped && !signInUnreachable
              ? "error.provider.stoppedBeforeStart"
              : sessionStartTimedOut
                ? "error.provider.sessionStartTimedOut"
                : isRequestTimeout(error, "thread/resume")
                  ? "error.provider.sessionResumeTimedOut"
                  : null;
          const stoppedReason = sessionSetupFailed
            ? error.recoveryMessage
            : stoppedKey && recipient
              ? sourceText(stoppedKey, { provider: agentProviderName(recipient.provider) })
              : null;
          const sessionError =
            recipient && recipient.provider === "acp" && workspaceAccessEnforced(recipient)
              ? qoderSessionWriteError(detail)
              : null;
          const reason = threadInUse
            ? sourceText("error.provider.codexThreadInUse")
            : managedPolicyRefused
              ? sourceText("error.provider.codexManagedPolicyRefused")
              : historyLocked
                ? sourceText("error.provider.codexHistoryBusy")
                : (stoppedReason ?? sessionError ?? detail);
          if (!messagingDelivery && !isPoolSignInText(reason) && isPlanLimitDiagnostic(reason)) {
            if (!channelDelivery) {
              for (const item of batch)
                yield* this.#mailbox.restoreQueued(item.delivery.id).pipe(toDeliveryStartFailed);
              this.#mailboxSync.emitQueue(delivery.recipientAgentId);
              yield* this.#usageLimits.reached(
                delivery.recipientAgentId,
                null,
                requestedModel,
                requestedRun,
                false,
                false,
                null,
                batch.map((item) => item.delivery.id),
              );
              return;
            }
            yield* this.#usageLimits.reached(delivery.recipientAgentId, null, requestedModel, requestedRun);
            if (context.resumeAfterUsageLimit && (yield* this.#hooks.requeueChannelDelivery(delivery.id, true))) {
              yield* this.#mailbox.restoreQueued(delivery.id).pipe(toDeliveryStartFailed);
              this.#mailboxSync.emitQueue(delivery.recipientAgentId);
              this.#requeuedAtLimit.add(delivery.recipientAgentId);
              return;
            }
            if (yield* this.#hooks.requeueChannelDelivery(delivery.id)) {
              yield* this.#mailbox.markTerminal(delivery.id, "interrupted", null).pipe(toDeliveryStartFailed);
              this.#mailboxSync.emitQueue(delivery.recipientAgentId);
              this.#requeuedAtLimit.add(delivery.recipientAgentId);
              return;
            }
          }
          const startReason = this.#startReason(recipient, error);
          const plainReason = startReason ?? this.#plainStartFailure(delivery.recipientAgentId, detail);
          const shownReason = providerStartFailed && delivery.sender.kind === "routine" ? plainReason : reason;
          this.#routines.noteFailureCause(delivery.id, classifyFailure(error));
          const followUp = taskId ? this.#tasks.followUpFailure(taskId, delivery, startReason ?? reason) : null;
          const notice = followUp ? this.#hooks.redactMcp(followUp) : shownReason;
          yield* this.#mailbox.markTerminal(delivery.id, "failed", notice).pipe(toDeliveryStartFailed);
          for (const { delivery: companion } of batch) {
            if (companion.id !== delivery.id)
              yield* this.#mailbox.restoreQueued(companion.id).pipe(toDeliveryStartFailed);
          }
          this.#mailboxSync.emitQueue(delivery.recipientAgentId);
          const reported = this.#replyRetry.tried(delivery.id);
          if (!this.#scheduleReplyRetry(delivery, error))
            yield* this.#giveUpStart(delivery.id, delivery.recipientAgentId, windowsBlock !== null || processLimited);
          const blockedBackups =
            channelDelivery && (modelNotOffered || modelLimited || startTimedOut)
              ? this.#hooks.blockedBackups(delivery.recipientAgentId)
              : null;
          if (this.#channels)
            yield* this.#channels
              .deliveryFailed(
                delivery.id,
                !startReason && blockedBackups ? usageLimitBackupsText(blockedBackups, plainReason) : plainReason,
                { startErrorShown: !reminder && !reported },
              )
              .pipe(toDeliveryStartFailed);
          this.#messaging?.deliverySettled(delivery.id, "failed", startReason);
          logger.warn("A message did not start.", {
            agentId: delivery.recipientAgentId,
            model: requestedModel,
            reason: detail,
            ...blockLog,
          });
          if (ref) this.#hooks.reminderFailed(ref);
          else if (!reported && !reminder)
            this.#hooks.emitError(
              "delivery_start_failed",
              followUp
                ? notice
                : threadInUse || managedPolicyRefused || historyLocked || stoppedReason || sessionError
                  ? reason
                  : error,
              delivery.recipientAgentId,
              followUp ? { causeCode: classifyFailure(error) } : undefined,
            );
          this.scheduleDrain(delivery.recipientAgentId);
          if (delivery.sender.kind === "agent") this.scheduleDrain(delivery.sender.agentId);
        }),
      ),
      Effect.ensuring(
        Effect.gen({ self: this }, function* () {
          if (!keepsStartRetry) this.#startRetry.forget(delivery.id);
          if (transientRoutineId && !confirmedTurnId && !turnMayRun)
            yield* this.#threads.closeRoutineThread(transientRoutineId);
          releaseRuntimeRefresh();
          if (!confirmedTurnId && !turnMayRun) releaseReservation();
          for (const provider of claimed)
            this.#startingAgents.set(
              provider,
              withoutFirst(this.startingAgentIds(provider), delivery.recipientAgentId),
            );
          const ids = batch.map(({ delivery: item }) => item.id);
          const unstarted = ids.filter((id) => this.#stillUnstarted(id, attempt));
          this.#forgetStartAttempt(
            ids.filter((id) => !unstarted.includes(id)),
            attempt,
          );
          attempt.ended = true;
          this.#hooks.startEnded(delivery.recipientAgentId, ids);
          if (unstarted.length > 0 && !this.#hooks.isStopping())
            yield* Effect.forkDetach(
              this.#settleStalledStart(
                { agentId: delivery.recipientAgentId, taskId: laneId },
                unstarted,
                attempt,
                confirmedTurnId,
                releaseReservation,
              ),
            );
          if (shownThread) {
            const shown = shownThread;
            const started = confirmedTurnId || turnMayRun ? new Set(ids) : new Set<string>();
            yield* Effect.try({
              try: () => this.#settleShownTaskMessages(shown, started),
              catch: (cause) => cause,
            }).pipe(
              Effect.catch((cause) =>
                Effect.sync(() =>
                  this.#hooks.emitError("delivery_reconciliation_pending", cause, delivery.recipientAgentId),
                ),
              ),
            );
          }
        }),
      ),
    );
  }, Effect.uninterruptible);

  relayHeldAnswers(deliveryId: string): Effect.Effect<void> {
    return this.#hooks.relayHeldAnswers(deliveryId);
  }

  #giveUpStart(deliveryId: string, agentId: string, temporary = false): Effect.Effect<void> {
    this.#replyRetry.forget(deliveryId);
    return this.#hooks.relayHeldAnswers(deliveryId, this.#answerFailedRequest(deliveryId, agentId, temporary));
  }

  withdrawLimitWaitNotes(deliveryId: string, agentId: string): Effect.Effect<void> {
    return this.#mailbox.withdrawLimitWaitNotes(deliveryId).pipe(
      Effect.match({
        onFailure: (failure) => this.#hooks.emitError("usage_limit_note_failed", failure.cause, agentId),
        onSuccess: (requesterIds) => {
          for (const requesterId of requesterIds) this.#mailboxSync.emitQueue(requesterId);
        },
      }),
    );
  }

  #answerFailedRequest(deliveryId: string, agentId: string, temporary = false): Effect.Effect<void> {
    return this.#mailbox
      .answerFailedRequest(
        deliveryId,
        (taskId) => this.#tasks.threadId(taskId) !== null,
        (id) => this.#store.list().some((agent) => agent.id === id),
        false,
        temporary,
      )
      .pipe(
        Effect.match({
          onFailure: (failure) => this.#hooks.emitError("failed_request_answer_failed", failure.cause, agentId),
          onSuccess: (requesterIds) => {
            for (const requesterId of requesterIds) {
              this.#mailboxSync.emitQueue(requesterId);
              this.scheduleDrain(requesterId);
            }
          },
        }),
      );
  }

  #mayRetryStart(context: DeliveryContext, error: unknown, laneId: string | null): boolean {
    const { delivery } = context;
    return (
      delivery.sender.kind === "routine" &&
      !this.#channels?.store.assignmentForDelivery(delivery.id) &&
      !this.#messaging?.ownsDelivery(delivery.id) &&
      !(error instanceof ProviderSignInError) &&
      classifyUserError(error) !== "auth" &&
      this.#onlyRoutineRunsQueued(delivery.recipientAgentId, laneId)
    );
  }

  #scheduleReplyRetry(delivery: DeliveryContext["delivery"], error?: unknown): boolean {
    const agent = this.#store.get(delivery.recipientAgentId);
    if (this.#hooks.isStopping() || !agent || !this.#mailbox.unreadReply(delivery.id)) return false;
    if (error instanceof ProviderSignInError || classifyUserError(error) === "auth") return false;
    return this.#replyRetry.schedule(delivery.id, agent.id, agent.provider);
  }

  retryRecentReplies(): void {
    const since = (ageMs: number) => new Date(Date.now() - ageMs).toISOString();
    for (const { delivery } of this.#mailbox.unreadRepliesSince(since(REPLY_RETRY_AFTER_RESTART_MS)))
      this.#scheduleReplyRetry(delivery);
    for (const { delivery } of this.#mailbox.unreadRepliesSince(since(REPLY_NOTE_AFTER_RESTART_MS)))
      if (!this.#replyRetry.tried(delivery.id))
        Effect.runFork(this.#giveUpStart(delivery.id, delivery.recipientAgentId));
  }

  readonly #retryReplyStart = Effect.fn("DrainScheduler.retryReplyStart")(
    function* (this: DrainScheduler, deliveryId: string, agentId: string, provider: AgentProvider) {
      if (this.#mailbox.unreadReply(deliveryId) && this.#store.providerOf(agentId) === provider)
        yield* this.#providers.refreshProvider(provider).pipe(Effect.ignore);
      if (this.#hooks.isStopping()) return;
      const reply = this.#mailbox.unreadReply(deliveryId);
      const agent = this.#store.get(agentId);
      const taskId = this.#mailbox.taskIdForDelivery(deliveryId);
      const threadId = taskId === null ? agent?.threadId : this.#tasks.threadId(taskId);
      if (!reply || !agent || !threadId || !this.#inCurrentChat(reply, threadId)) {
        yield* this.#giveUpStart(deliveryId, agentId);
        return;
      }
      const available = this.#providers
        .status()
        .providers?.some((row) => row.id === agent.provider && row.state === "available");
      const lane = this.#mailbox.laneIdForDelivery(deliveryId);
      const chatBusy =
        this.#mailbox.laneActive(agentId, lane) || this.#mailbox.laneQueuedIds(agentId, lane, true).length > 0;
      if (chatBusy || !available) {
        if (!this.#replyRetry.schedule(deliveryId, agentId, provider, chatBusy || !this.#providers.isReady()))
          yield* this.#giveUpStart(deliveryId, agentId);
        return;
      }
      yield* this.#mailbox.requeueUnreadReply(deliveryId);
      this.#mailboxSync.emitQueue(agentId);
      this.scheduleDrain(agentId);
    },
    Effect.catch((failure) =>
      Effect.sync(() => logger.warn("Could not try a teammate's reply again.", { error: failure.cause })),
    ),
  );

  #saveRepliesUnread(replies: readonly DeliveryContext[], unread: boolean): Effect.Effect<void> {
    if (replies.length === 0) return Effect.void;
    const ids = replies.map((reply) => reply.delivery.id);
    if (!unread) for (const id of ids) this.#replyRetry.forget(id);
    return this.#mailbox
      .setRepliesUnread(ids, unread)
      .pipe(
        Effect.catch((failure) =>
          Effect.sync(() =>
            logger.warn("Could not save which replies the agent did not read.", { error: failure.cause }),
          ),
        ),
      );
  }

  #keepsOwnRetry(replyId: string): boolean {
    return this.#replyRetry.tried(replyId) && this.#mailbox.answersHandedOnRequest(replyId);
  }

  #inCurrentChat({ delivery }: DeliveryContext, threadId: string): boolean {
    const database = this.#store.database;
    const inHistory = (acrossResets: boolean) => {
      try {
        database.readAgentHistory(delivery.recipientAgentId, threadId, {
          messageId: delivery.id,
          limit: 1,
          acrossResets,
        });
        return true;
      } catch {
        return false;
      }
    };
    return inHistory(false) || !(inHistory(true) || database.deletedConversationMessageIds(threadId).has(delivery.id));
  }

  #onlyRoutineRunsQueued(agentId: string, laneId: string | null): boolean {
    return this.#mailbox
      .laneQueuedIds(agentId, laneId)
      .every((id) => this.#mailbox.getDelivery(id)?.delivery.sender.kind === "routine");
  }

  providerResumed(provider: AgentProvider): void {
    this.#startRetry.providerResumed(provider);
  }

  forgetStartRetries(agentId: string): void {
    this.#startRetry.forgetAgent(agentId);
  }

  readonly #retryRoutineStart = Effect.fn("DrainScheduler.retryRoutineStart")(function* (
    this: DrainScheduler,
    deliveryId: string,
    agentId: string,
    provider: AgentProvider,
  ) {
    if (this.#hooks.isStopping()) return;
    if (this.#mailbox.getDelivery(deliveryId)?.delivery.status !== "queued") {
      this.#startRetry.forget(deliveryId);
      return;
    }
    const agent = this.#runAgent({ agentId, taskId: this.#mailbox.taskIdForDelivery(deliveryId) });
    if (!agent || agent.provider !== provider) {
      this.#startRetry.forget(deliveryId);
      this.scheduleDrain(agentId);
      return;
    }
    yield* this.#providers.refreshProvider(provider).pipe(Effect.ignore);
    const available = this.#providers
      .status()
      .providers?.some((row) => row.id === provider && row.state === "available");
    if (!available && this.#startRetry.schedule(deliveryId, agentId, provider, !this.#providers.isReady())) {
      this.#mailboxSync.emitQueue(agentId);
      return;
    }
    this.scheduleDrain(agentId);
  });

  #publicThreadId(context: DeliveryContext, agentThreadId: string | null | undefined): string | null | undefined {
    const id = context.delivery.id;
    const assignment = this.#channels?.store.assignmentForDelivery(id);
    return assignment
      ? this.#channels?.store.context(assignment.channelId, assignment.agentId).threadId
      : (this.#messaging?.threadForDelivery(id) ?? agentThreadId);
  }

  #nextRunsOnMainThread(agentId: string): boolean {
    const head = this.#mailbox.nextQueued(agentId, null);
    const agent = this.#store.get(agentId);
    if (!head || !agent || this.#runsInOwnSession(head)) return false;
    return this.#publicThreadId(head, agent.threadId) === agent.threadId;
  }

  #runsInOwnSession(context: DeliveryContext): boolean {
    const id = context.delivery.id;
    if (context.delivery.sender.kind !== "routine") return false;
    const taskId = this.#mailbox.taskIdForDelivery(id);
    if (taskId !== null) return this.#tasks.isRoutineThread(taskId);
    return !this.#channels?.store.assignmentForDelivery(id) && !this.#messaging?.ownsDelivery(id);
  }

  taskReport(context: DeliveryContext): TaskReportState | null {
    const { sender, recipientAgentId } = context.delivery;
    const ownTask = sender.kind === "agent" && sender.agentId === recipientAgentId;
    return ownTask && context.senderTaskId
      ? this.#tasks.taskReport(context.senderTaskId, context.delivery.messageId)
      : null;
  }

  taskReportWaiting(context: DeliveryContext): string[] {
    const { sender, recipientAgentId, messageId } = context.delivery;
    if (!context.senderTaskId || sender.kind !== "agent" || sender.agentId !== recipientAgentId) return [];
    if (
      this.#mailbox.taskBusy(recipientAgentId, context.senderTaskId) ||
      this.#mailbox.taskRunsInProvider(recipientAgentId, context.senderTaskId) ||
      this.#mailbox.taskAwaitsTeammate(recipientAgentId, context.senderTaskId)
    )
      return [];
    return [
      ...new Set(
        this.#mailbox
          .heldRequestIdsOf(messageId)
          .filter(
            (requestId) =>
              !this.#mailbox.hasResultFrom(recipientAgentId, requestId) &&
              !this.#mailbox.heldByTask(recipientAgentId, requestId, new Set([context.senderTaskId ?? ""])),
          )
          .flatMap((requestId) => this.#mailbox.requestSenderAgentId(requestId) ?? []),
      ),
    ];
  }

  answeredRoutine(delivery: DeliveryContext["delivery"]): AnsweredRoutine | null {
    if (delivery.sender.kind !== "agent") return null;
    const run = this.#mailbox.routineDeliveryOfAnswer(delivery);
    if (run?.delivery.sender.kind !== "routine" || !this.#runsInOwnSession(run)) return null;
    return { routineName: run.delivery.sender.routineName, task: run.delivery.text };
  }

  readonly #settleUnstarted = Effect.fn("DrainScheduler.settleUnstarted")(
    function* (
      this: DrainScheduler,
      agentId: string,
      deliveryIds: readonly string[],
      releaseReservation: () => void,
      transientRoutineId: string | null,
      resumed: boolean,
    ) {
      if (this.#hooks.isStopping()) return;
      let settled = false;
      for (const id of deliveryIds) {
        const current = this.#mailbox.getDelivery(id)?.delivery;
        if (current?.status !== "starting" || current.turnId) continue;
        yield* this.#mailbox
          .markTerminal(id, "interrupted", sourceText("error.backend.turnNotStarted"))
          .pipe(toDeliveryStartFailed);
        if (this.#channels?.store.assignmentForDelivery(id))
          yield* this.#channels.deliveryFailed(id, this.#taskStartFailedText(agentId)).pipe(toDeliveryStartFailed);
        this.#messaging?.deliverySettled(id, "interrupted");
        settled = true;
      }
      if (!settled) return;
      if (transientRoutineId) yield* this.#threads.closeRoutineThread(transientRoutineId);
      releaseReservation();
      this.#mailboxSync.emitQueue(agentId);
      if (!resumed)
        this.#hooks.emitError("delivery_start_unconfirmed", sourceText("error.backend.turnStartAbandoned"), agentId);
      this.scheduleDrain(agentId);
    },
    Effect.catch((failure) => Effect.sync(() => this.#hooks.emitError("delivery_start_unconfirmed", failure.cause))),
  );

  readonly #providerReturns = Effect.fn("DrainScheduler.providerReturns")(function* (this: DrainScheduler) {
    while (this.#providers.isRestarting() && !this.#hooks.isStopping()) yield* Effect.sleep(PROVIDER_RESTART_POLL_MS);
    return this.#hooks.isStopping() || !this.#providers.isBlocked();
  });

  startInProgress(deliveryId: string): boolean {
    const attempt = this.#startAttempts.get(deliveryId);
    return attempt !== undefined && !attempt.ended && this.#stillUnstarted(deliveryId, attempt);
  }

  #pushStartingMessages(
    snapshot: ConversationSnapshot,
    batch: readonly DeliveryContext[],
    channelDelivery: boolean,
  ): string[] {
    const pushed: string[] = [];
    for (const { delivery: item, senderTaskId } of batch) {
      if (snapshot.messages.some((message) => message.id === item.id)) continue;
      pushed.push(item.id);
      snapshot.messages.push({
        id: item.id,
        author: item.sender.kind === "agent" ? "agent" : "user",
        source: item.sender.kind === "agent" ? "agent" : item.sender.kind === "routine" ? "routine" : "user",
        ...(item.sender.kind === "agent" ? { senderAgentId: item.sender.agentId } : {}),
        replyToMessageId: item.replyToMessageId,
        attachments: item.attachments,
        delivery: { id: item.id, status: "starting", position: null },
        text: item.text,
        createdAt: this.#mailbox.getDelivery(item.id)?.shownAt ?? item.createdAt,
        status: "completed",
        ...(item.sender.kind === "agent"
          ? {
              itemType: AGENT_EXCHANGE_ITEM_TYPE,
              exchange: incomingAgentExchange(item, item.sender.agentId, senderTaskId),
            }
          : this.#mailbox.isHiddenTriggerDelivery(item.id)
            ? { itemType: AGENT_WELCOME_ITEM_TYPE }
            : channelDelivery && this.#channels?.resumesAfterSubtasks(item.id)
              ? { itemType: CHANNEL_RESUME_ITEM_TYPE }
              : {}),
        ...(item.sender.kind === "routine"
          ? {
              itemType: "routine",
              routine: {
                routineId: item.sender.routineId,
                runId: item.sender.runId,
                name: item.sender.routineName,
                scheduledFor: item.sender.scheduledFor,
              },
            }
          : {}),
      });
    }
    return pushed;
  }

  #showStartingTaskMessages(
    agentId: string,
    taskId: string | null,
    batch: readonly DeliveryContext[],
    channelDelivery: boolean,
  ): ShownTaskMessages | null {
    const taskThreadId = taskId === null ? null : this.#tasks.threadId(taskId);
    if (!taskThreadId) return null;
    this.#conversation.registerTaskThread(agentId, taskThreadId);
    if (!this.#conversation.isExecutionThread(taskThreadId)) return null;
    const snapshot = this.#conversation.ensureSnapshot(agentId, taskThreadId);
    if (snapshot.activeTurnId) return null;
    const deliveryIds = this.#pushStartingMessages(snapshot, batch, channelDelivery);
    if (deliveryIds.length === 0) return null;
    this.#conversation.emitConversation(snapshot);
    return { agentId, threadId: taskThreadId, deliveryIds };
  }

  #settleShownTaskMessages(shown: ShownTaskMessages, started: ReadonlySet<string>): void {
    const settled = shown.deliveryIds.filter((deliveryId) => !started.has(deliveryId));
    if (settled.length === 0 || !this.#conversation.isExecutionThread(shown.threadId)) return;
    const snapshot = this.#conversation.ensureSnapshot(shown.agentId, shown.threadId);
    for (const deliveryId of settled) {
      const status = this.#mailbox.getDelivery(deliveryId)?.delivery.status;
      const index = snapshot.messages.findIndex((message) => message.id === deliveryId);
      if (index < 0) continue;
      if (status === undefined || status === "queued") snapshot.messages.splice(index, 1);
      else this.#mailboxSync.syncDeliveryMessage(snapshot, deliveryId);
    }
    this.#conversation.emitConversation(snapshot);
  }

  readonly keepStoppedMessages = Effect.fn("DrainScheduler.keepStoppedMessages")(function* (
    this: DrainScheduler,
    task: { agentId: string; threadId: string },
    waiting: readonly DeliveryContext[],
  ): Effect.fn.Return<void, StoredStateFailure> {
    const { agentId, threadId } = task;
    const last = waiting.at(-1);
    if (!last) return;
    this.#conversation.registerTaskThread(agentId, threadId);
    const shown = this.#conversation.ensureSnapshot(agentId, threadId);
    const deliveryIds = this.#pushStartingMessages(shown, waiting, false);
    this.#conversation.emitConversation(shown);
    yield* Effect.forEach(
      waiting,
      ({ delivery }) =>
        this.#mailbox
          .stopQueued(agentId, delivery.id)
          .pipe(Effect.andThen(this.withdrawLimitWaitNotes(delivery.id, agentId))),
      { discard: true },
    ).pipe(
      Effect.tapError(() =>
        Effect.sync(() => this.#settleShownTaskMessages({ agentId, threadId, deliveryIds }, new Set())),
      ),
    );
    const snapshot = this.#conversation.ensureSnapshot(agentId, threadId);
    for (const { delivery } of waiting) {
      this.#mailboxSync.syncDeliveryMessage(snapshot, delivery.id);
      const message = snapshot.messages.find(({ id }) => id === delivery.id);
      const senderMember = this.#mailbox.senderMember(delivery.messageId);
      if (message && senderMember) message.senderMember = structuredClone(senderMember);
    }
    const { turnId: _turnId, ...notice } = turnStoppedNotice(last.delivery.id);
    snapshot.messages.push(notice);
    this.#conversation.emitConversation(snapshot);
    this.#mailboxSync.emitQueue(agentId);
    this.scheduleDrain(agentId);
  }, Effect.uninterruptible).bind(this);

  #stillUnstarted(deliveryId: string, attempt: StartAttempt): boolean {
    const current = this.#mailbox.getDelivery(deliveryId)?.delivery;
    return (
      current?.status === "starting" &&
      !current.turnId &&
      !this.#unconfirmedStarts.has(deliveryId) &&
      this.#startAttempts.get(deliveryId) === attempt
    );
  }

  #forgetStartAttempt(deliveryIds: readonly string[], attempt: StartAttempt): void {
    for (const id of deliveryIds) if (this.#startAttempts.get(id) === attempt) this.#startAttempts.delete(id);
  }

  #startMayStillConfirm(lane: Lane): boolean {
    const turnId = this.#activeTurnId(lane);
    return (
      this.#drainingLanes.has(laneKey(lane)) ||
      !this.#providers.isReady() ||
      Boolean(turnId && this.#hooks.turnRunning(turnId))
    );
  }

  readonly #settleStalledStart = Effect.fn("DrainScheduler.settleStalledStart")(function* (
    this: DrainScheduler,
    lane: Lane,
    deliveryIds: readonly string[],
    attempt: StartAttempt,
    confirmedTurnId: string | null,
    releaseReservation: () => void,
  ) {
    let wait = Math.max(0, attempt.startedAt + TURN_START_GRACE_MS - Date.now());
    while (true) {
      yield* Effect.sleep(wait);
      if (this.#hooks.isStopping()) return;
      const stalled = deliveryIds.filter((id) => this.#stillUnstarted(id, attempt));
      if (stalled.length === 0) break;
      const confirmedTurnRuns = confirmedTurnId !== null && this.#hooks.turnRunning(confirmedTurnId);
      if (!confirmedTurnRuns && !this.#startMayStillConfirm(lane)) {
        if (confirmedTurnId === null)
          yield* this.#settleUnstarted(lane.agentId, stalled, releaseReservation, null, false);
        else yield* this.#settleEndedConfirmedStart(lane.agentId, stalled, releaseReservation);
        this.#settleStaleTurn(lane);
        break;
      }
      wait = TURN_START_GRACE_MS;
    }
    this.#forgetStartAttempt(deliveryIds, attempt);
  });

  readonly #settleEndedConfirmedStart = Effect.fn("DrainScheduler.settleEndedConfirmedStart")(
    function* (this: DrainScheduler, agentId: string, deliveryIds: readonly string[], releaseReservation: () => void) {
      for (const id of deliveryIds) {
        yield* this.#mailbox.markTerminal(id, "interrupted", null).pipe(toDeliveryStartFailed);
        if (this.#channels?.store.assignmentForDelivery(id))
          yield* this.#channels.deliveryFailed(id, this.#taskTurnEndedText(agentId)).pipe(toDeliveryStartFailed);
        this.#messaging?.deliverySettled(id, "interrupted");
      }
      releaseReservation();
      this.#mailboxSync.emitQueue(agentId);
      this.scheduleDrain(agentId);
    },
    Effect.catch((failure) =>
      Effect.sync(() => this.#hooks.emitError("delivery_reconciliation_pending", failure.cause)),
    ),
  );

  settleUnconfirmedStart(deliveryId: string): Effect.Effect<void> {
    const settleNow = this.#unconfirmedStarts.get(deliveryId);
    return settleNow ? Effect.asVoid(Deferred.succeed(settleNow, undefined)) : Effect.void;
  }

  modelForTurn(agentId: string, turnId: string): string | null {
    return this.#turnRun(agentId, turnId)?.model ?? null;
  }

  taskForTurn(agentId: string, turnId: string): string | null {
    for (const [key, running] of this.#turnModels) {
      const lane = laneOf(key);
      if (running.turnId === turnId && lane.agentId === agentId) return laneTaskId(lane);
    }
    return null;
  }

  runsTurnOn(agentId: string, provider: AgentProvider): boolean {
    return [...this.#turnModels].some(
      ([key, running]) =>
        laneOf(key).agentId === agentId && running.run.provider === provider && this.#hooks.turnRunning(running.turnId),
    );
  }

  runsOwnModel(agentId: string, taskId: string): boolean {
    return this.#ownRun({ agentId, taskId }) !== null;
  }

  runsTurnOnAccount(provider: AgentProvider, accountId: string): boolean {
    return [...this.#turnModels.values()].some(
      ({ run, turnId }) => run.provider === provider && run.accountId === accountId && this.#hooks.turnRunning(turnId),
    );
  }

  accountForTurn(agentId: string, turnId: string): RunAccount | undefined {
    return this.#turnRun(agentId, turnId)?.run;
  }

  #turnRun(agentId: string, turnId: string) {
    for (const [key, running] of this.#turnModels)
      if (running.turnId === turnId && laneOf(key).agentId === agentId) return running;
    return undefined;
  }

  hasStartingDeliveries(provider: AgentProvider): boolean {
    return this.startingAgentIds(provider).length > 0;
  }

  startingAgentIds(provider: AgentProvider): readonly string[] {
    return this.#startingAgents.get(provider) ?? [];
  }

  #taskStartFailedText(agentId: string): string {
    const agent = this.#store.get(agentId);
    return agent
      ? sourceText("error.provider.taskStartFailed", { provider: agentProviderName(agent.provider) })
      : sourceText("error.backend.turnNotStarted");
  }

  #plainStartFailure(agentId: string, text: string): string {
    const keys = matchingSourceKeys(text);
    const provider = this.#store.providerOf(agentId);
    if (provider && keys.includes("error.provider.serviceUnreachable"))
      return sourceText("error.provider.serviceUnreachableTryAgain", { provider: agentProviderName(provider) });
    return keys.length > 0 && !keys.some((key) => RETRY_PROMISE_KEYS.has(key))
      ? redactText(text)
      : this.#taskStartFailedText(agentId);
  }

  #taskTurnEndedText(agentId: string): string {
    const agent = this.#store.get(agentId);
    return agent
      ? sourceText("error.provider.taskTurnEnded", { provider: agentProviderName(agent.provider) })
      : sourceText("error.backend.turnNotStarted");
  }

  #startReason(recipient: AgentSummary | undefined, error: unknown): string | null {
    if (isCodexThreadInUse(error)) return sourceText("error.provider.codexThreadInUse");
    if (isCodexManagedPolicyRefusal(error)) return sourceText("error.provider.codexManagedPolicyRefused");
    if (isCodexHistoryLocked(error)) return sourceText("error.provider.codexHistoryBusy");
    if (!recipient || !(error instanceof Error)) return null;
    if (
      error instanceof ProviderSignInUnreachableError ||
      error instanceof WindowsBlockedStartError ||
      error instanceof ProcessLimitStartError
    )
      return error.message;
    const provider = recipient.provider;
    const statusText =
      this.#providers.status().providers?.find((status) => status.id === provider)?.message === error.message;
    if (statusText && matchingSourceKeys(error.message).some((key) => PROVIDER_MISSING_KEYS.has(key)))
      return error.message;
    const signInText = error instanceof ProviderSignInError || (this.#providers.signInRequired(provider) && statusText);
    if (signInText && isFixedSourceText(error.message)) return error.message;
    if (signInText && isPoolSignInText(error.message)) return this.#hooks.redactMcp(error.message);
    if (signInText || classifyUserError(error) === "auth")
      return sourceText("error.provider.signInExpired", { provider: agentProviderName(provider) });
    return null;
  }

  #waitsForSignIn(delivery: DeliveryContext["delivery"] | undefined): boolean {
    if (!delivery) return true;
    return !(this.#channels?.store.assignmentForDelivery(delivery.id) || this.#messaging?.ownsDelivery(delivery.id));
  }

  #deliveryProviders(lane: Lane): AgentProvider[] {
    const agent = this.#runAgent(lane);
    return agent ? [agent.provider] : [...AGENT_PROVIDERS];
  }

  #serviceTier(agent: AgentSummary, provider: ServiceTierProvider): { serviceTier?: string | null } {
    return serviceTier(agent, provider, [
      ...this.#providers.accountModels(provider, agent.providerAccountId),
      ...this.#providers.listModels(),
    ]);
  }
}

class ReminderCancelled extends Schema.TaggedError<ReminderCancelled>()("ReminderCancelled", {}) {}

export class DeliveryStartFailed extends Schema.TaggedError<DeliveryStartFailed>()("DeliveryStartFailed", {
  cause: Schema.Defect(),
}) {}

const { sync: drainStep, rewrap: toDeliveryStartFailed } = causeHelpers(DeliveryStartFailed);

type ServiceTierProvider = "codex" | "claude" | "openrouter";

function serviceTier(
  agent: Pick<AgentSummary, "fastMode" | "ultrafast" | "model">,
  provider: ServiceTierProvider,
  models: readonly AgentModelOption[],
): { serviceTier?: string | null } {
  if (agent.fastMode === false) return { serviceTier: null };
  const model = models.find((candidate) => candidate.provider === provider && candidate.id === agent.model);
  if (!model) return provider === "openrouter" ? { serviceTier: null } : {};
  if (agent.fastMode === undefined)
    return provider === "openrouter" || (provider === "codex" && model.fastServiceTier) ? { serviceTier: null } : {};
  if (agent.ultrafast) return { serviceTier: model.ultrafastServiceTier ?? model.fastServiceTier ?? null };
  return { serviceTier: model.fastServiceTier ?? null };
}

function routineTaskOnce(
  routine: AnsweredRoutine | null,
  delivery: DeliveryContext["delivery"],
  sentRequestIds: Set<string>,
): AnsweredRoutine | null {
  const fromTeammate = delivery.sender.kind === "agent" && delivery.sender.agentId !== delivery.recipientAgentId;
  if (!routine || (delivery.replyToMessageId && !fromTeammate)) return routine;
  const requestId = delivery.replyToMessageId ?? `task-report:${routine.task}`;
  if (sentRequestIds.has(requestId)) return { ...routine, task: null };
  sentRequestIds.add(requestId);
  return routine;
}

function withoutFirst(ids: readonly string[], id: string): string[] {
  const index = ids.indexOf(id);
  return index < 0 ? [...ids] : [...ids.slice(0, index), ...ids.slice(index + 1)];
}
