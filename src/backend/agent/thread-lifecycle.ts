import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { agentProviderName } from "@openbot/contracts/agent-providers";
import { isGameStudioProfile } from "@openbot/contracts/game-studio";
import {
  AGENT_INSTRUCTION_FILE_NAMES,
  type AgentInstructionFileName,
  type AgentSummary,
  agentAutomationAllowed,
  agentComputerUseEnabled,
  agentExternalMemory,
  agentMemoryChoice,
  agentOpenBotMemoryActive,
  agentProviderDescriptor,
  agentQuickAcknowledgementEnabled,
  COMPUTER_USE_MCP_SERVER_ID,
  DEFAULT_RESPONSE_STYLE,
  EMPTY_HOST_SHARED_INSTRUCTIONS,
  GITHUB_CONNECTOR_MCP_SERVER_ID,
  type HostSharedInstructions,
  type McpServerConfig,
  type ResponseStyle,
  type RoutineRun,
  workspaceAccessEnforced,
} from "@openbot/contracts/ipc";
import { type DynamicRecord, isBoolean, isDynamicRecord } from "@openbot/contracts/runtime-values";
import { isFixedSourceText, sourceText } from "@openbot/i18n/source";
import { createOpenBotLogger, redactText } from "@openbot/logging";
import { Clock, Deferred, Effect, Result, Schema, Semaphore } from "effect";
import { shownFailureDetail } from "../acp-flavor";
import { type AgentClient, type AgentProvider, ProviderStoppedError, type ThreadMcpTools } from "../agent-client";
import type { AgentStore } from "../agent-store";
import {
  codexCompactsInBackground,
  codexTakesDynamicSubagentTools,
  codexTakesMcpMixedOutput,
  codexTakesMcpToolListChanged,
} from "../cli";
import { CODEX_COMMAND_WAIT_MS, codexSupportsNativeWait } from "../codex-command-waits";
import type { ProviderSession } from "../database/provider-sessions";
import { providerCheckTimeoutMs } from "../disk-restore";
import { causeHelpers } from "../effect-boundary";
import {
  type HomeSkill,
  listHomeSkills,
  MAX_SESSION_HOME_SKILLS,
  skillFolderNames,
  userSkillFolderNames,
} from "../home-skills";
import type { MailboxStore } from "../mailbox-store";
import type { McpOperationError } from "../mcp-effects";
import { MCP_PROBE_TOOL_NAME_LENGTH } from "../mcp-probe";
import {
  agentMcpServers,
  type CodexDisabledMcpServer,
  type CodexMcpServer,
  type CodexOwnServers,
  type CodexOwnTransports,
  codexDirectMcpNamespaces,
  codexDisabledServers,
  codexMcpServerKey,
  codexMcpServers,
  codexThreadMcpServers,
  type McpEndpointSource,
  type McpReconnectSource,
  type McpServerDrop,
  type McpServerSource,
  type McpToolRuntimeSource,
  type McpToolRuntimes,
  mcpFingerprintValues,
  openCodeMcpServers,
  providerMcpServerName,
  searchableMcpServers,
  toMcpShapeFailed,
  usableMcpServers,
} from "../mcp-provider-shapes";
import { decodeRecordResponse, decodeThreadResponse, getRecord, getString, type ResponseDecoder } from "../protocol";
import type { AgentEnvironmentSource } from "../provider-drivers";
import { TimeoutError, withTimeout } from "../with-timeout";
import { isHiggsfieldServer } from "../workflows/higgsfield-media";
import type { AgentMemories } from "./agent-memories";
import { CodexApprovalsReviewers } from "./codex-approvals-reviewer";
import { CodexArchiveRetries } from "./codex-archive-retries";
import { readCodexMcpConfig } from "./codex-mcp-config";
import { type CodexModelRoute, codexThreadUsesCurrentProvider, readCodexModelRoute } from "./codex-model-source";
import { type CodexPromptSettings, codexPromptSettings } from "./codex-prompt-settings";
import { type CodexWindowsSandboxConfig, codexWindowsSandboxConfig } from "./codex-windows-sandbox";
import type { ContextCompaction } from "./context-compaction";
import type { ConversationRuntime } from "./conversation-runtime";
import { agentNamesById, stoppedBeforeStart } from "./delivery-content";
import {
  developerInstructionParts,
  memoryContext,
  REPLACES_START_CONTEXT,
  type SectionTeammates,
  type VaultContents,
} from "./developer-instructions";
import {
  appendRoutineDigest,
  hasEarlierChat,
  readHandoffHistory,
  renderProviderHandoff,
  renderRoutineHandoff,
  renderRoutineHistory,
  unsentHandoff,
} from "./handoff-history";
import { decodeCapturedSteps, readCapturedSteps } from "./handoff-tool-steps";
import { mcpFallbackRunsServer, mcpToolCallFallback } from "./mcp-tools";
import type { MissingChatTools } from "./missing-chat-tools";
import { isProviderTimeout } from "./provider-status";
import { newestFiles, REFUSED_SOUND_NOTE, refusedFilesNote } from "./refused-files";
import { sessionSettingsIdentity } from "./session-settings";
import type { SkillInstallSource } from "./skill-learning";
import {
  isSmallPaymentSessionEligible,
  type SmallPaymentPolicyRuntimeSnapshot,
  smallPaymentInstructionSection,
} from "./small-payment-policy";
import {
  isArchivedThreadError,
  isCodexHistoryLocked,
  isCodexThreadInUse,
  isMissingProviderSessionError,
  runsOnPiClient,
} from "./thread-items";
import { toolCatalogNames, visibleDynamicTools } from "./tool-catalog";
import {
  AGENT_INSTRUCTIONS_FILE_BYTES,
  missingInstructionFileNames,
  type PromptInstructionsFile,
  promptInstructionsFile,
} from "./workspace-instructions";
import {
  agentWriteAreas,
  type CodexApprovalPolicy,
  type CodexSandboxConfig,
  checkAgentFolders,
  codexApprovalPolicy,
  codexSandboxConfig,
  codexSandboxMode,
  existingAgentFolders,
  providerWorkspace,
  refusedAgentFolders,
  unwritableAgentFolders,
  withFoldersOfChannel,
  workspaceExcludedFolders,
} from "./workspace-sandbox";

const logger = createOpenBotLogger("thread-lifecycle");

const CODEX_MCP_ADAPTER_VERSION = 10;

const NO_CODEX_OWN_SERVERS: CodexOwnServers = { disabled: {}, transports: {}, read: null };

const RUNTIME_RELOADED_ON_RESUME: ReadonlySet<AgentProvider> = new Set(["claude"]);

function hasComputerUse(mcpServers: readonly McpServerConfig[]): boolean {
  return mcpServers.some((config) => config.id === COMPUTER_USE_MCP_SERVER_ID);
}

export type RuntimeRefreshTiming = "now" | "after-background-work";

interface PendingRuntimeRefresh {
  readonly since: number;
  readonly earlierSince: ReadonlyMap<string, number>;
  readonly sessions: Map<string, ProviderSession>;
  readonly keepsSessions: boolean;
  readonly replacedThreads: ReadonlySet<string>;
  readonly lock: Semaphore.Semaphore;
}

type ProviderSessionStartReason =
  | "configuration-change"
  | "held-session"
  | "missing-session"
  | "retired-session"
  | "provider-switch"
  | "new-session";

const SESSION_START_LIMIT = 256;

export type SessionStart = "loaded" | "reopened" | "resumed" | "routine-session" | ProviderSessionStartReason;

type CodexToolApprovals = Array<[string, DynamicRecord]>;
const SESSION_NAME_PREFIX = "OpenBot · ";

const AS_STARTED = "start";
const CHANGED_SINCE_START = "changed";
const SESSION_TEXTS = 2;

interface InstructionsFileInPrompt {
  fileName: PromptInstructionsFile["fileName"];
  found: PromptInstructionsFile | null;
  file: PromptInstructionsFile | null;
  hiddenFromCli: AgentInstructionFileName[];
}

const CODEX_TOOLS_CONFIG = {
  update_plan: { enabled: true },
  experimental_request_user_input: { enabled: false },
} as const;

const CODEX_ASYNC_COMPACT_THRESHOLD_PERCENT = 85;

export const CODEX_FEATURES_CONFIG = {
  "features.goals": false,
  "features.request_permissions_tool": false,
  "features.multi_agent_v2_dynamic_tools": true,
  "features.mcp_tool_list_changed": true,
  "features.async_compaction.enabled": true,
  "features.async_compaction.model_async_compact_threshold_percent": CODEX_ASYNC_COMPACT_THRESHOLD_PERCENT,
} as const;

const CODEX_MCP_MIXED_OUTPUT_CONFIG = { "features.mcp_direct_call_mixed_output": true } as const;

const CODEX_CELL_WAIT_MS = CODEX_COMMAND_WAIT_MS + 2 * 60_000;

export function codexFeaturesConfig(cliVersion: string | undefined) {
  if (codexSupportsNativeWait(cliVersion))
    return {
      ...CODEX_FEATURES_CONFIG,
      ...(cliVersion !== undefined && codexTakesMcpMixedOutput(cliVersion) ? CODEX_MCP_MIXED_OUTPUT_CONFIG : {}),
      background_terminal_max_timeout: CODEX_COMMAND_WAIT_MS,
      "features.code_mode.default_exec_yield_time_ms": CODEX_CELL_WAIT_MS,
    };
  if (cliVersion === undefined || codexCompactsInBackground(cliVersion)) return CODEX_FEATURES_CONFIG;
  const {
    "features.async_compaction.enabled": _untestedBeforeCodex174,
    "features.async_compaction.model_async_compact_threshold_percent": _thresholdBeforeCodex174,
    ...featuresBeforeCodex174
  } = CODEX_FEATURES_CONFIG;
  if (codexTakesMcpToolListChanged(cliVersion)) return featuresBeforeCodex174;
  const { "features.mcp_tool_list_changed": _unknownBeforeCodex164, ...featuresBeforeCodex164 } =
    featuresBeforeCodex174;
  if (codexTakesDynamicSubagentTools(cliVersion)) return featuresBeforeCodex164;
  const { "features.multi_agent_v2_dynamic_tools": _unknownBeforeCodex162, ...knownFeatures } = featuresBeforeCodex164;
  return knownFeatures;
}

type CodexThreadFeatures = Omit<
  ReturnType<typeof codexFeaturesConfig>,
  "features.async_compaction.enabled" | "features.async_compaction.model_async_compact_threshold_percent"
> & {
  "features.async_compaction.enabled"?: true;
  "features.async_compaction.model_async_compact_threshold_percent"?: number;
  "features.async_compaction"?: true;
};

function codexUserSwitchesBackgroundCompaction(read: DynamicRecord): boolean {
  const features = getRecord(getRecord(read, "config"), "features");
  return isBoolean(features?.async_compaction) || isBoolean(getRecord(features, "async_compaction")?.enabled);
}

function codexUserDisablesBackgroundCompaction(read: DynamicRecord): boolean {
  const features = getRecord(getRecord(read, "config"), "features");
  return features?.async_compaction === false || getRecord(features, "async_compaction")?.enabled === false;
}

function codexUserSetsAsyncCompactThreshold(read: DynamicRecord): boolean {
  const features = getRecord(getRecord(read, "config"), "features");
  const asyncCompaction = getRecord(features, "async_compaction");
  return isBoolean(features?.async_compaction) || asyncCompaction?.model_async_compact_threshold_percent !== undefined;
}

function codexThreadFeatures(cliVersion: string | undefined, read: DynamicRecord | null): CodexThreadFeatures {
  const features: CodexThreadFeatures = codexFeaturesConfig(cliVersion);
  const {
    "features.async_compaction.enabled": enabled,
    "features.async_compaction.model_async_compact_threshold_percent": threshold,
    ...otherFeatures
  } = features;
  if (!read) return enabled ? { ...otherFeatures, "features.async_compaction": enabled } : otherFeatures;
  const keepEnabled = enabled !== undefined && !codexUserSwitchesBackgroundCompaction(read);
  const keepThreshold =
    threshold !== undefined &&
    !codexUserDisablesBackgroundCompaction(read) &&
    !codexUserSetsAsyncCompactThreshold(read);
  return {
    ...otherFeatures,
    ...(keepEnabled ? { "features.async_compaction.enabled": enabled } : {}),
    ...(keepThreshold ? { "features.async_compaction.model_async_compact_threshold_percent": threshold } : {}),
  };
}

const CODEX_UNFIT_PLUGINS_OFF = {
  "plugins.computer-use@openai-bundled.enabled": false,
  "plugins.unified-computer-use@openai-bundled.enabled": false,
  "plugins.browser@openai-bundled.enabled": false,
  "plugins.browser@openai-curated-remote.enabled": false,
  "plugins.chrome@openai-bundled.enabled": false,
  "plugins.chrome-dev@openai-bundled.enabled": false,
  "plugins.chrome-internal@openai-bundled.enabled": false,
} as const;

const CODEX_HOSTED_WEB_SEARCH_OFF = { web_search: "disabled" } as const;

const CODEX_ROUTE_READ_TIMEOUT_MS = 5_000;
const CODEX_HISTORY_LOCK_WAIT_MS = 15_000;
const CODEX_HISTORY_LOCK_FIRST_RETRY_MS = 1_000;

function codexModelRoute(client: AgentClient): Effect.Effect<CodexModelRoute> {
  return readCodexModelRoute(client, providerCheckTimeoutMs(CODEX_ROUTE_READ_TIMEOUT_MS)).pipe(
    Effect.catch((failure) =>
      Effect.sync(() => {
        logger.warn("Codex did not give its model route. OpenBot keeps the Codex web search.", {
          message: failure instanceof Error ? failure.message : String(failure),
        });
        return { routesToOpenai: false, keepsHostedWebSearch: true };
      }),
    ),
  );
}

function codexKeepsModelProvider(client: AgentClient, sessionId: string): Effect.Effect<boolean> {
  return codexThreadUsesCurrentProvider(client, sessionId, providerCheckTimeoutMs(CODEX_ROUTE_READ_TIMEOUT_MS)).pipe(
    Effect.catch((failure) =>
      Effect.sync(() => {
        logger.warn("Codex did not give the model provider of a session. OpenBot keeps the session.", {
          error: failure.cause,
        });
        return true;
      }),
    ),
  );
}

const CODEX_MCP_STARTUP_GRACE_MS = 10_000;
const CODEX_WAIT_FOR_MCP_STARTUP_MS = 0;

function waitingForMcpStartup(params: DynamicRecord): DynamicRecord {
  const config = params.config;
  return isDynamicRecord(config)
    ? { ...params, config: { ...config, mcp_optional_startup_grace_ms: CODEX_WAIT_FOR_MCP_STARTUP_MS } }
    : params;
}

const TOOL_REPAIR_RETRY_MS = { first: 60_000, max: 30 * 60_000 } as const;

export interface TestedMcpTools {
  toolCount: number;
  tools: readonly string[];
}

function repairKey(threadId: string, server: string): string {
  return JSON.stringify([threadId, server]);
}

function chatHasTestedTools(chat: readonly string[] | "loaded", tested: TestedMcpTools): boolean {
  if (chat === "loaded") return true;
  return chat.length === tested.toolCount && toolsMissingFrom(chat, tested.tools).length === 0;
}

function isMcpStart(chat: ThreadMcpTools): chat is "starting" | "retrying" | "failed" {
  return chat === "starting" || chat === "retrying" || chat === "failed";
}

function toolsMissingFrom(chat: readonly string[], tools: readonly string[]): string[] {
  const names = new Set(chat.map((name) => name.slice(0, MCP_PROBE_TOOL_NAME_LENGTH)));
  return tools.filter((name) => !names.has(name));
}

const CODEX_DIRECT_ONLY_NAMESPACES = [...visibleDynamicTools("codex").map((namespace) => namespace.name), "image_gen"];

const CAPTURE_READ_TIMEOUT_MS = 10_000;

export interface ThreadLifecycleHooks {
  isRoutineThread(threadId: string): boolean;
  threadAgent(agent: AgentSummary, threadId: string): AgentSummary;
  isArchivedThread(threadId: string): boolean;
  shortRoutineCache(agentId: string): boolean;
  logRecovery(agentId: string, provider: AgentProvider, outcome: "resumed" | "replaced"): void;
  logReleaseFailure(provider: AgentProvider, error: unknown): void;
  reportMcpDrops(provider: AgentProvider, drops: readonly McpServerDrop[]): void;
  recordCodexMcpKeys(client: AgentClient, keys: ReadonlyMap<string, string>): void;
  logHandoffReadFailure(provider: AgentProvider, error: unknown): void;
  endThreadWork(externalThreadId: string): void;
  endThreadContext(threadId: string): void;
}

export interface ThreadLifecycleOptions {
  store: AgentStore;
  mailbox: MailboxStore;
  conversation: ConversationRuntime;
  memories: AgentMemories;
  compaction: ContextCompaction;
  hooks: ThreadLifecycleHooks;
  mcpServers: McpServerSource;
  mcpToolRuntimes: McpToolRuntimeSource;
  mcpEndpoint: McpEndpointSource;
  mcpProxyFingerprint: (configs: readonly McpServerConfig[]) => Effect.Effect<string | null, McpOperationError>;
  mcpProxiedServerIds: (configs: readonly McpServerConfig[]) => readonly string[];
  mcpReconnect: McpReconnectSource;
  releaseMcpToolSessions: (externalThreadId: string) => Effect.Effect<void>;
  agentEnvironment?: AgentEnvironmentSource;
  codexCommandCertificates?: () => Readonly<{ SSL_CERT_FILE?: string }>;
  passwordVaultConnected: () => boolean;
  vaultItems: (agentId: string) => VaultContents;
  serverHost: boolean;
  godotGames: boolean;
  hostedStorageGb?: () => number | null;
  agentCursorDrawn?: boolean;
  computerUseOnWayland?: boolean;
  computerUseInputRefused?: () => boolean;
  computerUseForegroundInput?: boolean;
  responseStyle?: () => ResponseStyle;
  sharedInstructions?: () => HostSharedInstructions;
  memoryReview: () => boolean;
  skillRevision: () => boolean;
  sectionTeammates: (agentId: string) => SectionTeammates | null;
  channelForThread: (threadId: string) => string | null;
  mcpTaskThread: (threadId: string) => boolean;
  branchThread: (threadId: string) => boolean;
  importedHistory: (threadId: string) => boolean;
  smallPaymentPolicy?: () => SmallPaymentPolicyRuntimeSnapshot;
  asksFirst?: (agentId: string) => boolean;
}

export class ThreadLifecycle {
  readonly #sessionStarts = new Map<string, number>();
  readonly #store: AgentStore;
  readonly #mailbox: MailboxStore;
  readonly #conversation: ConversationRuntime;
  readonly #memories: AgentMemories;
  readonly #compaction: ContextCompaction;
  readonly #hooks: ThreadLifecycleHooks;
  readonly #mcpServers: McpServerSource;
  readonly #mcpToolRuntimes: McpToolRuntimeSource;
  readonly #mcpEndpoint: McpEndpointSource;
  readonly #mcpProxyFingerprint: (
    configs: readonly McpServerConfig[],
  ) => Effect.Effect<string | null, McpOperationError>;
  readonly #mcpProxiedServerIds: (configs: readonly McpServerConfig[]) => readonly string[];
  readonly #mcpReconnect: McpReconnectSource;
  readonly #releaseMcpToolSessions: (externalThreadId: string) => Effect.Effect<void>;
  readonly #agentEnvironment: (agentId: string) => Readonly<Record<string, string>>;
  readonly #codexCommandCertificates: () => Readonly<{ SSL_CERT_FILE?: string }>;
  readonly #passwordVaultConnected: () => boolean;
  readonly #vaultItems: (agentId: string) => VaultContents;
  readonly #serverHost: boolean;
  readonly #godotGames: boolean;
  readonly #hostedStorageGb: () => number | null;
  readonly #agentCursorDrawn: boolean;
  readonly #computerUseOnWayland: boolean;
  readonly #computerUseInputRefused: () => boolean;
  readonly #computerUseForegroundInput: boolean;
  readonly #responseStyle: () => ResponseStyle;
  readonly #sharedInstructions: () => HostSharedInstructions;
  readonly #smallPaymentPolicy: (() => SmallPaymentPolicyRuntimeSnapshot) | undefined;
  readonly #givenSmallPaymentFingerprint = new Map<string, string>();
  readonly #givenSmallPaymentActive = new Set<string>();
  readonly #everHadSmallPaymentPolicy = new Set<string>();
  readonly #driftedSmallPaymentSessions = new Map<string, string>();
  readonly #memoryReview: () => boolean;
  readonly #skillRevision: () => boolean;
  readonly #sectionTeammates: (agentId: string) => SectionTeammates | null;
  readonly #channelForThread: (threadId: string) => string | null;
  readonly #mcpTaskThread: (threadId: string) => boolean;
  readonly #branchThread: (threadId: string) => boolean;
  readonly #importedHistory: (threadId: string) => boolean;
  readonly #asksFirst: (agentId: string) => boolean;
  readonly #pendingHandoffs = new Map<string, string>();
  readonly #routineSources = new Map<string, { threadId: string; messageId: string }>();
  readonly #codexClientsWithoutNetwork = new WeakSet<AgentClient>();
  readonly #failedTurnImages = new Map<string, readonly string[]>();
  readonly #refusedFiles = new Map<string, readonly string[]>();
  readonly #refusedSounds = new Set<string>();
  readonly #givenTurnContext = new Map<string, string | null>();
  readonly #handoffWrites = Semaphore.makeUnsafe(1);
  readonly #archiveRetries: CodexArchiveRetries;
  readonly #approvalsReviewers = new CodexApprovalsReviewers();
  readonly #pendingRuntimeRefreshes = new Map<string, PendingRuntimeRefresh>();
  readonly #mcpRuntimeRefreshes = new Set<string>();
  readonly #threadRuntimeRefreshes = new Map<string, number>();
  readonly #sessionsWithoutComputerUse = new Set<string>();
  readonly #sessionsWithRetiredApps = new Set<string>();
  readonly #toolRepairs = new Map<string, { at: number; delay: number }>();
  readonly #promisedChatTools = new Map<
    string,
    { threadId: string; config: McpServerConfig; refreshes: number; tools: readonly string[]; inVain: boolean }
  >();
  readonly #failedMcpCalls = new Map<string, Map<string, "failed" | "server-tested">>();
  readonly #pendingStarts = new Map<string, number>();
  readonly #pendingMainStarts = new Map<string, number>();
  readonly #idleReleases = new Map<string, Deferred.Deferred<void>>();
  readonly #turnSessionStarts = new Map<string, SessionStart>();

  constructor(options: ThreadLifecycleOptions) {
    this.#store = options.store;
    this.#mailbox = options.mailbox;
    this.#conversation = options.conversation;
    this.#memories = options.memories;
    this.#compaction = options.compaction;
    this.#hooks = options.hooks;
    this.#archiveRetries = new CodexArchiveRetries({
      path: () => join(this.#store.database.userDataPath, "provider-archive-retries.json"),
      logFailure: (provider, error) => this.#hooks.logReleaseFailure(provider, error),
    });
    this.#mcpServers = options.mcpServers;
    this.#mcpToolRuntimes = options.mcpToolRuntimes;
    this.#mcpEndpoint = options.mcpEndpoint;
    this.#mcpProxyFingerprint = options.mcpProxyFingerprint;
    this.#mcpProxiedServerIds = options.mcpProxiedServerIds;
    this.#mcpReconnect = options.mcpReconnect;
    this.#releaseMcpToolSessions = options.releaseMcpToolSessions;
    this.#agentEnvironment = (agentId) => options.agentEnvironment?.(undefined, undefined, agentId) ?? {};
    this.#codexCommandCertificates = options.codexCommandCertificates ?? (() => ({}));
    this.#passwordVaultConnected = options.passwordVaultConnected;
    this.#vaultItems = options.vaultItems;
    this.#serverHost = options.serverHost;
    this.#godotGames = options.godotGames;
    this.#hostedStorageGb = options.hostedStorageGb ?? (() => null);
    this.#agentCursorDrawn = options.agentCursorDrawn ?? false;
    this.#computerUseOnWayland = options.computerUseOnWayland ?? false;
    this.#computerUseInputRefused = options.computerUseInputRefused ?? (() => false);
    this.#computerUseForegroundInput = options.computerUseForegroundInput ?? false;
    this.#responseStyle = options.responseStyle ?? (() => DEFAULT_RESPONSE_STYLE);
    this.#sharedInstructions = options.sharedInstructions ?? (() => EMPTY_HOST_SHARED_INSTRUCTIONS);
    this.#memoryReview = options.memoryReview;
    this.#skillRevision = options.skillRevision;
    this.#sectionTeammates = options.sectionTeammates;
    this.#channelForThread = options.channelForThread;
    this.#mcpTaskThread = options.mcpTaskThread;
    this.#branchThread = options.branchThread;
    this.#importedHistory = options.importedHistory;
    this.#smallPaymentPolicy = options.smallPaymentPolicy;
    this.#asksFirst = options.asksFirst ?? (() => false);
  }

  approvalPolicy(agent: Pick<AgentSummary, "id" | "access">): CodexApprovalPolicy {
    return codexApprovalPolicy(agent, this.#asksFirst(agent.id));
  }

  approvalsReviewer(client: AgentClient): string {
    return this.#approvalsReviewers.forClient(client);
  }

  #toolRuntimes(): McpToolRuntimes {
    return this.#mcpToolRuntimes();
  }

  runtimeRefreshPending(agentId: string): boolean {
    return this.#pendingRuntimeRefreshes.has(agentId);
  }

  runtimeRefreshPendingSince(agentId: string, threadId: string): number | null {
    const pending = this.#pendingRuntimeRefreshes.get(agentId);
    if (!pending?.sessions.has(threadId)) return null;
    return pending.earlierSince.get(threadId) ?? pending.since;
  }

  runtimeRefreshWaitsForBackground(agentId: string, threadId: string): Effect.Effect<boolean> {
    return this.#mcpRuntimeRefreshes.has(agentId) ? Effect.succeed(false) : this.runsBackgroundWorkIn([threadId]);
  }

  computerUseAwaitsRefresh(agentId: string, threadId: string, externalThreadId: string): boolean {
    return (
      !this.#mcpTaskThread(threadId) &&
      this.#sessionsWithoutComputerUse.has(externalThreadId) &&
      this.runtimeRefreshPendingSince(agentId, threadId) !== null
    );
  }

  #recordSessionComputerUse(externalThreadId: string, mcpServers: readonly McpServerConfig[]): void {
    if (hasComputerUse(mcpServers)) this.#sessionsWithoutComputerUse.delete(externalThreadId);
    else this.#sessionsWithoutComputerUse.add(externalThreadId);
  }

  noteMcpCall(externalThreadId: string, server: string, failed: boolean): void {
    const calls = this.#failedMcpCalls.get(externalThreadId) ?? new Map<string, "failed" | "server-tested">();
    if (failed) {
      if (!calls.has(server)) calls.set(server, "failed");
      this.#failedMcpCalls.set(externalThreadId, calls);
      return;
    }
    calls.delete(server);
    const agentId = this.#conversation.agentForThread(externalThreadId);
    if (agentId)
      this.#toolRepairs.delete(repairKey(this.#conversation.publicThreadId(agentId, externalThreadId), server));
  }

  forgetMcpCalls(externalThreadId: string): void {
    this.#failedMcpCalls.delete(externalThreadId);
  }

  readonly mcpCallsFailUntilRefresh = Effect.fn("ThreadLifecycle.mcpCallsFailUntilRefresh")(function* (
    this: ThreadLifecycle,
    agentId: string,
    threadId: string,
    config: McpServerConfig,
  ) {
    const agent = this.#store.list().find((candidate) => candidate.id === agentId);
    if (!agent) return false;
    const chat = this.#conversation
      .openAgentThreads(agentId)
      .find(([id]) => this.#failedMcpCalls.has(id) && this.#conversation.publicThreadId(agentId, id) === threadId);
    if (!chat) return false;
    const [externalThreadId, client] = chat;
    const key = yield* this.#sessionMcpServerKey(agent, client, this.#agentMcpServers(agent, threadId), config);
    const call = key === null ? undefined : this.#failedMcpCalls.get(externalThreadId)?.get(key);
    return (
      call === "server-tested" || (call === "failed" && this.runtimeRefreshPendingSince(agentId, threadId) !== null)
    );
  }).bind(this);

  readonly #sessionMcpServerKey = Effect.fn("ThreadLifecycle.sessionMcpServerKey")(function* (
    this: ThreadLifecycle,
    agent: AgentSummary,
    client: AgentClient,
    configs: readonly McpServerConfig[],
    config: McpServerConfig,
  ) {
    const own = yield* Effect.result(this.codexOwnServersEffect(client, configs, this.#toolRuntimes()));
    if (Result.isFailure(own)) return null;
    return (
      client.sessionMcpServerName?.(config, agent.workspacePath) ?? codexMcpServerKey(config, own.success.transports)
    );
  });

  #testedServersToReconnect(externalThreadId: string): string[] {
    const calls = [...(this.#failedMcpCalls.get(externalThreadId) ?? [])];
    return calls.flatMap(([server, call]) => (call === "server-tested" ? [server] : []));
  }

  readonly #reconnectTestedChats = Effect.fn("ThreadLifecycle.reconnectTestedChats")(function* (
    this: ThreadLifecycle,
    agent: AgentSummary,
    startingDeliveryIds: ReadonlySet<string>,
  ) {
    for (const [externalThreadId, client] of this.#conversation.openAgentThreads(agent.id)) {
      if (this.#testedServersToReconnect(externalThreadId).length === 0) continue;
      const threadId = this.#conversation.publicThreadId(agent.id, externalThreadId);
      const work = yield* Effect.result(client.archiveEndsWork?.(externalThreadId) ?? Effect.succeed(false));
      if (Result.isFailure(work) || work.success) continue;
      const servers = this.#testedServersToReconnect(externalThreadId);
      const session = this.#store.database.activeProviderSession(threadId, client.provider);
      if (servers.length === 0 || session?.externalSessionId !== externalThreadId) continue;
      if (this.#activeTurnOf(agent.id, threadId) || !this.#mayRefreshSessions(agent, startingDeliveryIds)) continue;
      for (const server of servers) this.#delayNextRepair(repairKey(threadId, server));
      logger.info("The last call of a chat to a tested MCP server failed. Its session starts again.", {
        agentId: agent.id,
      });
      yield* this.#refreshThreadRuntime(threadId);
    }
  });

  #repairWaits(key: string): boolean {
    const last = this.#toolRepairs.get(key);
    return last !== undefined && Date.now() < last.at;
  }

  #delayNextRepair(key: string): void {
    const last = this.#toolRepairs.get(key);
    const delay = last ? Math.min(last.delay * 2, TOOL_REPAIR_RETRY_MS.max) : TOOL_REPAIR_RETRY_MS.first;
    this.#toolRepairs.set(key, { at: Date.now() + delay, delay });
  }

  #requestRuntimeRefresh(agent: AgentSummary, change: "tools" | "tool-runtime" = "tools"): void {
    const sessions = new Map<string, ProviderSession>();
    const database = this.#store.database;
    for (const threadId of database.activeProviderSessionThreads(agent.id)) {
      const active =
        database.activeProviderSession(threadId, agent.provider) ??
        database.listProviderSessions(threadId).findLast((session) => session.state === "active");
      if (active) sessions.set(threadId, active);
    }
    const earlier = this.#pendingRuntimeRefreshes.get(agent.id);
    const earlierSince = new Map<string, number>();
    const replacedThreads = new Set<string>();
    for (const [threadId, session] of sessions) {
      const since = this.runtimeRefreshPendingSince(agent.id, threadId);
      if (since === null || earlier?.sessions.get(threadId)?.id !== session.id) continue;
      earlierSince.set(threadId, since);
      if (!keepsSession(earlier, threadId)) replacedThreads.add(threadId);
    }
    const lock = earlier?.lock ?? Semaphore.makeUnsafe(1);
    const keepsSessions = change === "tool-runtime" && (earlier !== undefined || !this.#settingResetWaits(agent));
    this.#pendingRuntimeRefreshes.set(agent.id, {
      since: performance.now(),
      earlierSince,
      sessions,
      keepsSessions,
      replacedThreads,
      lock,
    });
  }

  #settingResetWaits(agent: AgentSummary): boolean {
    const resets = this.#store.list().find((candidate) => candidate.id === agent.id)?.sessionSettingResets;
    return resets?.includes(sessionSettingsIdentity(agent)) === true;
  }

  threadRuntimeMarks(covers: (agentId: string) => boolean = () => true): Map<string, number> {
    return new Map(
      this.#store
        .list()
        .filter((agent) => covers(agent.id))
        .flatMap((agent) => this.#store.database.activeProviderSessionThreads(agent.id))
        .map((threadId) => [threadId, this.#threadRuntimeRefreshes.get(threadId) ?? 0]),
    );
  }

  threadRuntimeUnchanged(threadId: string, mark: number): boolean {
    return (
      (this.#threadRuntimeRefreshes.get(threadId) ?? 0) === mark &&
      this.#store.database.listProviderSessions(threadId).some((session) => session.state === "active")
    );
  }

  readonly refreshAgentRuntime = Effect.fn("ThreadLifecycle.refreshAgentRuntime")(function* (
    this: ThreadLifecycle,
    agentId: string,
    skillSource?: SkillInstallSource,
  ) {
    const agent = this.#store.list().find((candidate) => candidate.id === agentId);
    if (!agent) throw new Error(sourceText("error.agent.selectedGone"));
    if (skillSource === "automatic" && !RUNTIME_RELOADED_ON_RESUME.has(agent.provider)) {
      for (const [threadId] of this.#conversation.openAgentThreads(agentId)) {
        if (this.#givenTurnContext.has(threadId)) this.#givenTurnContext.set(threadId, null);
      }
      return;
    }
    this.#requestRuntimeRefresh(agent);
    yield* this.applyPendingRuntimeRefresh(agent);
  }, Effect.uninterruptible).bind(this);

  readonly refreshAllAgentRuntimes = Effect.fn("ThreadLifecycle.refreshAllAgentRuntimes")(function* (
    this: ThreadLifecycle,
    timing: RuntimeRefreshTiming,
    affected?: (agentId: string) => boolean,
  ) {
    for (const agent of this.#store.list()) {
      if (affected && !affected(agent.id)) continue;
      this.#requestRuntimeRefresh(agent);
      if (timing === "now") this.#mcpRuntimeRefreshes.add(agent.id);
      yield* this.applyPendingRuntimeRefresh(agent);
      if (timing === "now") this.#noteRetiredApps(agent.id);
    }
  }, Effect.uninterruptible).bind(this);

  #noteRetiredApps(agentId: string): void {
    for (const { externalSessionId } of this.#pendingRuntimeRefreshes.get(agentId)?.sessions.values() ?? [])
      this.#sessionsWithRetiredApps.add(externalSessionId);
  }

  holdsRetiredApp(externalThreadId: string): boolean {
    return this.#sessionsWithRetiredApps.has(externalThreadId);
  }

  readonly refreshAfterToolRuntimeReady = Effect.fn("ThreadLifecycle.refreshAfterToolRuntimeReady")(function* (
    this: ThreadLifecycle,
  ) {
    for (const agent of this.#store.list()) {
      this.#requestRuntimeRefresh(agent, "tool-runtime");
      yield* this.applyPendingRuntimeRefresh(agent);
    }
  }, Effect.uninterruptible).bind(this);

  readonly refreshChatsWithOtherTools = Effect.fn("ThreadLifecycle.refreshChatsWithOtherTools")(function* (
    this: ThreadLifecycle,
    config: McpServerConfig,
    tested: TestedMcpTools,
  ) {
    if (tested.toolCount === 0) return;
    const checks = this.#store
      .list()
      .flatMap((agent) =>
        this.#conversation
          .openAgentThreads(agent.id)
          .map(([externalThreadId, client]) =>
            this.#chatNeedsToolRepair(agent, client, externalThreadId, config, tested).pipe(
              Effect.map((needed) => (needed ? agent.id : null)),
            ),
          ),
      );
    const agentIds = new Set(yield* Effect.all(checks, { concurrency: "unbounded" }));
    for (const agentId of agentIds) {
      if (agentId === null) continue;
      logger.info("A chat has other MCP tools than the server test found. Its session starts again.", { agentId });
      yield* this.refreshAgentRuntime(agentId);
    }
  }).bind(this);

  readonly #chatNeedsToolRepair = Effect.fn("ThreadLifecycle.chatNeedsToolRepair")(function* (
    this: ThreadLifecycle,
    agent: AgentSummary,
    client: AgentClient,
    externalThreadId: string,
    config: McpServerConfig,
    tested: TestedMcpTools,
  ) {
    const threadId = this.#conversation.publicThreadId(agent.id, externalThreadId);
    const chat = yield* this.#chatMcpTools(agent, client, externalThreadId, config);
    if (chat === null || chat.tools === "off" || isMcpStart(chat.tools)) return false;
    const { serverKey, tools } = chat;
    const key = repairKey(threadId, config.id);
    if (tools !== "unreadable" && chatHasTestedTools(tools, tested)) {
      this.#toolRepairs.delete(key);
      const calls = this.#failedMcpCalls.get(externalThreadId);
      if (calls?.has(serverKey) && !this.#repairWaits(repairKey(threadId, serverKey)))
        calls.set(serverKey, "server-tested");
      return false;
    }
    if (this.#repairWaits(key)) return false;
    this.#delayNextRepair(key);
    return true;
  });

  readonly #chatMcpTools = Effect.fn("ThreadLifecycle.chatMcpTools")(function* (
    this: ThreadLifecycle,
    agent: AgentSummary,
    client: AgentClient,
    externalThreadId: string,
    config: McpServerConfig,
  ) {
    if (!client.threadMcpTools || this.#conversation.loadedClientFor(externalThreadId) !== client) return null;
    const threadId = this.#conversation.publicThreadId(agent.id, externalThreadId);
    const session = this.#store.database.activeProviderSession(threadId, client.provider);
    if (session?.externalSessionId !== externalThreadId) return null;
    const configs = this.#agentMcpServers(agent, threadId);
    if (!configs.some((row) => row.id === config.id)) return null;
    const serverKey = yield* this.#sessionMcpServerKey(agent, client, configs, config);
    if (serverKey === null) return null;
    const tools: ThreadMcpTools = yield* client.threadMcpTools(externalThreadId, serverKey);
    return tools === "pending" ? null : { serverKey, tools };
  });

  readonly missingChatTools = Effect.fn("ThreadLifecycle.missingChatTools")(function* (
    this: ThreadLifecycle,
    agentId: string,
    threadId: string,
    config: McpServerConfig,
    tested: TestedMcpTools,
  ): Effect.fn.Return<MissingChatTools | null> {
    const agent = this.#store.list().find((candidate) => candidate.id === agentId);
    const open = this.#conversation
      .openAgentThreads(agentId)
      .find(([externalThreadId]) => this.#conversation.publicThreadId(agentId, externalThreadId) === threadId);
    if (!agent || !open || tested.toolCount === 0) return null;
    const [externalThreadId, client] = open;
    const chat = (yield* this.#chatMcpTools(agent, client, externalThreadId, config))?.tools ?? null;
    if (chat === null || chat === "loaded" || chat === "unreadable") return null;
    if (chat === "off") return { state: "missing", tools: tested.tools, allTools: true };
    const tools = toolsMissingFrom(isMcpStart(chat) ? [] : chat, tested.tools);
    const key = repairKey(threadId, config.id);
    if (tools.length === 0) {
      this.#promisedChatTools.delete(key);
      return null;
    }
    const refreshes = this.#threadRuntimeRefreshes.get(threadId) ?? 0;
    const earlier = this.#promisedChatTools.get(key);
    const inVain =
      earlier !== undefined &&
      isDeepStrictEqual([earlier.config, earlier.tools], [config, tools]) &&
      (earlier.inVain || earlier.refreshes !== refreshes);
    const refreshPending = this.runtimeRefreshPendingSince(agentId, threadId) !== null;
    if (inVain || refreshPending) this.#promisedChatTools.set(key, { threadId, config, refreshes, tools, inVain });
    const allTools = tools.length === tested.tools.length;
    if (chat === "starting" || (chat === "retrying" && !inVain)) return { state: "starting", tools, allTools };
    return { state: refreshPending && !inVain ? "next_message" : "missing", tools, allTools };
  }).bind(this);

  readonly forgetKeptToolPromises = Effect.fn("ThreadLifecycle.forgetKeptToolPromises")(function* (
    this: ThreadLifecycle,
    agentId: string,
    externalThreadId: string,
  ) {
    const threadId = this.#conversation.publicThreadId(agentId, externalThreadId);
    const promises = [...this.#promisedChatTools].filter(([, promise]) => promise.threadId === threadId);
    const agent = this.#store.list().find((candidate) => candidate.id === agentId);
    const client = this.#conversation.loadedClientFor(externalThreadId);
    if (promises.length === 0 || !agent || !client) return;
    for (const [key, promise] of promises) {
      const chat = (yield* this.#chatMcpTools(agent, client, externalThreadId, promise.config))?.tools;
      const kept = chat === "loaded" || (Array.isArray(chat) && toolsMissingFrom(chat, promise.tools).length === 0);
      if (kept && this.#promisedChatTools.get(key) === promise) this.#promisedChatTools.delete(key);
    }
  }).bind(this);

  pendingHandoff(threadId: string): string | undefined {
    return this.#pendingHandoffs.get(threadId);
  }

  failedTurnImages(agentId: string, providerThreadId: string): string[] {
    const images = this.#failedTurnImages.get(this.#conversation.publicThreadId(agentId, providerThreadId)) ?? [];
    return images.filter((path) => existsSync(path));
  }

  forgetFailedTurnImages(agentId: string, providerThreadId: string): void {
    this.#failedTurnImages.delete(this.#conversation.publicThreadId(agentId, providerThreadId));
  }

  refusedInputNote(agentId: string, providerThreadId: string): string | null {
    const publicThreadId = this.#conversation.publicThreadId(agentId, providerThreadId);
    const provider = this.#conversation.loadedClientFor(providerThreadId)?.provider;
    if (provider === "codex") return this.#refusedSounds.has(publicThreadId) ? REFUSED_SOUND_NOTE : null;
    const files = this.#refusedFiles.get(publicThreadId);
    return files && provider === "antigravity" ? refusedFilesNote(files) : null;
  }

  keepRefusedSound(agentId: string, providerThreadId: string): void {
    this.#refusedSounds.add(this.#conversation.publicThreadId(agentId, providerThreadId));
  }

  forgetRefusedInput(agentId: string, providerThreadId: string): void {
    const publicThreadId = this.#conversation.publicThreadId(agentId, providerThreadId);
    this.#refusedFiles.delete(publicThreadId);
    this.#refusedSounds.delete(publicThreadId);
  }

  readonly deletePendingHandoff = Effect.fn("ThreadLifecycle.deletePendingHandoff")(function* (
    this: ThreadLifecycle,
    threadId: string,
    sent: string | undefined,
  ) {
    const remove = Effect.gen({ self: this }, function* () {
      const current = this.#pendingHandoffs.get(threadId);
      if (current === undefined) return;
      const rest = unsentHandoff(current, sent);
      if (rest === current) return;
      if (rest === undefined) {
        yield* threadIo(() => rm(this.handoffPath(threadId), { force: true }));
        this.#pendingHandoffs.delete(threadId);
        return;
      }
      yield* threadIo(() => writeFile(this.handoffPath(threadId), rest, { mode: 0o600 }));
      this.#pendingHandoffs.set(threadId, rest);
    });
    yield* this.#handoffWrites.withPermit(remove);
  }).bind(this);

  readonly releaseAgentSessions = Effect.fn("ThreadLifecycle.releaseAgentSessions")(function* (
    this: ThreadLifecycle,
    agentId: string,
    recorded: ReadonlyArray<{ externalThreadId: string; client: AgentClient | null }>,
  ) {
    const sessions = new Map(this.#conversation.openAgentThreads(agentId));
    for (const { externalThreadId, client } of recorded)
      if (client && !sessions.has(externalThreadId)) sessions.set(externalThreadId, client);
    yield* Effect.forEach(
      sessions,
      ([externalThreadId, client]) =>
        Effect.gen({ self: this }, function* () {
          yield* this.#releaseProviderSession(externalThreadId, client);
          yield* this.#archiveSession(client, externalThreadId);
          this.#conversation.unloadThread(externalThreadId);
        }),
      { concurrency: "unbounded", discard: true },
    );
  }, Effect.uninterruptible).bind(this);

  readonly releaseDeletedSession = Effect.fn("ThreadLifecycle.releaseDeletedSession")(function* (
    this: ThreadLifecycle,
    externalThreadId: string,
  ) {
    const client = this.#conversation.openClientFor(externalThreadId);
    if (!client) return;
    yield* this.#releaseProviderSession(externalThreadId, client);
    this.#conversation.unloadThread(externalThreadId);
  }, Effect.uninterruptible).bind(this);

  readonly deleteProviderSessionFiles = Effect.fn("ThreadLifecycle.deleteProviderSessionFiles")(function* (
    this: ThreadLifecycle,
    sessionId: string,
    databaseSessionId?: string,
  ) {
    yield* threadIo(() => rm(this.handoffPath(sessionId), { force: true }));
    yield* threadIo(() => rm(this.toolManifestPath(sessionId), { force: true }));
    if (databaseSessionId) yield* threadIo(() => rm(this.workStepsPath(databaseSessionId), { force: true }));
    if (!this.#store.database.listProviderSessionIds(sessionId).some((id) => id !== databaseSessionId))
      yield* threadIo(() => rm(this.legacyWorkStepsPath(sessionId), { force: true }));
    this.#givenTurnContext.delete(sessionId);
    this.#pendingHandoffs.delete(sessionId);
    this.#routineSources.delete(sessionId);
  }, Effect.uninterruptible).bind(this);

  readonly reconcileProviderSessionFiles = Effect.fn("ThreadLifecycle.reconcileProviderSessionFiles")(function* (
    this: ThreadLifecycle,
  ) {
    const recorded = yield* threadStep(
      () =>
        new Set(
          this.#store.database.listExternalSessionIds().map((id) => createHash("sha256").update(id).digest("hex")),
        ),
    );
    const captured = new Set(
      this.#store.database.listProviderSessionIds().map((id) => createHash("sha256").update(id).digest("hex")),
    );
    for (const name of ["provider-handoffs", "provider-toolsets", "provider-work-steps", "provider-work-steps/v2"]) {
      const retained = name === "provider-work-steps/v2" ? captured : recorded;
      const directory = join(this.#store.database.userDataPath, name);
      const files = yield* threadIo(() => readdir(directory, { withFileTypes: true })).pipe(
        Effect.catch((failure) => {
          const error = failure.cause;
          return error instanceof Error && "code" in error && error.code === "ENOENT"
            ? Effect.succeed([])
            : Effect.fail(failure);
        }),
      );
      for (const file of files)
        if (file.isFile() && /^[a-f0-9]{64}$/.test(file.name) && !retained.has(file.name))
          yield* threadIo(() => rm(join(directory, file.name), { force: true }));
    }
  }).bind(this);

  dispose(): void {
    this.#givenTurnContext.clear();
    this.#pendingHandoffs.clear();
    this.#routineSources.clear();
    this.#failedTurnImages.clear();
    this.#refusedFiles.clear();
    this.#refusedSounds.clear();
    this.#pendingRuntimeRefreshes.clear();
    this.#mcpRuntimeRefreshes.clear();
    this.#sessionsWithRetiredApps.clear();
    this.#failedMcpCalls.clear();
    this.#pendingStarts.clear();
    this.#pendingMainStarts.clear();
    this.#turnSessionStarts.clear();
  }

  readonly ensureThread = Effect.fn("ThreadLifecycle.ensureThread")(function* (
    this: ThreadLifecycle,
    agent: AgentSummary,
    client: AgentClient,
    executionThreadId?: string,
    replacesHeldSession = false,
  ) {
    const publicThreadId =
      executionThreadId ?? (yield* this.#store.ensureThreadId(agent.id).pipe(toThreadOperationFailed));
    if (executionThreadId) this.#conversation.registerExecutionThread(agent.id, executionThreadId);
    const { currentAgent, session } = yield* threadStep(() => ({
      currentAgent: this.#savedAgentOn(agent.id, publicThreadId) ?? agent,
      session: this.#store.database.activeProviderSession(publicThreadId, agent.provider),
    }));
    if (session) {
      this.#conversation.bindThread(session.externalSessionId, agent.id, publicThreadId);
      const handoff = yield* Effect.result(
        threadIo(() => readFile(this.handoffPath(session.externalSessionId), "utf8")),
      );
      if (Result.isSuccess(handoff)) this.#pendingHandoffs.set(session.externalSessionId, handoff.success);
      else if (!missingSessionFile(handoff.failure.cause)) return yield* handoff.failure;
      const replaceSession = (reason: "configuration-change" | "held-session") =>
        Effect.gen({ self: this }, function* () {
          const replacement = yield* this.startProviderThread(currentAgent, client, publicThreadId, reason);
          yield* this.#releaseFromOtherClient(session.externalSessionId, client);
          yield* this.#releaseProviderSession(session.externalSessionId, client);
          yield* threadStep(() => {
            this.#forgetSession(session.externalSessionId);
            this.#hooks.logRecovery(currentAgent.id, client.provider, "replaced");
          });
          return replacement;
        });
      if (!(yield* this.#hasCurrentSessionSetup(currentAgent, client, session.externalSessionId)))
        return yield* replaceSession("configuration-change");
      const turnContext = yield* this.#turnContextKey(currentAgent, client, publicThreadId);
      if (yield* this.#canDropEffort(client, session.externalSessionId, currentAgent.model)) {
        this.#conversation.unloadThread(session.externalSessionId);
        yield* this.#releaseProviderSession(session.externalSessionId, client, true);
      }
      if (
        this.#conversation.loadedClientFor(session.externalSessionId) !== client ||
        client.mustResume?.(session.externalSessionId) ||
        this.#turnContextChanged(client, session.externalSessionId, turnContext) ||
        this.#smallPaymentPolicyChanged(session.externalSessionId)
      ) {
        yield* this.#releaseFromOtherClient(session.externalSessionId, client);
        const resumed = yield* Effect.result(this.resumeThread(currentAgent, client, session.externalSessionId));
        if (Result.isFailure(resumed)) {
          if (replacesHeldSession && isCodexThreadInUse(resumed.failure.cause))
            return yield* replaceSession("held-session");
          if (!isMissingProviderSessionError(resumed.failure.cause, client.provider)) return yield* resumed.failure;
          const carried = yield* this.#resumeCarriedSession(
            currentAgent,
            client,
            publicThreadId,
            session.externalSessionId,
          );
          if (carried) return carried;
          yield* threadStep(() => this.retireProviderSession(currentAgent, session.externalSessionId));
          const replacement = yield* this.startProviderThread(currentAgent, client, publicThreadId, "missing-session");
          this.#hooks.logRecovery(currentAgent.id, client.provider, "replaced");
          return replacement;
        }
      } else
        this.#keepSessionStart(
          session.externalSessionId,
          client.threadOpen?.(session.externalSessionId) === false ? "reopened" : "loaded",
        );
      this.#conversation.bindThread(session.externalSessionId, agent.id, publicThreadId);
      return session.externalSessionId;
    }
    return yield* this.startProviderThread(currentAgent, client, publicThreadId);
  }, Effect.uninterruptible).bind(this);

  #releaseFromOtherClient(externalThreadId: string, client: AgentClient): Effect.Effect<void> {
    const holder = this.#conversation.openClientFor(externalThreadId);
    if (!holder || holder === client || !holder.running) return Effect.void;
    this.#conversation.unloadThread(externalThreadId);
    return this.#releaseProviderSession(externalThreadId, holder, true);
  }

  #canDropEffort(client: AgentClient, externalThreadId: string, model: string): Effect.Effect<boolean> {
    if (!client.keepsEffort?.(externalThreadId, model) || !client.archiveEndsWork) return Effect.succeed(false);
    return client.archiveEndsWork(externalThreadId).pipe(
      Effect.map((endsWork) => !endsWork),
      Effect.orElseSucceed(() => false),
    );
  }

  takeSessionStart(externalThreadId: string): SessionStart | null {
    const start = this.#turnSessionStarts.get(externalThreadId) ?? null;
    this.#turnSessionStarts.delete(externalThreadId);
    return start;
  }

  #keepSessionStart(externalThreadId: string, start: SessionStart): void {
    this.#turnSessionStarts.delete(externalThreadId);
    this.#turnSessionStarts.set(externalThreadId, start);
    const oldest = this.#turnSessionStarts.keys().next();
    if (this.#turnSessionStarts.size > SESSION_START_LIMIT && !oldest.done)
      this.#turnSessionStarts.delete(oldest.value);
  }

  holdRuntimeRefresh(agentId: string, sideThread = false): () => void {
    const counts = sideThread ? [this.#pendingStarts] : [this.#pendingStarts, this.#pendingMainStarts];
    for (const count of counts) count.set(agentId, (count.get(agentId) ?? 0) + 1);
    let released = false;
    return () => {
      if (released) return;
      released = true;
      for (const count of counts) {
        const remaining = (count.get(agentId) ?? 1) - 1;
        if (remaining > 0) count.set(agentId, remaining);
        else count.delete(agentId);
      }
    };
  }

  readonly releaseIdleSession = Effect.fn("ThreadLifecycle.releaseIdleSession")(function* (
    this: ThreadLifecycle,
    externalThreadId: string,
    client: AgentClient,
    held: (agentId: string) => boolean,
  ) {
    const before = this.#idleSessionState(externalThreadId, client, held);
    if (before !== "idle") return before;
    if (!client.holdsBackgroundWork || !client.releaseThread) return "held";
    const archives = this.#sessionOfArchivedThread(externalThreadId);
    const background = yield* Effect.result(
      (archives || this.holdsRetiredApp(externalThreadId)) && client.archiveEndsWork
        ? client.archiveEndsWork(externalThreadId)
        : client.holdsBackgroundWork(externalThreadId),
    );
    if (Result.isFailure(background) || background.success) return "held";
    const after = this.#idleSessionState(externalThreadId, client, held);
    if (after !== "idle") return after;
    yield* this.#releaseOpenSession(
      externalThreadId,
      client,
      archives && this.#sessionOfArchivedThread(externalThreadId),
    );
    return "released";
  }, Effect.uninterruptible).bind(this);

  #sessionOfArchivedThread(externalThreadId: string): boolean {
    const agentId = this.#conversation.agentForThread(externalThreadId);
    return (
      agentId !== undefined &&
      this.#hooks.isArchivedThread(this.#conversation.publicThreadId(agentId, externalThreadId))
    );
  }

  readonly #releaseOpenSession = Effect.fn("ThreadLifecycle.releaseOpenSession")(function* (
    this: ThreadLifecycle,
    externalThreadId: string,
    client: AgentClient,
    archives: boolean,
  ) {
    const released = Deferred.makeUnsafe<void>();
    this.#idleReleases.set(externalThreadId, released);
    this.#conversation.unloadThread(externalThreadId);
    yield* this.#releaseProviderSession(externalThreadId, client, true);
    if (archives) yield* this.#archiveSession(client, externalThreadId);
    this.#idleReleases.delete(externalThreadId);
    yield* Deferred.succeed(released, undefined);
  }, Effect.uninterruptible);

  readonly archiveCodexSession = Effect.fn("ThreadLifecycle.archiveCodexSession")(function* (
    this: ThreadLifecycle,
    agentId: string,
    publicThreadId: string,
    agentClient: AgentClient | null,
  ) {
    const session = yield* threadStep(() => this.#store.database.activeProviderSession(publicThreadId, "codex"));
    if (!session) return;
    const externalThreadId = session.externalSessionId;
    yield* this.#archiveRetries.archiveLater(externalThreadId);
    const releasing = this.#idleReleases.get(externalThreadId);
    if (releasing) yield* Deferred.await(releasing);
    const client = this.#conversation.openClientFor(externalThreadId) ?? agentClient;
    if (!client?.running) return;
    const work = yield* Effect.result(client.archiveEndsWork?.(externalThreadId) ?? Effect.succeed(false));
    if (Result.isFailure(work) || work.success) return;
    if (
      !this.#hooks.isArchivedThread(publicThreadId) ||
      this.#idleReleases.has(externalThreadId) ||
      this.#sessionWorks(agentId, publicThreadId, externalThreadId)
    )
      return;
    yield* this.#releaseOpenSession(externalThreadId, client, true);
  }, Effect.uninterruptible).bind(this);

  readonly archiveDeletedChat = Effect.fn("ThreadLifecycle.archiveDeletedChat")(function* (
    this: ThreadLifecycle,
    sessions: readonly ProviderSession[],
    client: AgentClient | null,
  ) {
    const session = sessions.findLast((candidate) => candidate.provider === "codex");
    if (!session) return;
    yield* this.#archiveRetries.archiveUnlessContinued(
      session.externalSessionId,
      this.#store.database.readLastSessionTurnId(session.id),
    );
    if (client?.running) yield* this.#archiveRetries.retry(client);
  }, Effect.uninterruptible).bind(this);

  readonly keepCodexSession = Effect.fn("ThreadLifecycle.keepCodexSession")(function* (
    this: ThreadLifecycle,
    publicThreadId: string,
  ) {
    const session = yield* threadStep(() => this.#store.database.activeProviderSession(publicThreadId, "codex"));
    if (session) yield* this.#archiveRetries.forget(session.externalSessionId);
  }, Effect.uninterruptible).bind(this);

  #idleSessionState(
    externalThreadId: string,
    client: AgentClient,
    held: (agentId: string) => boolean,
  ): "idle" | "held" | "gone" {
    if (this.#conversation.loadedClientFor(externalThreadId) !== client) return "gone";
    const agentId = this.#conversation.agentForThread(externalThreadId);
    if (!agentId || this.#conversation.isRoutineSession(externalThreadId)) return "gone";
    const publicThreadId = this.#conversation.publicThreadId(agentId, externalThreadId);
    const session = this.#store.database.activeProviderSession(publicThreadId, client.provider);
    if (session?.externalSessionId !== externalThreadId) return "gone";
    if (this.#sessionWorks(agentId, publicThreadId, externalThreadId)) return "held";
    if (this.#hooks.isArchivedThread(publicThreadId)) return "idle";
    if (
      held(agentId) ||
      this.#pendingStarts.has(agentId) ||
      !this.#compaction.mayDrain(agentId) ||
      this.#mailbox.startingDeliveriesForAgent(agentId).length > 0
    )
      return "held";
    return "idle";
  }

  #sessionWorks(agentId: string, publicThreadId: string, externalThreadId: string): boolean {
    return (
      this.#activeTurnOf(agentId, publicThreadId) !== null ||
      this.#compaction.heldThreads(agentId).includes(externalThreadId)
    );
  }

  readonly startProviderThread = Effect.fn("ThreadLifecycle.startProviderThread")(function* (
    this: ThreadLifecycle,
    agent: AgentSummary,
    client: AgentClient,
    publicThreadId: string,
    reason?: Extract<ProviderSessionStartReason, "configuration-change" | "held-session" | "missing-session">,
  ) {
    return yield* Effect.acquireUseRelease(
      Effect.sync(() => this.holdRuntimeRefresh(agent.id, this.#conversation.isSideThread(publicThreadId))),
      () => this.#startProviderThread(agent, client, publicThreadId, reason),
      (release) => Effect.sync(release),
    );
  }, Effect.uninterruptible).bind(this);

  readonly #resumeCarriedSession = Effect.fn("ThreadLifecycle.resumeCarriedSession")(function* (
    this: ThreadLifecycle,
    agent: AgentSummary,
    client: AgentClient,
    publicThreadId: string,
    previousSessionId: string,
  ) {
    const carriedSessionId = client.carriedSessionId?.bind(client);
    if (!carriedSessionId) return null;
    const carried = yield* carriedSessionId(previousSessionId).pipe(toThreadOperationFailed);
    if (!carried || carried === previousSessionId) return null;
    this.#conversation.bindThread(carried, agent.id, publicThreadId);
    const resumed = yield* Effect.result(this.resumeThread(agent, client, carried));
    if (Result.isFailure(resumed)) {
      this.#conversation.unbindThread(carried);
      this.#conversation.unloadThread(carried);
      if (isMissingProviderSessionError(resumed.failure.cause, client.provider)) return null;
      return yield* resumed.failure;
    }
    const handoff = this.#pendingHandoffs.get(previousSessionId);
    yield* threadStep(() => {
      this.retireProviderSession(agent, previousSessionId);
      this.#bindSession(agent, client, publicThreadId, carried);
    });
    this.#conversation.bindThread(carried, agent.id, publicThreadId);
    if (handoff !== undefined)
      yield* this.#handoffWrites.withPermit(
        Effect.gen({ self: this }, function* () {
          yield* threadIo(() => writeFile(this.handoffPath(carried), handoff, { mode: 0o600 }));
          this.#pendingHandoffs.set(carried, handoff);
          yield* threadIo(() => rm(this.handoffPath(previousSessionId), { force: true }));
        }),
      );
    this.#hooks.logRecovery(agent.id, client.provider, "resumed");
    return carried;
  }).bind(this);

  forgetRoutineSource(sessionId: string): void {
    this.#routineSources.delete(sessionId);
  }

  routineHandoff(
    agent: AgentSummary,
    sessionId: string,
    sourceThreadId: string | null | undefined,
    pending: string | undefined,
    names: ReadonlyMap<string, string>,
  ) {
    if (sourceThreadId === null) return;
    const threadId = sourceThreadId ?? this.#store.ensureThreadIdNow(agent.id);
    const cursor = this.#routineSources.get(sessionId);
    const { messages } = this.#store.database.readAgentHistory(agent.id, threadId, {
      activeUserMessages: true,
      excludeRoutineReports: true,
      limit: 40,
    });
    const rows = messages.filter(({ message }) => message.status !== "streaming" && message.source !== "routine");
    const index = cursor?.threadId === threadId ? rows.findIndex(({ message }) => message.id === cursor.messageId) : -1;
    const recent = index === -1 ? rows : rows.slice(0, index);
    const messageId = recent[0]?.message.id;
    if (!messageId) return;
    const text = renderRoutineHandoff(recent, names, pending);
    if (!text || text === pending) return;
    return {
      text,
      accepted: () => {
        this.#routineSources.set(sessionId, { threadId, messageId });
      },
    };
  }

  #routineParams(agentId: string, params: DynamicRecord): DynamicRecord {
    return {
      ...waitingForMcpStartup(params),
      ...(this.#hooks.shortRoutineCache(agentId) ? { shortPromptCache: true } : {}),
    };
  }

  readonly startTransientRoutine = Effect.fn("ThreadLifecycle.startTransientRoutine")(function* (
    this: ThreadLifecycle,
    owner: AgentSummary,
    client: AgentClient,
  ) {
    const publicThreadId = yield* this.#store.ensureThreadId(owner.id).pipe(toThreadOperationFailed);
    const { mcpServers, params } = yield* this.#startParams(owner, client, publicThreadId, true);
    const response = yield* client
      .request(
        "thread/start",
        {
          ...this.#routineParams(owner.id, params),
          ephemeral: false,
          persistSession: false,
        },
        decodeThreadResponse,
      )
      .pipe(toThreadOperationFailed);
    const externalThreadId = response.thread.id;
    this.#conversation.bindThread(externalThreadId, owner.id, publicThreadId);
    this.#conversation.markThreadLoaded(externalThreadId, client);
    this.#conversation.registerRoutineSession(owner.id, externalThreadId);
    this.#recordSessionComputerUse(externalThreadId, mcpServers);
    this.#keepSessionStart(externalThreadId, "routine-session");
    return externalThreadId;
  }, Effect.uninterruptible).bind(this);

  readonly closeRoutineThread = Effect.fn("ThreadLifecycle.closeRoutineThread")(function* (
    this: ThreadLifecycle,
    externalThreadId: string,
    archive = false,
  ) {
    if (!this.#conversation.isRoutineSession(externalThreadId)) return;
    this.#conversation.forgetRoutineSession(externalThreadId);
    const client = this.#conversation.openClientFor(externalThreadId);
    if (archive && client) yield* this.#deleteRoutineSession(client, externalThreadId);
    yield* this.#releaseProviderSession(externalThreadId, client);
    if (archive && client) yield* this.#archiveSession(client, externalThreadId);
    this.#hooks.endThreadWork(externalThreadId);
    this.#conversation.unbindThread(externalThreadId);
    this.#conversation.unloadThread(externalThreadId);
    this.#givenTurnContext.delete(externalThreadId);
    this.#forgetSmallPaymentPolicyState(externalThreadId);
    this.#compaction.forgetThread(externalThreadId);
    this.#pendingHandoffs.delete(externalThreadId);
    this.#routineSources.delete(externalThreadId);
  }, Effect.uninterruptible).bind(this);

  readonly addRoutineDigest = Effect.fn("ThreadLifecycle.addRoutineDigest")(function* (
    this: ThreadLifecycle,
    agent: AgentSummary,
    run: Pick<RoutineRun, "id" | "routineName">,
    answer: string,
    sourceThreadId?: string,
  ) {
    const threadId = sourceThreadId ?? agent.threadId;
    if (!threadId) return;
    const session = this.#store.database.activeProviderSession(threadId, agent.provider);
    if (!session) return;
    const id = session.externalSessionId;
    const add = Effect.gen({ self: this }, function* () {
      let existing = this.#pendingHandoffs.get(id);
      if (existing === undefined) {
        const stored = yield* Effect.result(threadIo(() => readFile(this.handoffPath(id), "utf8")));
        if (Result.isSuccess(stored)) existing = stored.success;
        else if (!missingSessionFile(stored.failure.cause)) return yield* stored.failure;
      }
      const handoff = appendRoutineDigest(existing, run, answer);
      yield* threadIo(() =>
        mkdir(join(this.#store.database.userDataPath, "provider-handoffs"), { recursive: true, mode: 0o700 }),
      );
      yield* threadIo(() => writeFile(this.handoffPath(id), handoff, { mode: 0o600 }));
      this.#pendingHandoffs.set(id, handoff);
    });
    yield* this.#handoffWrites.withPermit(add);
  }).bind(this);

  withThreadFolders(agent: AgentSummary, publicThreadId: string): AgentSummary {
    return withFoldersOfChannel(agent, this.#channelForThread(publicThreadId));
  }

  readonly #startParams = Effect.fn("ThreadLifecycle.startParams")(function* (
    this: ThreadLifecycle,
    owner: AgentSummary,
    client: AgentClient,
    publicThreadId: string,
    transientRoutine = false,
    smallPaymentSnapshot?: SmallPaymentPolicyRuntimeSnapshot | null,
  ) {
    const agent = this.withThreadFolders(owner, publicThreadId);
    yield* checkAgentFolders(agent);
    const mcpServers = this.#agentMcpServers(agent, publicThreadId);
    const toolRuntimes = this.#toolRuntimes();
    const own = yield* this.codexOwnServersEffect(client, mcpServers, toolRuntimes);
    const environment = this.#agentEnvironment(agent.id);
    const section = this.#sectionTeammates(agent.id);
    const proxy = client.provider === "codex" ? yield* this.#proxyFingerprint(mcpServers) : null;
    const instructionsFile = yield* this.#instructionsFile(agent, client);
    const { sharedRoot, ...workspace } = yield* providerWorkspace(
      agent,
      client.provider,
      this.#store.sharedRoot,
      this.writeAreas(),
    ).pipe(toThreadOperationFailed);
    const config = yield* this.codexConfigEffect(
      agent,
      client,
      mcpServers,
      own,
      toolRuntimes,
      environment,
      workspace.runtimeWorkspaceRoots,
    );
    const params: DynamicRecord = {
      ...config,
      model: agent.model,
      effort: agent.reasoningEffort,
      ...workspace,
      approvalPolicy: this.approvalPolicy(agent),
      approvalsReviewer: yield* this.#approvalsReviewers.refresh(client),
      sandbox: codexSandboxMode(agent),
      ...this.#workspaceOnlyParam(agent, client),
      ...this.#computerUseParam(agent, client),
      ...this.#mcpAgentParam(agent, client),
      ...this.#withoutMcpServersParam(client, publicThreadId),
      ...this.#channelToolsParam(client, publicThreadId),
      ...this.#excludedInstructionFilesParam(instructionsFile),
      ...this.#instructions(
        { ...agent, workspacePath: workspace.cwd },
        client,
        section,
        yield* this.#homeSkills(agent, client),
        this.#runsBesideOwnChat(agent, publicThreadId),
        mcpServers,
        instructionsFile,
        yield* this.#workspaceSkills(agent, client),
        sharedRoot,
        [...new Set([...workspace.runtimeWorkspaceRoots.slice(2), ...unwritableAgentFolders(agent)])],
        this.#mcpTaskThread(publicThreadId),
        this.#conversation.isExecutionThread(publicThreadId),
        this.#smallPaymentInstructionForThread(agent, publicThreadId, transientRoutine, smallPaymentSnapshot),
      ),
      ...(this.#agentContextUpdates(client) ? { agentContextInSession: true, instructionsFileInSession: true } : {}),
      serviceName: "openbot",
      dynamicTools: visibleDynamicTools(client.provider),
    };
    return { agent, mcpServers, toolRuntimes, own, environment, proxy, instructionsFile, params };
  });

  readonly #startProviderThread = Effect.fn("ThreadLifecycle.prepareProviderThread")(function* (
    this: ThreadLifecycle,
    owner: AgentSummary,
    client: AgentClient,
    publicThreadId: string,
    reason?: Extract<ProviderSessionStartReason, "configuration-change" | "held-session" | "missing-session">,
  ) {
    const refreshAtStart = this.#pendingRuntimeRefreshes.get(owner.id);
    const givenContext = yield* this.#turnContextKey(owner, client, publicThreadId);
    const smallPaymentSnapshot = this.#smallPaymentPolicy?.() ?? null;
    const givenPolicyFingerprint = smallPaymentSnapshot?.fingerprint ?? null;
    const givenPolicyActive =
      this.#smallPaymentInstructionForThread(owner, publicThreadId, false, smallPaymentSnapshot) !== undefined;
    const { agent, mcpServers, toolRuntimes, own, environment, proxy, instructionsFile, params } =
      yield* this.#startParams(owner, client, publicThreadId, false, smallPaymentSnapshot);
    const mcpSet = this.#mcpSetFingerprint(mcpServers, toolRuntimes);
    const sessions = this.#store.database.listProviderSessions(publicThreadId);
    const previousSession = sessions.at(-1);
    const startReason: ProviderSessionStartReason =
      reason ??
      (previousSession
        ? previousSession.provider === client.provider
          ? "retired-session"
          : "provider-switch"
        : "new-session");
    const replaced =
      startReason === "missing-session" ? undefined : sessions.findLast((one) => one.provider === client.provider);
    const projectId = replaced ? yield* this.#sessionProjectId(client, replaced.externalSessionId) : null;
    const routine = this.#hooks.isRoutineThread(publicThreadId);
    const response = yield* client
      .request(
        "thread/start",
        {
          ...(routine ? this.#routineParams(agent.id, params) : params),
          ephemeral: false,
          ...(projectId ? { projectId } : {}),
        },
        decodeThreadResponse,
      )
      .pipe(toThreadOperationFailed);
    const key = `${client.provider}:${startReason}`;
    const count = (this.#sessionStarts.get(key) ?? 0) + 1;
    this.#sessionStarts.set(key, count);
    logger.info("Started a provider session.", { provider: client.provider, reason: startReason, count });
    const externalThreadId = response.thread.id;
    if (!routine) this.#conversation.registerChatSession(externalThreadId);
    this.#recordSessionComputerUse(externalThreadId, mcpServers);
    this.#keepSessionStart(externalThreadId, startReason);
    const prepared = yield* Effect.result(
      Effect.gen({ self: this }, function* () {
        if (client.provider === "codex") {
          const approvals = this.#toolApprovals(mcpServers, own);
          yield* this.#writeToolManifest(
            externalThreadId,
            this.toolFingerprint(agent, mcpServers, own, approvals, toolRuntimes, environment, proxy),
            approvals,
            sessionTextStates(params),
          );
        } else if (instructionsFixedAtStart(client)) {
          yield* this.#writeToolManifest(externalThreadId, instructionsFingerprint(instructionsFile), []);
        } else if (client.mcpToolsFixedAtStart?.(externalThreadId)) {
          yield* this.#writeToolManifest(externalThreadId, mcpSet, []);
        }
        const handoff = yield* this.buildProviderHandoff(
          agent.id,
          publicThreadId,
          client.provider === "codex" && startReason !== "missing-session" ? client : undefined,
        ).pipe(Effect.catchDefect((cause) => Effect.fail(new ThreadOperationFailed({ cause }))));
        if (handoff) {
          yield* threadIo(() =>
            mkdir(join(this.#store.database.userDataPath, "provider-handoffs"), { recursive: true, mode: 0o700 }),
          );
          yield* threadIo(() => writeFile(this.handoffPath(externalThreadId), handoff, { mode: 0o600 }));
          this.#pendingHandoffs.set(externalThreadId, handoff);
        }
        yield* threadStep(() => {
          const session = this.#bindSession(agent, client, publicThreadId, externalThreadId);
          const pending = this.#pendingRuntimeRefreshes.get(agent.id);
          if (!pending || pending === refreshAtStart) return;
          pending.sessions.set(publicThreadId, session);
          if (this.#mcpRuntimeRefreshes.has(agent.id)) this.#sessionsWithRetiredApps.add(externalThreadId);
        });
      }),
    );
    if (Result.isFailure(prepared)) {
      const cleanup = yield* Effect.result(this.deleteProviderSessionFiles(externalThreadId));
      if (Result.isFailure(cleanup))
        return yield* new ThreadOperationFailed({
          cause: new AggregateError(
            [prepared.failure.cause, cleanup.failure.cause],
            "Failed to prepare and clean up the provider session.",
          ),
        });
      return yield* prepared.failure;
    }
    this.#rememberTurnContext(client, externalThreadId, givenContext);
    this.#rememberSmallPaymentPolicy(externalThreadId, givenPolicyFingerprint, givenPolicyActive);
    this.#conversation.bindThread(externalThreadId, agent.id, publicThreadId);
    this.#conversation.markThreadLoaded(externalThreadId, client);
    this.#conversation.ensureSnapshot(agent.id, publicThreadId);
    yield* this.#nameSession(client, externalThreadId, agent, null);
    yield* this.#archiveRetries.retry(client);
    if (replaced && startReason === "held-session")
      yield* this.#archiveRetries.archiveUnlessContinued(
        replaced.externalSessionId,
        this.#store.database.readLastSessionTurnId(replaced.id),
      );
    else if (replaced) yield* this.#archiveSession(client, replaced.externalSessionId);
    return externalThreadId;
  });

  readonly #archiveSession = Effect.fn("ThreadLifecycle.archiveSession")(function* (
    this: ThreadLifecycle,
    client: AgentClient,
    externalThreadId: string,
  ) {
    yield* this.#archiveRetries.archive(client, externalThreadId);
  }, Effect.uninterruptible);

  readonly #deleteRoutineSession = Effect.fn("ThreadLifecycle.deleteRoutineSession")(function* (
    this: ThreadLifecycle,
    client: AgentClient,
    externalThreadId: string,
  ) {
    if (!client.deleteThread) return;
    yield* client.deleteThread(externalThreadId).pipe(
      Effect.catch((failure) =>
        Effect.sync(() =>
          logger.warn("Could not delete a routine provider session.", {
            provider: client.provider,
            error: failure.cause,
          }),
        ),
      ),
    );
  }, Effect.uninterruptible);

  readonly #nameSession = Effect.fn("ThreadLifecycle.nameSession")(function* (
    this: ThreadLifecycle,
    client: AgentClient,
    externalThreadId: string,
    agent: AgentSummary,
    currentName: string | null,
  ) {
    const name = `${SESSION_NAME_PREFIX}${agent.name}`;
    if (!client.nameThread || currentName === name) return;
    if (currentName !== null && !currentName.startsWith(SESSION_NAME_PREFIX)) return;
    yield* client
      .nameThread(externalThreadId, name)
      .pipe(
        Effect.catch((failure) =>
          Effect.sync(() =>
            logger.warn("Could not name a provider session.", { provider: client.provider, error: failure.cause }),
          ),
        ),
      );
  }, Effect.uninterruptible);

  readonly #sessionProjectId = Effect.fn("ThreadLifecycle.sessionProjectId")(function* (
    this: ThreadLifecycle,
    client: AgentClient,
    externalThreadId: string,
  ) {
    if (!client.threadProjectId) return null;
    return yield* client.threadProjectId(externalThreadId).pipe(
      Effect.catch((failure) =>
        Effect.sync(() => {
          logger.warn("Could not read the project of a replaced provider session.", {
            provider: client.provider,
            error: failure.cause,
          });
          return null;
        }),
      ),
    );
  });

  private handoffPath(sessionId: string): string {
    return join(
      this.#store.database.userDataPath,
      "provider-handoffs",
      createHash("sha256").update(sessionId).digest("hex"),
    );
  }

  private workStepsPath(sessionId: string): string {
    return join(
      this.#store.database.userDataPath,
      "provider-work-steps",
      "v2",
      createHash("sha256").update(sessionId).digest("hex"),
    );
  }

  private legacyWorkStepsPath(externalSessionId: string): string {
    return join(
      this.#store.database.userDataPath,
      "provider-work-steps",
      createHash("sha256").update(externalSessionId).digest("hex"),
    );
  }

  private toolManifestDirectory(): string {
    return join(this.#store.database.userDataPath, "provider-toolsets");
  }

  private toolManifestPath(sessionId: string): string {
    return join(this.toolManifestDirectory(), createHash("sha256").update(sessionId).digest("hex"));
  }

  private readonly codexConfigEffect = Effect.fn("ThreadLifecycle.codexConfig")(function* (
    this: ThreadLifecycle,
    agent: AgentSummary,
    client: AgentClient,
    configs: readonly McpServerConfig[],
    own: CodexOwnServers,
    toolRuntimes: McpToolRuntimes,
    environment: Readonly<Record<string, string>>,
    workspaceRoots: readonly string[],
  ): Effect.fn.Return<
    {
      config?: {
        mcp_servers?: Record<string, CodexMcpServer | CodexDisabledMcpServer>;
        tools: typeof CODEX_TOOLS_CONFIG;
        model_reasoning_effort: AgentSummary["reasoningEffort"];
        project_doc_max_bytes: number;
        mcp_optional_startup_grace_ms: number;
        "features.code_mode.direct_only_tool_namespaces": string[];
        [variable: `shell_environment_policy.set.${string}`]: string;
      } & CodexThreadFeatures &
        CodexPromptSettings &
        typeof CODEX_UNFIT_PLUGINS_OFF &
        Partial<typeof CODEX_HOSTED_WEB_SEARCH_OFF> &
        CodexSandboxConfig &
        CodexWindowsSandboxConfig;
    },
    ThreadOperationFailed
  > {
    if (client.provider !== "codex") return {};
    const usable = yield* usableMcpServers(configs, toolRuntimes, this.#mcpEndpoint, agent.id).pipe(
      toThreadOperationFailed,
    );
    const { servers, dropped } = yield* threadStep(() => codexMcpServers(usable, own.transports, this.#mcpReconnect));
    this.#hooks.reportMcpDrops(client.provider, dropped);
    this.#hooks.recordCodexMcpKeys(
      client,
      new Map(
        configs
          .map((server) => [server.id, codexMcpServerKey(server, own.transports)] as const)
          .filter(([, key]) => Object.hasOwn(servers, key)),
      ),
    );
    const route = yield* codexModelRoute(client);
    const mcpServers = codexThreadMcpServers(own.disabled, servers, route.routesToOpenai);
    return {
      config: {
        ...(Object.keys(mcpServers).length > 0 ? { mcp_servers: mcpServers } : {}),
        tools: CODEX_TOOLS_CONFIG,
        model_reasoning_effort: agent.reasoningEffort,
        ...codexThreadFeatures(client.cliVersion, own.read),
        ...codexPromptSettings(own.read),
        ...CODEX_UNFIT_PLUGINS_OFF,
        ...(route.keepsHostedWebSearch ? {} : CODEX_HOSTED_WEB_SEARCH_OFF),
        project_doc_max_bytes: AGENT_INSTRUCTIONS_FILE_BYTES,
        mcp_optional_startup_grace_ms: CODEX_MCP_STARTUP_GRACE_MS,
        "features.code_mode.direct_only_tool_namespaces": [
          ...CODEX_DIRECT_ONLY_NAMESPACES,
          ...codexDirectMcpNamespaces(servers),
        ],
        ...(yield* codexSandboxConfig(
          agent,
          this.#store.sharedRoot,
          this.writeAreas(),
          workspaceRoots,
          this.codexNetworkAccess(client),
        ).pipe(toThreadOperationFailed)),
        ...(yield* codexWindowsSandboxConfig(agent, client)),
        ...Object.fromEntries(
          Object.entries({
            ...client.commandProxyVariables?.(own.read),
            ...this.#codexCommandCertificates(),
            ...environment,
          }).map(([name, value]) => [`shell_environment_policy.set.${name}`, value]),
        ),
      },
    };
  });

  private readonly codexOwnServersEffect = Effect.fn("ThreadLifecycle.codexOwnServers")(function* (
    this: ThreadLifecycle,
    client: AgentClient,
    configs: readonly McpServerConfig[],
    toolRuntimes: McpToolRuntimes,
  ): Effect.fn.Return<CodexOwnServers, ThreadOperationFailed> {
    if (client.provider !== "codex") return NO_CODEX_OWN_SERVERS;
    const usable = yield* usableMcpServers(configs, toolRuntimes).pipe(toThreadOperationFailed);
    const servers = (own: CodexOwnTransports) => codexMcpServers(usable, own).servers;
    return yield* codexDisabledServers(() => readCodexMcpConfig(client, servers).pipe(toMcpShapeFailed)).pipe(
      Effect.catch((failure) => {
        if (Object.keys(servers({})).length === 0) return Effect.succeed(NO_CODEX_OWN_SERVERS);
        if (isProviderTimeout(failure.cause) || !client.running) {
          return Effect.fail(
            new ThreadOperationFailed({
              cause: new ProviderStoppedError(
                "Codex",
                sourceText("error.provider.cliTimedOut", { provider: agentProviderName(client.provider) }),
              ),
            }),
          );
        }
        const message = failure.cause instanceof Error ? failure.cause.message : String(failure.cause);
        logger.warn("Codex did not register the MCP servers.", { message });
        const computerUseOnly = configs.every((server) => server.id === COMPUTER_USE_MCP_SERVER_ID);
        const reason = codexRefusalReason(message);
        return Effect.fail(
          new ThreadOperationFailed({
            cause: new Error(
              reason === null
                ? sourceText(computerUseOnly ? "error.provider.computerUseConfig" : "error.provider.mcpConfig")
                : sourceText(
                    computerUseOnly
                      ? "error.provider.codexComputerUseSettingsRefused"
                      : "error.provider.codexSettingsRefused",
                    { detail: reason },
                  ),
            ),
          }),
        );
      }),
    );
  });

  private toolFingerprint(
    agent: AgentSummary,
    configs: readonly McpServerConfig[],
    { disabled }: CodexOwnServers,
    approvals: CodexToolApprovals,
    toolRuntimes: McpToolRuntimes,
    environment: Readonly<Record<string, string>>,
    proxy: string | null,
    profileInFingerprint?: { instructionsFile: InstructionsFileInPrompt; section: SectionTeammates | null },
  ): string {
    const folders = existingAgentFolders(agent);
    const unwritable = unwritableAgentFolders(agent);
    const refused = refusedAgentFolders(agent);
    const excluded = workspaceExcludedFolders(agent);
    const catalogCommands = configs.flatMap((config) => {
      const command = toolRuntimes.catalogCommand?.(config) ?? null;
      return command === null ? [] : [[config.name, command]];
    });
    return createHash("sha256")
      .update(
        JSON.stringify([
          visibleDynamicTools(agent.provider),
          mcpFingerprintValues(configs),
          Object.keys(disabled).sort(),
          approvals,
          [toolRuntimes.binDirectories, toolRuntimes.commandAliases],
          CODEX_MCP_ADAPTER_VERSION,
          [
            ...(profileInFingerprint ? [agent.name, agent.title, agent.description] : []),
            ...(workspaceAccessEnforced(agent) ? ["workspace"] : []),
            ...(folders.length ? [["folders", ...folders]] : []),
            ...(unwritable.length ? [["unwritable-folders", ...unwritable]] : []),
            ...(refused.length ? [["refused-folders", ...refused]] : []),
            ...(excluded.length ? [["excluded", ...excluded]] : []),
            ...(profileInFingerprint ? this.#promptSettings(agent) : []),
          ],
          ...(Object.keys(environment).length > 0 ? [Object.entries(environment).sort()] : []),
          ...(profileInFingerprint?.section
            ? [profileInFingerprint.section.members.map((member) => member.id).sort()]
            : []),
          ...(proxy ? [proxy] : []),
          ...(profileInFingerprint ? instructionsFileEntries(profileInFingerprint.instructionsFile) : []),
          ...(catalogCommands.length > 0 ? [["catalog-commands", ...catalogCommands]] : []),
          "codex-computer-use-off",
          ...(agentOpenBotMemoryActive(agent) ? [] : [`memory-${agentMemoryChoice(agent)}`]),
        ]),
      )
      .digest("hex");
  }

  #promptSettings(agent: AgentSummary): string[] {
    const defaults = this.#store.agentDefaults();
    return [
      ...(agentAutomationAllowed(agent, defaults) ? ["automation"] : []),
      ...(agentQuickAcknowledgementEnabled(agent, defaults) ? ["quick-acknowledgement"] : []),
      ...(defaults.commitCoAuthor ? [] : ["no-commit-co-author"]),
    ];
  }

  #toolApprovals(configs: readonly McpServerConfig[], { disabled, transports }: CodexOwnServers): CodexToolApprovals {
    return configs.map((config) => {
      const key = codexMcpServerKey(config, transports);
      return [key, disabled[key]?.tools ?? {}];
    });
  }

  readonly #writeToolManifest = Effect.fn("ThreadLifecycle.writeToolManifest")(function* (
    this: ThreadLifecycle,
    sessionId: string,
    fingerprint: string,
    approvals: CodexToolApprovals,
    sessionTexts: readonly string[] = [],
  ) {
    const lines = [fingerprint, JSON.stringify(approvals), ...sessionTexts];
    yield* threadIo(() => mkdir(this.toolManifestDirectory(), { recursive: true, mode: 0o700 }));
    yield* threadIo(() => writeFile(this.toolManifestPath(sessionId), lines.join("\n"), { mode: 0o600 }));
  });

  #proxyFingerprint(configs: readonly McpServerConfig[]): Effect.Effect<string | null, ThreadOperationFailed> {
    return this.#mcpProxyFingerprint(configs).pipe(toThreadOperationFailed);
  }

  readonly #turnContextKey = Effect.fn("ThreadLifecycle.turnContextKey")(function* (
    this: ThreadLifecycle,
    owner: AgentSummary,
    client: AgentClient,
    publicThreadId?: string,
  ) {
    const agent = publicThreadId ? this.withThreadFolders(owner, publicThreadId) : owner;
    const sendsAgentContext = this.#agentContextInTurns(client) || this.#agentContextUpdates(client);
    const instructionsFile =
      this.#instructionsFileInTurns(client) || sendsAgentContext ? yield* this.#instructionsFile(agent, client) : null;
    const file = this.#instructionsFileInTurns(client)
      ? (instructionsFile?.file ?? null)
      : this.#agentContextUpdates(client)
        ? (instructionsFile?.found ?? null)
        : null;
    const agentContextKey = sendsAgentContext
      ? yield* this.#agentContextKey(agent, client, publicThreadId, instructionsFile?.fileName ?? "AGENTS.md")
      : null;
    return JSON.stringify([
      this.#sectionTeammates(agent.id),
      this.#passwordVaultConnected(),
      file && [file.fileName, file.text, file.truncated],
      agentContextKey,
      this.#smallPaymentPolicy?.().fingerprint ?? null,
    ]);
  }).bind(this);

  readonly #agentContextKey = Effect.fn("ThreadLifecycle.agentContextKey")(function* (
    this: ThreadLifecycle,
    agent: AgentSummary,
    client: AgentClient,
    publicThreadId: string | undefined,
    instructionsFileName: AgentInstructionFileName,
  ) {
    const mcpServers = publicThreadId ? this.#agentMcpServers(agent, publicThreadId) : [];
    return createHash("sha256")
      .update(
        JSON.stringify([
          agent.name,
          agent.title,
          agent.description,
          agent.access,
          agent.additionalFolders,
          agent.excludedFolders,
          agent.computerUse,
          agent.allowAutomation,
          agent.quickAcknowledgement,
          agentMemoryChoice(agent),
          this.#agentContextUpdates(client) ? null : agent.model,
          this.#store.agentDefaults(),
          this.#responseStyle(),
          this.#sharedInstructions(),
          this.#vaultItems(agent.id),
          this.#hostedStorageGb(),
          this.#memoryReview(),
          this.#skillRevision(),
          this.#computerUseInputRefused(),
          mcpServers.map((config) => [config.id, config.name, config.transport]),
          yield* this.#homeSkills(agent, client),
          yield* this.#workspaceSkills(agent, client),
          instructionsFileName,
        ]),
      )
      .digest("hex");
  }).bind(this);

  #agentContextInTurns(client: AgentClient): boolean {
    return client.turnContext === true && client.provider !== "codex";
  }

  #agentContextUpdates(client: AgentClient): boolean {
    return client.turnContext === true && client.provider === "codex";
  }

  #instructionsFileInTurns(client: AgentClient): boolean {
    if (client.turnContext !== true) return false;
    return (
      client.provider === "claude" || agentProviderDescriptor(client.provider).workspaceInstructionFiles.length === 0
    );
  }

  #rememberTurnContext(client: AgentClient, externalThreadId: string, key: string): void {
    if (client.turnContext === true) this.#givenTurnContext.set(externalThreadId, key);
  }

  #turnContextChanged(client: AgentClient, externalThreadId: string, current: string): boolean {
    const given = this.#givenTurnContext.get(externalThreadId);
    return client.turnContext === true && given !== undefined && given !== current;
  }

  sessionHasSmallPaymentPolicy(externalThreadId: string): boolean {
    return this.#givenSmallPaymentActive.has(externalThreadId) || this.#everHadSmallPaymentPolicy.has(externalThreadId);
  }

  sessionSmallPaymentFingerprint(externalThreadId: string): string | null {
    const driftedPrior = this.#driftedSmallPaymentSessions.get(externalThreadId);
    if (driftedPrior !== undefined) return driftedPrior;
    return this.#givenSmallPaymentFingerprint.get(externalThreadId) ?? null;
  }

  clearSmallPaymentPolicyDrift(externalThreadId: string): void {
    this.#driftedSmallPaymentSessions.delete(externalThreadId);
  }

  #forgetSmallPaymentPolicyState(externalThreadId: string): void {
    this.#givenSmallPaymentFingerprint.delete(externalThreadId);
    this.#givenSmallPaymentActive.delete(externalThreadId);
    this.#everHadSmallPaymentPolicy.delete(externalThreadId);
    this.#driftedSmallPaymentSessions.delete(externalThreadId);
  }

  #rememberSmallPaymentPolicy(externalThreadId: string, fingerprint: string | null, active: boolean): void {
    const previousActive = this.#givenSmallPaymentActive.has(externalThreadId);
    const previousFingerprint = this.#givenSmallPaymentFingerprint.get(externalThreadId) ?? null;
    if (previousActive && previousFingerprint !== null && previousFingerprint !== fingerprint) {
      this.#driftedSmallPaymentSessions.set(externalThreadId, previousFingerprint);
    }
    if (fingerprint !== null) this.#givenSmallPaymentFingerprint.set(externalThreadId, fingerprint);
    else this.#givenSmallPaymentFingerprint.delete(externalThreadId);
    if (active) {
      this.#givenSmallPaymentActive.add(externalThreadId);
      this.#everHadSmallPaymentPolicy.add(externalThreadId);
    } else {
      this.#givenSmallPaymentActive.delete(externalThreadId);
    }
  }

  #smallPaymentPolicyChanged(externalThreadId: string): boolean {
    if (!this.#smallPaymentPolicy) return false;
    const given = this.#givenSmallPaymentFingerprint.get(externalThreadId);
    if (given === undefined) return false;
    return given !== this.#smallPaymentPolicy().fingerprint;
  }

  #smallPaymentInstructionForThread(
    agent: AgentSummary,
    publicThreadId: string,
    transientRoutine = false,
    providedSnapshot?: SmallPaymentPolicyRuntimeSnapshot | null,
  ): readonly string[] | undefined {
    const snapshot = providedSnapshot === undefined ? this.#smallPaymentPolicy?.() : providedSnapshot;
    if (!snapshot) return undefined;
    const eligible = isSmallPaymentSessionEligible(snapshot.policy, {
      agentId: agent.id,
      isRoutineThread: this.#hooks.isRoutineThread(publicThreadId),
      isChannelThread:
        this.#channelForThread(publicThreadId) !== null || this.#conversation.channelForThread(publicThreadId) !== null,
      isSideThread: this.#runsBesideOwnChat(agent, publicThreadId),
      transientRoutine,
    });
    if (!eligible) return undefined;
    return smallPaymentInstructionSection(snapshot.policy, snapshot.fxCache, snapshot.evaluatedAtMs, {
      policyPath: snapshot.policyPath,
      fxCachePath: snapshot.fxCachePath,
    });
  }

  #runsBesideOwnChat(agent: AgentSummary, publicThreadId: string): boolean {
    if (this.#conversation.isTaskThread(publicThreadId)) return true;
    return (
      this.#conversation.channelForThread(publicThreadId) !== null &&
      agentProviderDescriptor(agent.provider).concurrentTurns
    );
  }

  #agentMcpServers(agent: AgentSummary, publicThreadId: string): readonly McpServerConfig[] {
    if (this.#mcpTaskThread(publicThreadId)) return [];
    return agentMcpServers(this.#mcpServers(agent.id), agentComputerUseEnabled(agent));
  }

  #workspaceOnlyParam(
    agent: AgentSummary,
    client: AgentClient,
  ): { workspaceOnly?: true; excludedFolders?: string[]; writeAreas?: string[] } {
    if (
      agentProviderDescriptor(client.provider).workspaceEnforcement !== "tool-sandbox" ||
      !workspaceAccessEnforced(agent)
    )
      return {};
    const excluded = workspaceExcludedFolders(agent);
    return {
      workspaceOnly: true,
      ...(excluded.length ? { excludedFolders: excluded } : {}),
      writeAreas: this.writeAreas(),
    };
  }

  writeAreasParam(agent: AgentSummary, client: AgentClient): { writeAreas?: string[] } {
    const { writeAreas } = this.#workspaceOnlyParam(agent, client);
    return writeAreas ? { writeAreas } : {};
  }

  writeAreas(): string[] {
    return agentWriteAreas(this.#store.list(), this.#store.sharedRoot);
  }

  codexNetworkAccess(client: AgentClient): boolean {
    return !this.#codexClientsWithoutNetwork.has(client);
  }

  turnOffCodexNetwork(client: AgentClient): void {
    this.#codexClientsWithoutNetwork.add(client);
  }

  #computerUseParam(agent: AgentSummary, client: AgentClient): { computerUse?: false } {
    return client.provider === "codex" || agentComputerUseEnabled(agent) ? {} : { computerUse: false };
  }

  #mcpAgentParam(agent: AgentSummary, client: AgentClient): { openbotAgentId?: string } {
    return client.provider === "codex" ? {} : { openbotAgentId: agent.id };
  }

  #withoutMcpServersParam(client: AgentClient, publicThreadId: string): { withoutMcpServers?: true } {
    return client.provider !== "codex" && this.#mcpTaskThread(publicThreadId) ? { withoutMcpServers: true } : {};
  }

  #channelToolsParam(client: AgentClient, publicThreadId: string): { channelTools?: true } {
    return (client.provider === "claude" || client.provider === "grok") &&
      this.#conversation.channelForThread(publicThreadId) !== null
      ? { channelTools: true }
      : {};
  }

  readonly #hasCurrentSessionSetup = Effect.fn("ThreadLifecycle.hasCurrentSessionSetup")(function* (
    this: ThreadLifecycle,
    agent: AgentSummary,
    client: AgentClient,
    sessionId: string,
  ) {
    if (client.provider === "codex")
      return (
        (yield* this.hasCurrentToolsEffect(agent, client, sessionId)) &&
        (yield* codexKeepsModelProvider(client, sessionId))
      );
    if (instructionsFixedAtStart(client)) return yield* this.#hasCurrentInstructions(agent, client, sessionId);
    if (!client.mcpToolsFixedAtStart?.(sessionId) || this.#conversation.loadedClientFor(sessionId) === client)
      return true;
    const fingerprint = yield* threadStep(() =>
      this.#mcpSetFingerprint(
        this.#agentMcpServers(agent, this.#conversation.publicThreadId(agent.id, sessionId)),
        this.#toolRuntimes(),
      ),
    );
    return yield* this.#manifestMatches(sessionId, fingerprint);
  });

  readonly #hasCurrentInstructions = Effect.fn("ThreadLifecycle.hasCurrentInstructions")(function* (
    this: ThreadLifecycle,
    agent: AgentSummary,
    client: AgentClient,
    sessionId: string,
  ) {
    if (this.#activeTurnOf(agent.id, this.#conversation.publicThreadId(agent.id, sessionId)) !== null) return true;
    if (client.backgroundWorkThreads?.().includes(sessionId)) return true;
    const instructionsFile = yield* this.#instructionsFile(agent, client);
    return yield* this.#manifestMatches(sessionId, instructionsFingerprint(instructionsFile));
  });

  readonly #manifestMatches = Effect.fn("ThreadLifecycle.manifestMatches")(function* (
    this: ThreadLifecycle,
    sessionId: string,
    fingerprint: string,
  ) {
    const stored = yield* Effect.result(threadIo(() => readFile(this.toolManifestPath(sessionId), "utf8")));
    if (Result.isSuccess(stored)) return stored.success.split("\n", 1)[0] === fingerprint;
    if (!missingSessionFile(stored.failure.cause)) return yield* stored.failure;
    yield* this.#writeToolManifest(sessionId, fingerprint, []);
    return true;
  });

  #mcpSetFingerprint(configs: readonly McpServerConfig[], toolRuntimes: McpToolRuntimes): string {
    const rows = configs.filter(
      (config) => config.id !== COMPUTER_USE_MCP_SERVER_ID && config.id !== GITHUB_CONNECTOR_MCP_SERVER_ID,
    );
    const { binDirectories, commandAliases } = toolRuntimes;
    return createHash("sha256")
      .update(
        JSON.stringify([mcpFingerprintValues(rows), this.#mcpProxiedServerIds(rows), [binDirectories, commandAliases]]),
      )
      .digest("hex");
  }

  private readonly hasCurrentToolsEffect = Effect.fn("ThreadLifecycle.hasCurrentTools")(function* (
    this: ThreadLifecycle,
    owner: AgentSummary,
    client: AgentClient,
    sessionId: string,
  ) {
    const stored = yield* Effect.result(threadIo(() => readFile(this.toolManifestPath(sessionId), "utf8")));
    if (Result.isFailure(stored)) {
      if (missingSessionFile(stored.failure.cause)) return false;
      return yield* stored.failure;
    }
    const publicThreadId = this.#conversation.publicThreadId(owner.id, sessionId);
    const agent = this.withThreadFolders(owner, publicThreadId);
    yield* checkAgentFolders(agent);
    const configs = this.#agentMcpServers(agent, publicThreadId);
    const toolRuntimes = this.#toolRuntimes();
    const own = yield* this.codexOwnServersEffect(client, configs, toolRuntimes);
    const proxy = yield* this.#proxyFingerprint(configs);
    const environment = this.#agentEnvironment(agent.id);
    const section = this.#sectionTeammates(agent.id);
    const approvals = this.#toolApprovals(configs, own);
    const instructionsFile = yield* this.#instructionsFile(agent, client);
    const [storedFingerprint, storedApprovals, ...storedTexts] = stored.success.split("\n");
    const fingerprintWith = (
      sessionApprovals: CodexToolApprovals,
      profileInFingerprint?: Parameters<ThreadLifecycle["toolFingerprint"]>[7],
    ) =>
      this.toolFingerprint(
        agent,
        configs,
        own,
        sessionApprovals,
        toolRuntimes,
        environment,
        proxy,
        profileInFingerprint,
      );
    const matchesOlderFormat = (sessionApprovals: CodexToolApprovals) =>
      [null, ...(section ? [section] : [])].some(
        (olderSection) =>
          storedFingerprint === fingerprintWith(sessionApprovals, { instructionsFile, section: olderSection }),
      );
    const textsFromOlderFormat = () => [
      (storedTexts[0] ?? "") === sharedInstructionsFingerprint(this.#sharedInstructions())
        ? AS_STARTED
        : CHANGED_SINCE_START,
      AS_STARTED,
    ];
    const fingerprint = yield* threadStep(() => fingerprintWith(approvals));
    if (storedFingerprint === fingerprint) return true;
    if (yield* threadStep(() => matchesOlderFormat(approvals))) {
      yield* this.#writeToolManifest(sessionId, fingerprint, approvals, textsFromOlderFormat());
      return true;
    }
    if (storedApprovals === undefined) return false;
    const sessionApprovals = yield* threadStep(() => decodeToolApprovals(JSON.parse(storedApprovals))).pipe(
      Effect.orElseSucceed(() => null),
    );
    if (!sessionApprovals || approvalRevoked(sessionApprovals, approvals)) return false;
    const currentFormat = yield* threadStep(() => storedFingerprint === fingerprintWith(sessionApprovals));
    if (!currentFormat && !(yield* threadStep(() => matchesOlderFormat(sessionApprovals)))) return false;
    yield* this.#writeToolManifest(
      sessionId,
      fingerprint,
      approvals,
      currentFormat ? storedTexts : textsFromOlderFormat(),
    );
    return true;
  });

  readonly #codexSessionContext = Effect.fn("ThreadLifecycle.codexSessionContext")(function* (
    this: ThreadLifecycle,
    client: AgentClient,
    sessionId: string,
    params: DynamicRecord,
  ) {
    if (!this.#agentContextUpdates(client)) return {};
    const stored = yield* Effect.result(threadIo(() => readFile(this.toolManifestPath(sessionId), "utf8")));
    if (Result.isFailure(stored) && !missingSessionFile(stored.failure.cause)) return yield* stored.failure;
    const [fingerprint = "", approvals = "", ...states] = Result.isSuccess(stored) ? stored.success.split("\n") : [];
    const known = states.length === SESSION_TEXTS;
    const next = sessionTextStates(params).map((current, index) =>
      states[index] === AS_STARTED || states[index] === current ? current : CHANGED_SINCE_START,
    );
    if (known && next.some((state, index) => state !== states[index]))
      yield* threadIo(() =>
        writeFile(this.toolManifestPath(sessionId), [fingerprint, approvals, ...next].join("\n"), { mode: 0o600 }),
      );
    const [context, file] = next;
    return {
      agentContextInSession: known && context !== CHANGED_SINCE_START,
      instructionsFileInSession: known && file !== CHANGED_SINCE_START,
    };
  });

  #instructions(
    agent: AgentSummary,
    client: AgentClient,
    section: SectionTeammates | null,
    homeSkills: readonly HomeSkill[],
    sideThread: boolean,
    mcpServers: readonly McpServerConfig[],
    instructionsFile: InstructionsFileInPrompt,
    workspaceSkills: readonly string[],
    sharedRoot: string,
    folders: readonly string[],
    mcpTask: boolean,
    reactionsRefused: boolean,
    smallPaymentInstruction?: readonly string[],
  ): DynamicRecord {
    const memoryEnabled = agentOpenBotMemoryActive(agent);
    const externalMemory = agentExternalMemory(agent);
    const memories = memoryEnabled ? this.#memories.essentialFor(agent.id) : [];
    const mcpToolsByToolCall = mcpToolCallFallback(client, agent.model);
    const options = {
      folders,
      computerUseNotReady: agentComputerUseEnabled(agent) && !hasComputerUse(mcpServers),
      mcpTask,
      sideThread,
      reactionsRefused,
      passwordVault: this.#passwordVaultConnected(),
      vaultItems: this.#vaultItems(agent.id),
      serverHost: this.#serverHost,
      godotGames: this.#godotGames,
      hostedStorageGb: this.#hostedStorageGb(),
      agentCursorDrawn: this.#agentCursorDrawn,
      computerUseOnWayland: this.#computerUseOnWayland,
      computerUseInputRefused: this.#computerUseInputRefused(),
      computerUseForegroundInput: this.#computerUseForegroundInput,
      responseStyle: isGameStudioProfile(agent.description) ? ("natural" as const) : this.#responseStyle(),
      sharedInstructions: this.#sharedInstructions(),
      ...(smallPaymentInstruction?.length ? { smallPaymentInstruction } : {}),
      memoryReview: this.#memoryReview(),
      skillRevision: this.#skillRevision(),
      memoryLimit: this.#memories.limit(),
      storedMemoryCount: this.#memories.listFor(agent.id).length,
      memoriesInTurns: memoryEnabled && client.turnContext === true,
      teammatesInTurns: client.turnContext === true,
      savedLoginsInTurns: client.turnContext === true,
      instructionsFileInTurns: this.#instructionsFileInTurns(client),
      agentContextInTurns: this.#agentContextInTurns(client),
      agentContextUpdates: this.#agentContextUpdates(client),
      sectionTeammates: section,
      homeSkills,
      workspaceSkills,
      mcpApps: mcpServers.some((config) => config.id !== COMPUTER_USE_MCP_SERVER_ID),
      higgsfieldApp: mcpServers.some(isHiggsfieldServer),
      deferredMcpServers:
        client.provider === "codex"
          ? searchableMcpServers(mcpServers).map((config) => config.name)
          : client.provider === "opencode"
            ? openCodeMcpServers(mcpServers).map((config) => config.name)
            : client.provider === "grok"
              ? [
                  ...new Set(
                    searchableMcpServers(mcpServers).map(
                      (config) => client.sessionMcpServerName?.(config, agent.workspacePath) ?? config.name,
                    ),
                  ),
                ]
              : mcpToolsByToolCall
                ? mcpServers
                    .filter((config) => mcpFallbackRunsServer(config, agent))
                    .map(
                      (config) =>
                        client.sessionMcpServerName?.(config, agent.workspacePath) ??
                        providerMcpServerName(config.name),
                    )
                : [],
      mcpToolsByToolCall,
      catalogAsMcpTools: client.catalogAsMcpTools?.(agent.model) === true,
      openCodeExecute: client.openCodeExecute?.(agent.model) === true,
      ...(mcpToolsByToolCall ? { toolCatalog: toolCatalogNames(client.provider) } : {}),
      instructionsFileName: instructionsFile.fileName,
      instructionsFile: instructionsFile.file,
    };
    const instructionParts = (partOptions: typeof options) =>
      developerInstructionParts(
        agent,
        sharedRoot,
        memories,
        this.#store.automationRoot,
        this.#store.agentDefaults(),
        partOptions,
      );
    const { instructions, agentContext } = instructionParts(options);
    return client.turnContext === true
      ? {
          developerInstructions: instructions,
          ...(options.memoriesInTurns ? { memoryContext: memoryContext(memories, options) } : {}),
          ...(externalMemory ? { memoryApp: externalMemory.app } : {}),
          sectionTeammates: section,
          savedLogins: options.passwordVault,
          ...(options.instructionsFileInTurns ? { instructionsFile: options.instructionsFile } : {}),
          ...(options.agentContextInTurns ? { agentContext: agentContext.join("\n") } : {}),
          ...(options.agentContextUpdates
            ? {
                agentContext: [
                  REPLACES_START_CONTEXT,
                  ...instructionParts({ ...options, agentContextInTurns: true }).agentContext,
                ].join("\n"),
                instructionsFile: instructionsFile.found,
              }
            : {}),
          ...(options.responseStyle === "natural" && takesTurnStyleReminder(client.provider)
            ? { turnStyleReminder: true }
            : {}),
        }
      : { developerInstructions: instructions };
  }

  readonly #homeSkills = Effect.fn("ThreadLifecycle.homeSkills")(function* (agent: AgentSummary, client: AgentClient) {
    const descriptor = agentProviderDescriptor(client.provider);
    if (descriptor.homeSkills !== "instructions") return [];
    const read = new Set<string>();
    for (const folder of client.skillFolders?.(agent.model) ?? descriptor.skillFolders)
      for (const name of yield* skillFolderNames(join(agent.workspacePath, folder))) read.add(name);
    return (yield* listHomeSkills(MAX_SESSION_HOME_SKILLS)).filter((skill) => !read.has(skill.slug));
  });

  readonly #workspaceSkills = Effect.fn("ThreadLifecycle.workspaceSkills")(function* (
    agent: AgentSummary,
    client: AgentClient,
  ) {
    const named = client.provider === "codex" || agentProviderDescriptor(client.provider).homeSkills === "instructions";
    if (!named) return [];
    return yield* userSkillFolderNames(join(agent.workspacePath, ".agents", "skills"));
  });

  readonly #instructionsFile = Effect.fn("ThreadLifecycle.instructionsFile")(function* (
    agent: AgentSummary,
    client: AgentClient,
  ) {
    const enforced = workspaceAccessEnforced(agent);
    const read =
      client.provider === "claude" && enforced
        ? []
        : agentProviderDescriptor(client.provider).workspaceInstructionFiles;
    const file = yield* promptInstructionsFile(agent.workspacePath, read);
    const sent = file && !file.readByCli ? file : null;
    const cliReadsProjectFiles = client.provider === "claude" && !enforced;
    const missing = cliReadsProjectFiles ? yield* missingInstructionFileNames(agent.workspacePath) : [];
    return {
      fileName: file?.fileName ?? "AGENTS.md",
      found: file,
      file: sent,
      hiddenFromCli: cliReadsProjectFiles
        ? AGENT_INSTRUCTION_FILE_NAMES.filter(
            (fileName) => !read.includes(fileName) && (sent?.fileName === fileName || missing.includes(fileName)),
          )
        : [],
    } satisfies InstructionsFileInPrompt;
  });

  #excludedInstructionFilesParam(instructionsFile: InstructionsFileInPrompt): {
    excludedInstructionFiles?: AgentInstructionFileName[];
  } {
    return instructionsFile.hiddenFromCli.length > 0
      ? { excludedInstructionFiles: instructionsFile.hiddenFromCli }
      : {};
  }

  readonly threadParams = Effect.fn("ThreadLifecycle.threadParams")(function* (
    this: ThreadLifecycle,
    agent: AgentSummary,
    client: AgentClient,
    externalThreadId: string,
  ) {
    return (yield* this.#resumeParams(agent, client, externalThreadId)).params;
  }).bind(this);

  readonly #resumeParams = Effect.fn("ThreadLifecycle.resumeParams")(function* (
    this: ThreadLifecycle,
    owner: AgentSummary,
    client: AgentClient,
    externalThreadId: string,
    smallPaymentSnapshot?: SmallPaymentPolicyRuntimeSnapshot | null,
  ): Effect.fn.Return<{ mcpServers: readonly McpServerConfig[]; params: DynamicRecord }, ThreadOperationFailed> {
    const publicThreadId = this.#conversation.publicThreadId(owner.id, externalThreadId);
    const agent = this.withThreadFolders(owner, publicThreadId);
    yield* checkAgentFolders(agent);
    const configs = this.#agentMcpServers(agent, publicThreadId);
    const toolRuntimes = this.#toolRuntimes();
    const instructionsFile = yield* this.#instructionsFile(agent, client);
    const { sharedRoot, ...workspace } = yield* providerWorkspace(
      agent,
      client.provider,
      this.#store.sharedRoot,
      this.writeAreas(),
    ).pipe(toThreadOperationFailed);
    const params: DynamicRecord = {
      threadId: externalThreadId,
      model: agent.model,
      effort: agent.reasoningEffort,
      ...workspace,
      approvalPolicy: this.approvalPolicy(agent),
      approvalsReviewer: this.approvalsReviewer(client),
      sandbox: codexSandboxMode(agent),
      ...this.#workspaceOnlyParam(agent, client),
      ...this.#computerUseParam(agent, client),
      ...this.#mcpAgentParam(agent, client),
      ...this.#withoutMcpServersParam(client, publicThreadId),
      ...this.#channelToolsParam(client, publicThreadId),
      ...this.#excludedInstructionFilesParam(instructionsFile),
      ...this.#instructions(
        { ...agent, workspacePath: workspace.cwd },
        client,
        this.#sectionTeammates(agent.id),
        yield* this.#homeSkills(agent, client),
        this.#runsBesideOwnChat(agent, publicThreadId),
        configs,
        instructionsFile,
        yield* this.#workspaceSkills(agent, client),
        sharedRoot,
        [...new Set([...workspace.runtimeWorkspaceRoots.slice(2), ...unwritableAgentFolders(agent)])],
        this.#mcpTaskThread(publicThreadId),
        this.#conversation.isExecutionThread(publicThreadId),
        this.#smallPaymentInstructionForThread(agent, publicThreadId, false, smallPaymentSnapshot),
      ),
      ...(client.provider === "codex" ? {} : { dynamicTools: visibleDynamicTools(client.provider) }),
      ...(yield* this.codexConfigEffect(
        agent,
        client,
        configs,
        yield* this.codexOwnServersEffect(client, configs, toolRuntimes),
        toolRuntimes,
        this.#agentEnvironment(agent.id),
        workspace.runtimeWorkspaceRoots,
      )),
    };
    return { mcpServers: configs, params };
  }).bind(this);

  readonly resumeThread = Effect.fn("ThreadLifecycle.resumeThread")(function* (
    this: ThreadLifecycle,
    agent: AgentSummary,
    client: AgentClient,
    externalThreadId: string,
  ) {
    const releasing = this.#idleReleases.get(externalThreadId);
    if (releasing) yield* Deferred.await(releasing);
    if (client.provider === "codex") yield* this.#archiveRetries.forget(externalThreadId);
    this.#conversation.bindThread(externalThreadId, agent.id);
    const publicThreadId = this.#conversation.publicThreadId(agent.id, externalThreadId);
    const givenContext = yield* this.#turnContextKey(agent, client, publicThreadId);
    yield* this.#approvalsReviewers.refresh(client);
    const smallPaymentSnapshot = this.#smallPaymentPolicy?.() ?? null;
    const givenPolicyFingerprint = smallPaymentSnapshot?.fingerprint ?? null;
    const givenPolicyActive =
      this.#smallPaymentInstructionForThread(agent, publicThreadId, false, smallPaymentSnapshot) !== undefined;
    const { mcpServers, params: threadParams } = yield* this.#resumeParams(
      agent,
      client,
      externalThreadId,
      smallPaymentSnapshot,
    );
    const routine = this.#hooks.isRoutineThread(publicThreadId);
    if (!routine) this.#conversation.registerChatSession(externalThreadId);
    const sessionParams = {
      ...threadParams,
      ...(yield* this.#codexSessionContext(client, externalThreadId, threadParams)),
    };
    const params = routine ? this.#routineParams(agent.id, sessionParams) : sessionParams;
    const resumed = yield* Effect.result(requestResume(client, params).pipe(toThreadOperationFailed));
    let response: DynamicRecord;
    if (Result.isFailure(resumed)) {
      if (client.provider !== "codex" || !isArchivedThreadError(resumed.failure.cause)) return yield* resumed.failure;
      const unarchived = yield* Effect.result(
        client
          .request("thread/unarchive", { threadId: externalThreadId }, decodeRecordResponse)
          .pipe(toThreadOperationFailed),
      );
      if (Result.isFailure(unarchived) && !isMissingProviderSessionError(unarchived.failure.cause, client.provider))
        return yield* unarchived.failure;
      const retried = yield* Effect.result(requestResume(client, params).pipe(toThreadOperationFailed));
      if (Result.isFailure(retried)) {
        const stillArchived = isArchivedThreadError(retried.failure.cause);
        return yield* Result.isFailure(unarchived) && stillArchived ? unarchived.failure : retried.failure;
      }
      response = retried.success;
    } else response = resumed.success;
    this.#rememberTurnContext(client, externalThreadId, givenContext);
    this.#rememberSmallPaymentPolicy(externalThreadId, givenPolicyFingerprint, givenPolicyActive);
    this.#conversation.markThreadLoaded(externalThreadId, client);
    this.#recordSessionComputerUse(externalThreadId, mcpServers);
    this.#keepSessionStart(externalThreadId, "resumed");
    yield* this.#nameSession(client, externalThreadId, agent, getString(getRecord(response, "thread"), "name"));
    yield* this.#archiveRetries.retry(client);
  }).bind(this);

  readonly dropRefusedProviderSession = Effect.fn("ThreadLifecycle.dropRefusedProviderSession")(function* (
    this: ThreadLifecycle,
    agentId: string,
    externalThreadId: string,
    failedTurnImages: readonly string[] = [],
    refusedFiles: readonly string[] = [],
  ) {
    const publicThreadId = this.#conversation.publicThreadId(agentId, externalThreadId);
    const agent = this.#savedAgentOn(agentId, publicThreadId);
    if (!agent) return;
    yield* this.#releaseProviderSession(externalThreadId);
    this.retireProviderSession(agent, externalThreadId);
    if (failedTurnImages.length > 0) this.#failedTurnImages.set(publicThreadId, failedTurnImages);
    else this.#failedTurnImages.delete(publicThreadId);
    if (refusedFiles.length > 0)
      this.#refusedFiles.set(publicThreadId, newestFiles(this.#refusedFiles.get(publicThreadId) ?? [], refusedFiles));
    this.#hooks.logRecovery(agentId, agent.provider, "replaced");
  }, Effect.uninterruptible).bind(this);

  #savedAgentOn(agentId: string, publicThreadId: string): AgentSummary | undefined {
    const agent = this.#store.list().find((candidate) => candidate.id === agentId);
    return agent && this.#hooks.threadAgent(agent, publicThreadId);
  }

  #canRotate(agent: AgentSummary, publicThreadId: string): boolean {
    return (
      publicThreadId === agent.threadId ||
      this.#channelForThread(publicThreadId) !== null ||
      this.#hooks.isRoutineThread(publicThreadId)
    );
  }

  rotatesSession(agentId: string, externalThreadId: string): boolean {
    const publicThreadId = this.#conversation.publicThreadId(agentId, externalThreadId);
    const agent = this.#savedAgentOn(agentId, publicThreadId);
    if (!agent) return false;
    if (!this.#canRotate(agent, publicThreadId)) return false;
    return (
      this.#store.database.activeProviderSession(publicThreadId, agent.provider)?.externalSessionId === externalThreadId
    );
  }

  readonly loadExistingSession = Effect.fn("ThreadLifecycle.loadExistingSession")(function* (
    this: ThreadLifecycle,
    agentId: string,
    client: AgentClient,
    externalThreadId: string,
  ) {
    const publicThreadId = this.#conversation.publicThreadId(agentId, externalThreadId);
    const agent = this.#savedAgentOn(agentId, publicThreadId);
    if (!agent) return false;
    if (!(yield* this.#hasCurrentSessionSetup(agent, client, externalThreadId))) return false;
    const resumed = yield* Effect.result(
      Effect.acquireUseRelease(
        Effect.sync(() => this.holdRuntimeRefresh(agentId, this.#conversation.isSideThread(publicThreadId))),
        () => this.resumeThread(agent, client, externalThreadId),
        (release) => Effect.sync(release),
      ),
    );
    if (Result.isSuccess(resumed)) return true;
    if (isMissingProviderSessionError(resumed.failure.cause, client.provider)) return false;
    return yield* resumed.failure;
  }, Effect.uninterruptible).bind(this);

  readonly rotateProviderSession = Effect.fn("ThreadLifecycle.rotateProviderSession")(function* (
    this: ThreadLifecycle,
    agentId: string,
    client: AgentClient,
    externalThreadId: string,
  ) {
    const publicThreadId = this.#conversation.publicThreadId(agentId, externalThreadId);
    const agent = this.#savedAgentOn(agentId, publicThreadId);
    if (!agent) return null;
    if (!this.#canRotate(agent, publicThreadId)) return null;
    const session = this.#store.database.activeProviderSession(publicThreadId, client.provider);
    if (session?.externalSessionId !== externalThreadId) return null;
    const steps = yield* this.readWorkSteps(session);
    if (steps !== null) yield* this.saveWorkSteps(session, steps);
    yield* this.#releaseProviderSession(externalThreadId);
    this.retireProviderSession(agent, externalThreadId);
    return yield* this.startProviderThread(agent, client, publicThreadId);
  }, Effect.uninterruptible).bind(this);

  readonly adoptCompactedSession = Effect.fn("ThreadLifecycle.adoptCompactedSession")(function* (
    this: ThreadLifecycle,
    agentId: string,
    client: AgentClient,
    externalThreadId: string,
    requested: boolean,
  ) {
    const apply = client.applyPreparedCompaction?.bind(client);
    const publicThreadId = this.#conversation.publicThreadId(agentId, externalThreadId);
    const agent = this.#savedAgentOn(agentId, publicThreadId);
    if (!apply || !agent || agent.provider !== client.provider) return null;
    const session = this.#store.database.activeProviderSession(publicThreadId, client.provider);
    if (session?.externalSessionId !== externalThreadId) return null;
    const applied = yield* apply(externalThreadId, requested).pipe(toThreadOperationFailed);
    if (!applied) return null;
    const next = applied.externalThreadId;
    const handoff = this.#pendingHandoffs.get(externalThreadId);
    yield* threadStep(() => {
      this.#bindSession(agent, client, publicThreadId, next);
    });
    this.#hooks.endThreadWork(externalThreadId);
    this.#conversation.bindThread(next, agent.id, publicThreadId);
    this.#conversation.unbindThread(externalThreadId);
    this.#conversation.unloadThread(externalThreadId);
    yield* this.#releaseProviderSession(externalThreadId, client);
    this.#pendingHandoffs.delete(externalThreadId);
    this.#routineSources.delete(externalThreadId);
    this.#compaction.adoptSession(agent.id, externalThreadId, next, applied.contextTokens);
    if (handoff !== undefined)
      yield* this.#handoffWrites.withPermit(
        Effect.gen({ self: this }, function* () {
          yield* threadIo(() => writeFile(this.handoffPath(next), handoff, { mode: 0o600 }));
          this.#pendingHandoffs.set(next, handoff);
          yield* threadIo(() => rm(this.handoffPath(externalThreadId), { force: true }));
        }),
      );
    yield* this.resumeThread(agent, client, next);
    this.#conversation.bindThread(next, agent.id, publicThreadId);
    logger.info("Switched a provider session to its compacted copy.", { provider: client.provider });
    return next;
  }, Effect.uninterruptible).bind(this);

  retireProviderSession(agent: AgentSummary, externalThreadId: string): void {
    const publicThreadId = this.#conversation.publicThreadId(agent.id, externalThreadId);
    const session = this.#store.database.activeProviderSession(publicThreadId, agent.provider);
    if (session?.externalSessionId !== externalThreadId) return;
    this.#store.database.deactivateProviderSessions(publicThreadId);
    this.#forgetSession(externalThreadId);
  }

  #forgetSession(externalThreadId: string): void {
    this.#hooks.endThreadWork(externalThreadId);
    this.#conversation.unbindThread(externalThreadId);
    this.#conversation.unloadThread(externalThreadId);
    this.#givenTurnContext.delete(externalThreadId);
    this.#sessionsWithoutComputerUse.delete(externalThreadId);
    this.#sessionsWithRetiredApps.delete(externalThreadId);
    this.#forgetSmallPaymentPolicyState(externalThreadId);
    this.#compaction.forgetThread(externalThreadId);
    this.#pendingHandoffs.delete(externalThreadId);
    this.#routineSources.delete(externalThreadId);
  }

  readonly requestWithArchivedThreadRecovery = Effect.fn("ThreadLifecycle.requestWithArchivedThreadRecovery")(
    function* <T>(
      this: ThreadLifecycle,
      agent: AgentSummary,
      client: AgentClient,
      method: string,
      params: unknown,
      decoder: ResponseDecoder<T>,
      retryParams?: () => unknown,
    ) {
      const response = yield* Effect.result(client.request(method, params, decoder).pipe(toThreadOperationFailed));
      if (Result.isSuccess(response)) return response.success;
      if (client.provider !== "codex" || !isArchivedThreadError(response.failure.cause)) return yield* response.failure;
      const threadId = getString(params, "threadId");
      if (!threadId) return yield* response.failure;
      yield* this.resumeThread(agent, client, threadId);
      const retry = retryParams ? yield* threadStep(retryParams) : params;
      return yield* client.request(method, retry, decoder).pipe(toThreadOperationFailed);
    },
  );

  logRecovery(agentId: string, provider: AgentProvider, outcome: "resumed" | "replaced"): void {
    this.#hooks.logRecovery(agentId, provider, outcome);
  }

  readonly applyPendingRuntimeRefresh = Effect.fn("ThreadLifecycle.applyPendingRuntimeRefresh")(function* (
    this: ThreadLifecycle,
    agent: AgentSummary,
    startingDeliveryIds: ReadonlySet<string> = new Set(),
  ) {
    if (this.#settingResetWaits(agent) && !this.runtimeRefreshPending(agent.id)) this.#requestRuntimeRefresh(agent);
    const pending = this.#pendingRuntimeRefreshes.get(agent.id);
    if (pending) yield* pending.lock.withPermit(this.#refreshPendingSessions(agent, pending, startingDeliveryIds));
    yield* this.#reconnectTestedChats(agent, startingDeliveryIds);
  }, Effect.uninterruptible).bind(this);

  #mayRefreshSessions(agent: AgentSummary, startingDeliveryIds: ReadonlySet<string>): boolean {
    if (!this.#compaction.mayDrain(agent.id) || this.#pendingStarts.has(agent.id)) return false;
    const unconfirmed = this.#mailbox.startingDeliveriesForAgent(agent.id);
    return unconfirmed.every(({ delivery }) => startingDeliveryIds.has(delivery.id));
  }

  readonly #refreshPendingSessions = Effect.fn("ThreadLifecycle.refreshPendingSessions")(function* (
    this: ThreadLifecycle,
    agent: AgentSummary,
    pending: PendingRuntimeRefresh,
    startingDeliveryIds: ReadonlySet<string>,
  ) {
    if (!this.#mayRefreshSessions(agent, startingDeliveryIds)) return;
    const reloadProvider = RUNTIME_RELOADED_ON_RESUME.has(agent.provider) ? agent.provider : null;
    const waitsForBackground = reloadProvider !== null && !this.#mcpRuntimeRefreshes.has(agent.id);
    for (const [threadId, session] of pending.sessions) {
      const keeps = session.provider !== "codex" && keepsSession(pending, threadId);
      const busy =
        this.#activeTurnOf(agent.id, threadId) ||
        (keeps && this.#listsBackgroundWork(session.externalSessionId)) ||
        ((keeps || waitsForBackground) && (yield* this.#runsBackgroundWork(threadId)));
      if (this.#pendingRuntimeRefreshes.get(agent.id) !== pending) return;
      if (this.#store.database.activeProviderSession(threadId, session.provider)?.id === session.id) {
        if (busy) continue;
        yield* this.#refreshThreadRuntime(threadId, keeps ? session.provider : reloadProvider);
      }
      pending.sessions.delete(threadId);
    }
    if (pending.sessions.size === 0 && this.#pendingRuntimeRefreshes.get(agent.id) === pending) {
      this.#pendingRuntimeRefreshes.delete(agent.id);
      this.#mcpRuntimeRefreshes.delete(agent.id);
      this.#store.clearSessionSettingReset(agent.id, sessionSettingsIdentity(agent));
    }
  });

  #listsBackgroundWork(externalThreadId: string): boolean {
    const client = this.#conversation.openClientFor(externalThreadId);
    return client?.backgroundWorkThreads?.().includes(externalThreadId) === true;
  }

  readonly runsBackgroundWorkIn = Effect.fn("ThreadLifecycle.runsBackgroundWorkIn")(function* (
    this: ThreadLifecycle,
    threadIds: readonly string[],
  ) {
    for (const threadId of threadIds)
      if (yield* this.#runsBackgroundWork(threadId, RUNTIME_RELOADED_ON_RESUME)) return true;
    return false;
  }).bind(this);

  readonly #runsBackgroundWork = Effect.fn("ThreadLifecycle.runsBackgroundWork")(function* (
    this: ThreadLifecycle,
    threadId: string,
    providers?: ReadonlySet<AgentProvider>,
  ) {
    for (const session of this.#store.database.listProviderSessions(threadId)) {
      if (session.state !== "active" || (providers && !providers.has(session.provider))) continue;
      const client = this.#conversation.openClientFor(session.externalSessionId);
      if (!client?.holdsBackgroundWork) continue;
      const background = yield* Effect.result(client.holdsBackgroundWork(session.externalSessionId));
      if (Result.isFailure(background) || background.success) return true;
    }
    return false;
  });

  providerContextBusy(agent: AgentSummary): boolean {
    if (!this.#compaction.mayDrain(agent.id) || this.#pendingStarts.has(agent.id)) return true;
    if (this.#mailbox.startingDeliveriesForAgent(agent.id).length > 0) return true;
    return agent.threadId !== null && this.#activeTurnOf(agent.id, agent.threadId) !== null;
  }

  mainContextBusy(agent: AgentSummary): boolean {
    if (this.#pendingMainStarts.has(agent.id)) return true;
    const mainCompacts = this.#compaction
      .heldThreads(agent.id)
      .some(
        (externalThreadId) =>
          !this.#conversation.isSideThread(this.#conversation.publicThreadId(agent.id, externalThreadId)),
      );
    if (mainCompacts || this.#mailbox.startingDeliveriesForAgent(agent.id, null).length > 0) return true;
    return agent.threadId !== null && this.#activeTurnOf(agent.id, agent.threadId) !== null;
  }

  readonly endThreadContext = Effect.fn("ThreadLifecycle.endThreadContext")(function* (
    this: ThreadLifecycle,
    threadId: string,
  ) {
    yield* this.#refreshThreadRuntime(threadId);
    this.#hooks.endThreadContext(threadId);
  }, Effect.uninterruptible).bind(this);

  #activeTurnOf(agentId: string, threadId: string): string | null {
    const snapshot = [...this.#conversation.activeSnapshots()].find(
      ([id, candidate]) => id === agentId && candidate.threadId === threadId,
    )?.[1];
    return snapshot?.activeTurnId ?? this.#store.database.readActiveTurnId(agentId, threadId);
  }

  readonly #refreshThreadRuntime = Effect.fn("ThreadLifecycle.refreshThreadRuntime")(function* (
    this: ThreadLifecycle,
    threadId: string,
    reloadProvider: AgentProvider | null = null,
  ) {
    const sessions = this.#store.database.listProviderSessions(threadId).filter((one) => one.state === "active");
    if (reloadProvider && sessions.length > 0 && sessions.every((one) => one.provider === reloadProvider)) {
      this.#countRuntimeRefresh(threadId);
      for (const session of sessions) {
        yield* this.#releaseProviderSession(session.externalSessionId, undefined, true);
        if (!RUNTIME_RELOADED_ON_RESUME.has(session.provider)) this.#hooks.endThreadWork(session.externalSessionId);
        this.#conversation.unloadThread(session.externalSessionId);
      }
      return;
    }
    this.#failedTurnImages.delete(threadId);
    this.#refusedFiles.delete(threadId);
    this.#refusedSounds.delete(threadId);
    yield* this.endSessions(this.deactivateSessions(threadId));
  }, Effect.uninterruptible);

  #countRuntimeRefresh(threadId: string): void {
    this.#threadRuntimeRefreshes.set(threadId, (this.#threadRuntimeRefreshes.get(threadId) ?? 0) + 1);
  }

  deactivateSessions(threadId: string): ProviderSession[] {
    this.#countRuntimeRefresh(threadId);
    const sessions = this.#store.database.listProviderSessions(threadId).filter((one) => one.state === "active");
    this.#store.database.deactivateProviderSessions(threadId);
    return sessions;
  }

  readonly endSessions = Effect.fn("ThreadLifecycle.endSessions")(function* (
    this: ThreadLifecycle,
    sessions: readonly ProviderSession[],
  ) {
    yield* Effect.forEach(sessions, (session) => this.#endSession(session.externalSessionId), {
      concurrency: "unbounded",
      discard: true,
    });
  }, Effect.uninterruptible).bind(this);

  readonly #endSession = Effect.fn("ThreadLifecycle.endSession")(function* (
    this: ThreadLifecycle,
    externalSessionId: string,
  ) {
    yield* this.#releaseProviderSession(externalSessionId);
    this.#hooks.endThreadWork(externalSessionId);
    this.#conversation.unbindThread(externalSessionId);
    this.#conversation.unloadThread(externalSessionId);
    this.#compaction.forgetThread(externalSessionId);
    this.#pendingHandoffs.delete(externalSessionId);
    this.#routineSources.delete(externalSessionId);
  }, Effect.uninterruptible);

  #bindSession(
    agent: AgentSummary,
    client: AgentClient,
    publicThreadId: string,
    externalSessionId: string,
  ): ProviderSession {
    return publicThreadId === agent.threadId
      ? this.#store.bindProviderSession(agent.id, client.provider, externalSessionId)
      : this.#store.database.bindProviderSession({
          threadId: publicThreadId,
          provider: client.provider,
          externalSessionId,
          model: agent.model,
          effort: agent.reasoningEffort,
        });
  }

  readonly #releaseProviderSession = Effect.fn("ThreadLifecycle.releaseProviderSession")(function* (
    this: ThreadLifecycle,
    externalThreadId: string,
    client: AgentClient | undefined = this.#conversation.openClientFor(externalThreadId),
    resumes = false,
  ) {
    this.#givenTurnContext.delete(externalThreadId);
    this.#sessionsWithoutComputerUse.delete(externalThreadId);
    this.#sessionsWithRetiredApps.delete(externalThreadId);
    if (!resumes) yield* this.#releaseMcpToolSessions(externalThreadId);
    this.#forgetSmallPaymentPolicyState(externalThreadId);
    if (!client?.releaseThread) return;
    yield* client
      .releaseThread(externalThreadId, resumes)
      .pipe(
        Effect.catch((failure) => Effect.sync(() => this.#hooks.logReleaseFailure(client.provider, failure.cause))),
      );
  }, Effect.uninterruptible);

  readonly capturedWorkSteps = Effect.fn("ThreadLifecycle.capturedWorkSteps")(function* (
    this: ThreadLifecycle,
    session: ProviderSession,
  ) {
    let text = yield* Effect.result(threadIo(() => readFile(this.workStepsPath(session.id), "utf8")));
    if (
      Result.isFailure(text) &&
      missingSessionFile(text.failure.cause) &&
      this.#store.database.listProviderSessionIds(session.externalSessionId).every((id) => id === session.id)
    )
      text = yield* Effect.result(
        threadIo(() => readFile(this.legacyWorkStepsPath(session.externalSessionId), "utf8")),
      );
    if (Result.isFailure(text)) {
      if (missingSessionFile(text.failure.cause)) return null;
      this.#hooks.logHandoffReadFailure(session.provider, text.failure.cause);
      return null;
    }
    const decoded = yield* Effect.result(threadStep(() => decodeCapturedSteps(text.success)));
    if (Result.isSuccess(decoded)) return decoded.success;
    this.#hooks.logHandoffReadFailure(session.provider, decoded.failure.cause);
    return null;
  }).bind(this);

  readonly readWorkSteps = Effect.fn("ThreadLifecycle.readWorkSteps")(function* (
    this: ThreadLifecycle,
    session: ProviderSession,
    client: AgentClient | undefined = this.#conversation.loadedClientFor(session.externalSessionId),
  ) {
    if (!client || client.provider !== session.provider) return null;
    return yield* withTimeout(
      readCapturedSteps(client, session.externalSessionId),
      CAPTURE_READ_TIMEOUT_MS,
      "The session to replace could not be read in time.",
    ).pipe(
      Effect.map((steps) => JSON.stringify(Object.fromEntries(steps))),
      Effect.catch((failure) =>
        Effect.sync(() => {
          this.#hooks.logHandoffReadFailure(
            session.provider,
            failure instanceof TimeoutError ? failure : failure.cause,
          );
          return null;
        }),
      ),
    );
  }).bind(this);

  readonly saveWorkSteps = Effect.fn("ThreadLifecycle.saveWorkSteps")(function* (
    this: ThreadLifecycle,
    session: ProviderSession,
    captured: string,
  ) {
    yield* threadIo(() =>
      mkdir(join(this.#store.database.userDataPath, "provider-work-steps", "v2"), { recursive: true, mode: 0o700 }),
    ).pipe(
      Effect.andThen(threadIo(() => writeFile(this.workStepsPath(session.id), captured, { mode: 0o600 }))),
      Effect.catch((failure) => Effect.sync(() => this.#hooks.logHandoffReadFailure(session.provider, failure.cause))),
    );
  }).bind(this);

  readonly #lastSessionWorkSteps = Effect.fn("ThreadLifecycle.lastSessionWorkSteps")(function* (
    this: ThreadLifecycle,
    session: ProviderSession,
    client: AgentClient,
  ) {
    const saved = yield* this.capturedWorkSteps(session);
    if (saved) return saved;
    const steps = yield* this.readWorkSteps(session, client);
    if (steps === null) return null;
    yield* this.saveWorkSteps(session, steps);
    return decodeCapturedSteps(steps);
  });

  #keepsStoppedMessage(agentId: string, threadId: string): boolean {
    return (
      this.#conversation.isTaskThread(threadId) &&
      this.#store.database
        .readAgentHistory(agentId, threadId, { author: "user", limit: 1 })
        .messages.some(({ message }) => stoppedBeforeStart(message))
    );
  }

  readonly buildProviderHandoff = Effect.fn("ThreadLifecycle.buildProviderHandoff")(function* (
    this: ThreadLifecycle,
    agentId: string,
    threadId: string,
    client?: AgentClient,
  ) {
    if (this.#conversation.isExecutionThread(threadId) && !this.#conversation.isTaskThread(threadId)) return null;
    const sessions = this.#store.database.listProviderSessions(threadId);
    const branch = this.#conversation.isTaskThread(threadId) && this.#branchThread(threadId);
    const routine = this.#hooks.isRoutineThread(threadId);
    if (
      sessions.length < 1 &&
      !branch &&
      !routine &&
      !this.#importedHistory(threadId) &&
      !this.#keepsStoppedMessage(agentId, threadId)
    )
      return null;
    const agentNames = agentNamesById(this.#store.list());
    const history = readHandoffHistory(this.#store.database, agentId, threadId, agentNames);
    if (routine) return renderRoutineHistory(history, agentNames);
    const captures = new Map<string, Map<string, string> | null>();
    const steps = new Map<string, string>();
    const turns = new Set<string>();
    for (const row of history.recent) {
      const session = sessions.find((candidate) => candidate.id === row.providerSessionId);
      if (!session || !row.message.turnId) continue;
      const key = `${session.id}:${row.message.turnId}`;
      if (turns.has(key)) continue;
      turns.add(key);
      if (!captures.has(session.id))
        captures.set(
          session.id,
          client && session === sessions.at(-1)
            ? yield* this.#lastSessionWorkSteps(session, client)
            : yield* this.capturedWorkSteps(session),
        );
      const text = captures.get(session.id)?.get(row.message.turnId);
      if (text) steps.set(row.message.id, text);
    }
    return renderProviderHandoff(history, agentNames, steps, {
      branch,
      earlierChat: hasEarlierChat(this.#store.database, agentId, threadId, history.resetMessageId),
    });
  }).bind(this);
}

export class ThreadOperationFailed extends Schema.TaggedError<ThreadOperationFailed>()("ThreadOperationFailed", {
  cause: Schema.Defect(),
}) {}

const { io: threadIo, sync: threadStep, rewrap: toThreadOperationFailed } = causeHelpers(ThreadOperationFailed);

const requestResume = Effect.fn("ThreadLifecycle.requestResume")(function* (client: AgentClient, params: unknown) {
  const deadline = (yield* Clock.currentTimeMillis) + CODEX_HISTORY_LOCK_WAIT_MS;
  let delay = CODEX_HISTORY_LOCK_FIRST_RETRY_MS;
  while (true) {
    const resumed = yield* Effect.result(client.request("thread/resume", params, decodeRecordResponse));
    if (Result.isSuccess(resumed)) return resumed.success;
    const retries =
      client.provider === "codex" &&
      isCodexHistoryLocked(resumed.failure.cause) &&
      (yield* Clock.currentTimeMillis) + delay <= deadline;
    if (!retries) return yield* resumed.failure;
    yield* Effect.sleep(delay);
    delay *= 2;
  }
});

function decodeToolApprovals(value: unknown): CodexToolApprovals | null {
  if (!Array.isArray(value)) return null;
  const approvals: CodexToolApprovals = [];
  for (const entry of value) {
    if (!Array.isArray(entry) || typeof entry[0] !== "string" || !isDynamicRecord(entry[1])) return null;
    approvals.push([entry[0], entry[1]]);
  }
  return approvals;
}

function approvalRevoked(session: CodexToolApprovals, current: CodexToolApprovals): boolean {
  const before = new Map(session);
  const now = new Map(current);
  const changed = session.some(([key, tools]) =>
    Object.entries(tools).some(([tool, setting]) => JSON.stringify(now.get(key)?.[tool]) !== JSON.stringify(setting)),
  );
  return (
    changed ||
    current.some(([key, tools]) =>
      Object.entries(tools).some(
        ([tool, setting]) =>
          before.get(key)?.[tool] === undefined && !(isDynamicRecord(setting) && setting.approval_mode === "approve"),
      ),
    )
  );
}

function keepsSession(refresh: PendingRuntimeRefresh, threadId: string): boolean {
  return refresh.keepsSessions && !refresh.replacedThreads.has(threadId);
}

function instructionsFixedAtStart(client: AgentClient): boolean {
  return client.provider === "hermes";
}

function instructionsFingerprint({ found }: InstructionsFileInPrompt): string {
  return createHash("sha256")
    .update(JSON.stringify(found && [found.fileName, found.text, found.truncated]))
    .digest("hex");
}

function instructionsFileEntries({ fileName, found }: InstructionsFileInPrompt): string[][] {
  return [
    ...(fileName === "AGENTS.md" ? [] : [["instructions-file", fileName]]),
    ...(found?.text ? [["instructions", found.text]] : []),
  ];
}

function sessionTextStates({ agentContext, instructionsFile }: DynamicRecord): string[] {
  return [agentContext, instructionsFile].map(
    (text) => `${AS_STARTED}:${createHash("sha256").update(JSON.stringify(text)).digest("hex")}`,
  );
}

function sharedInstructionsFingerprint({ enabled, aboutUser, rules }: HostSharedInstructions): string {
  const texts = enabled ? [aboutUser.trim(), rules.trim()] : [];
  return texts.some(Boolean) ? createHash("sha256").update(JSON.stringify(texts)).digest("hex") : "";
}

function missingSessionFile(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

const CODEX_REFUSAL_REASON_LIMIT = 180;
const ABSOLUTE_FILE_PATH = /(?<![\w:/.~-])(?:[A-Za-z]:\\|\/)(?:[^\s\\/:"'`]+[\\/])+([^\s\\/:"'`]+)/gu;

function codexRefusalReason(message: string): string | null {
  const reason = message.trim().replace(/\s+/gu, " ");
  if (!reason || isFixedSourceText(reason)) return null;
  return shownFailureDetail(redactText(reason).replace(ABSOLUTE_FILE_PATH, "$1"), CODEX_REFUSAL_REASON_LIMIT);
}

function takesTurnStyleReminder(provider: AgentProvider): boolean {
  return provider === "claude" || runsOnPiClient(provider);
}
