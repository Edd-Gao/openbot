import { createHash, randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import {
  AGENT_PROVIDERS,
  agentProviderDescriptor,
  agentProviderName,
  agentSteersTurns,
  customAgentIdOfModel,
  isKnownAgentProvider,
  providerRunsToolless,
} from "@openbot/contracts/agent-providers";
import { sortConversationMessages } from "@openbot/contracts/conversation-order";
import { CREDIT_MEDIA_PREFERRED_MODELS } from "@openbot/contracts/credit-media";
import { developmentStartingModel } from "@openbot/contracts/development-defaults";
import { type FeedbackFacts, feedbackSentIssue } from "@openbot/contracts/feedback";
import {
  isStudioProject,
  type StudioHistoryInput,
  type StudioShareInput,
  type StudioShareResult,
} from "@openbot/contracts/game-studio";
import { INPUT_LIMITS } from "@openbot/contracts/input-limits";
import type {
  AgentAccessLevel,
  AgentAnalyticsInput,
  AgentApproval,
  AgentEvent,
  AgentMemory,
  AgentMemoryArchiveInput,
  AgentMemorySelection,
  AgentMemorySelectionState,
  AgentModelId,
  AgentModelOption,
  AgentPendingRuntime,
  AgentReasoningEffort,
  AgentRuntimePrompt,
  AgentRuntimeSnapshot,
  AgentSessionSettings,
  AgentStatus,
  AgentSummary,
  AgentTask,
  AgentTaskInput,
  AgentTaskPage,
  AgentTaskReadState,
  AgentTasksSnapshot,
  AgentTaskWindow,
  AgentUsageLimitReturn,
  AgentWaitsSnapshot,
  ArchiveAgentTasksInput,
  ArchivedAgentMemory,
  ArchivedAgentTaskIds,
  ArchivedAgentTasksPage,
  AskSideQuestionInput,
  AttachmentDataInput,
  AvatarImageInput,
  BranchAgentTaskInput,
  CancelMcpSignInInput,
  CapabilityState,
  ChannelMemory,
  ChannelRoutine,
  ChannelRoutineRun,
  CodexLiveVoice,
  CompleteMcpSignInRelayInput,
  ConversationFileSearchPage,
  ConversationMessage,
  ConversationMessageSender,
  ConversationPage,
  ConversationPageAnchor,
  ConversationReadState,
  ConversationSnapshot,
  ConversationWithReadState,
  CreateAgentInput,
  CreateAgentMemoryInput,
  CreateChannelMemoryInput,
  CreateChannelRoutineInput,
  CreateRoutineInput,
  CustomProviderHarness,
  CustomProviderRestart,
  DeleteAgentMemoryInput,
  DeleteChannelMemoryInput,
  DeleteChannelRoutineInput,
  DeleteConversationMessageInput,
  DeleteRoutineInput,
  DeleteSharedTableInput,
  DraftAttachment,
  DuplicateAgentResult,
  EmailSyncStatus,
  GeminiLiveAsk,
  GeminiLiveEvent,
  GeminiLiveSession,
  GeminiLiveStart,
  GenerateAgentProfileInput,
  HiddenAgentsSnapshot,
  HostAnalytics,
  HostAnalyticsInput,
  ListArchivedAgentTasksInput,
  ListChannelRoutineRunsInput,
  ListRoutineModelsInput,
  ListRoutineRunsInput,
  LocalBrowserSecretResponse,
  MarkAgentTaskReadInput,
  McpServerConfig,
  McpSignInAppInput,
  McpSignInAppState,
  McpSignInState,
  McpTestResult,
  MeetModelRequest,
  MessagePinner,
  OpenRequestTime,
  OpenWorkflowBuilderInput,
  PasswordManagerId,
  PinnedMessagesSnapshot,
  ProviderAccountCodeLoginStart,
  ProviderAccountCodeLoginStatus,
  ProviderAccountPoolStrategy,
  ProviderCodeLoginStart,
  ProviderUsageResets,
  QueuedMessageReceipt,
  QueueHold,
  QueueSnapshot,
  ReadAgentTaskAroundInput,
  ReadAgentTaskPageInput,
  ReadSharedTableInput,
  RemoveMcpServerInput,
  ReorderQueueInput,
  ResetAgentSessionSettingInput,
  RespondToApprovalInput,
  RespondToBrowserTakeoverInput,
  RespondToPromptInput,
  RetentionPolicy,
  RetentionPreview,
  Routine,
  RoutineCalendarOwner,
  RoutineModelChoice,
  RoutineModelEntry,
  RoutineRun,
  RunQueuedMessageAsTaskInput,
  SaveAgentProfileInput,
  SaveAgentProfileResult,
  SaveMcpServerInput,
  SaveMcpSignInAppInput,
  SaveSkillSuggestionInput,
  SendMessageInput,
  SendWorkflowBuilderInput,
  SentMessageStats,
  SetAgentHiddenInput,
  SetAgentMemoryInclusionInput,
  SetAgentSessionSettingInput,
  SetMcpServerEnabledInput,
  SetMessagePinnedInput,
  SetMessageReactionInput,
  SetRoutineModelInput,
  SetThreadModelInput,
  SetWorkflowBuilderRuntimeInput,
  SharedTable,
  SidebarLayoutSnapshot,
  SidebarSection,
  SignOutMcpServerInput,
  StartAgentTaskInput,
  SteerQueuedMessageInput,
  TestChannelRoutineInput,
  TestMcpServerInput,
  TestRoutineInput,
  ThreadModelChoice,
  UpdateAgentInput,
  UpdateAgentMemoryInput,
  UpdateChannelMemoryInput,
  UpdateChannelRoutineInput,
  UpdateQueuedMessageInput,
  UpdateRoutineInput,
  VoiceLiveEvent,
  VoiceLiveSession,
  WithdrawFeedbackInput,
  WithdrawFeedbackResult,
  WorkflowBuilderSession,
} from "@openbot/contracts/ipc";
import {
  AGENT_MEMORY_APPS,
  AGENT_TASK_LIMIT_DEFAULT,
  type AgentBackupModelChoice,
  type AgentDefaults,
  type AgentModelChoice,
  agentAutomationAllowed,
  agentBrowserProfile,
  agentComputerUseEnabled,
  agentMemoryAppServerId,
  agentNewChatAllowed,
  agentOpenBotMemoryActive,
  agentTaskLimit,
  type BusyMessageMode,
  browserAppLinks,
  browserElementNotes,
  browserHttpSignInPrompts,
  CHANNEL_WAIT_SERVICE_NAME_LIMIT,
  COMPUTER_USE_MCP_SERVER_ID,
  COMPUTER_USE_MCP_SERVER_NAME,
  CONTEXT_RESET_ITEM_TYPE,
  type CreditsHold,
  DEFAULT_BUSY_MESSAGE_MODE,
  DEFAULT_CUSTOM_PROVIDER_HARNESS,
  DEFAULT_PROVIDER_ACCOUNT_ID,
  DEFAULT_RESPONSE_STYLE,
  DEFAULT_RETENTION_POLICY,
  GITHUB_CONNECTOR_MCP_SERVER_ID,
  GITHUB_CONNECTOR_MCP_SERVER_NAME,
  type HostSharedInstructions,
  isAgentAnswer,
  isContextResetMarker,
  isCustomProviderHarness,
  isProviderEnvironmentProvider,
  isQueueWorkHold,
  isWorkflowBuilderAgentId,
  type MacPermissionId,
  type McpServerAccess,
  type MediaApprovalCreditsSetting,
  type MediaApprovalOffer,
  MODEL_SWITCH_ITEM_TYPES,
  type ModelSwitchReason,
  poolsProviderAccounts,
  type QueueSteerFallback,
  type RespondToCreditsHoldInput,
  type RespondToMediaApprovalInput,
  type ResponseStyle,
  type RetryTurnInput,
  ROUTINE_REPORTED_ANSWER_ITEM_TYPE,
  type ServerRecap,
  type SkillLearningMode,
  sameAgentBrowserProfile,
  sameAgentModelChoice,
  savedCustomModelId,
  type TeamRole,
  TURN_RETRY_MODEL_LIMIT,
  type TurnRetryOffer,
  WORKFLOW_BUILDER_AGENT_ID,
  WORKFLOW_CATALOG_PROVIDERS,
  WORKFLOW_MEDIA_CATALOG_MAX,
  WORKFLOW_MEDIA_SERVICE_ACCOUNT_MAX,
  WORKFLOW_MEDIA_SERVICE_ACCOUNT_NAME_MAX,
  WORKFLOWS_USAGE_ID,
  type WorkflowCatalogProvider,
  type WorkflowCatalogSource,
  type WorkflowMediaCatalog,
  type WorkflowMediaCredits,
  type WorkflowMediaPrice,
  type WorkflowMediaPriceRequest,
  type WorkflowMediaProvider,
  type WorkflowMediaProviders,
  type WorkflowMediaSpecs,
  type WorkflowStepStartWait,
  withDashboardPageLinkTitles,
  withoutWorkflowBuilder,
  workflowBuilderText,
  workflowCatalogSource,
  workspaceAccessEnforced,
} from "@openbot/contracts/ipc";
import { OUTLOOK_MAIL_MCP_URL } from "@openbot/contracts/outlook-mcp";
import type { DynamicRecord } from "@openbot/contracts/runtime-values";
import { isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import type { StudioAppInput, StudioAppResult } from "@openbot/contracts/studio-apps";
import { AGENT_THREAD_READS_LIMIT } from "@openbot/contracts/team-protocol/agent-thread-reads-v1";
import type { AttentionQueueItem } from "@openbot/contracts/team-protocol/attention-queue-v1";
import { browserPermissionRequests } from "@openbot/contracts/team-protocol/browser-permissions-v1";
import { CLAUDE_API_KEY_ACCOUNT_ID } from "@openbot/contracts/team-protocol/claude-api-key-v1";
import type { ClientComputerInfo } from "@openbot/contracts/team-protocol/client-computer-v1";
import { ContextCompactRefusedError } from "@openbot/contracts/team-protocol/context-compact-v1";
import { ContextResetBusyError } from "@openbot/contracts/team-protocol/context-reset-v1";
import {
  MODEL_SWITCH_ERROR_MODEL_LIMIT,
  MODEL_SWITCH_ERROR_REASON_LIMIT,
} from "@openbot/contracts/team-protocol/model-switch-error-v1";
import type { ProviderAccountsPart } from "@openbot/contracts/team-protocol/provider-accounts-events-v1";
import type { QueueEditRequest } from "@openbot/contracts/team-protocol/queue-edit-v1";
import type { RunningTurnStepsEvent } from "@openbot/contracts/team-protocol/running-turn-steps-v1";
import type { SpokenReplyEvent } from "@openbot/contracts/team-protocol/spoken-reply-v1";
import { matchingSourceKeys, type SourceMessages, sourceText, sourceTextValues } from "@openbot/i18n/source";
import { createOpenBotLogger, redactText, toLogValue } from "@openbot/logging";
import { meetCommand } from "@openbot/team-client/meet-transcript";
import { workflowMediaCreditsOf, workflowMediaProvidersOf } from "@openbot/team-client/workflow-decoding";
import { type CauseCode, classifyFailure, isCauseCode } from "@openbot/telemetry";
import {
  Cause,
  Deferred,
  Duration,
  Effect,
  Exit,
  Fiber,
  Option,
  Result,
  Schedule,
  Schema,
  Scope,
  Semaphore,
} from "effect";
import { ACP_SESSION_PROCESS_START_TIMEOUT_MS } from "./acp-client";
import { PARTIAL_LIST_RECHECK_MS } from "./acp-flavor";
import type { AgentFolderGrants } from "./agent/agent-folders-tool";
import { AgentMemories } from "./agent/agent-memories";
import { refreshRenamedAgentPreviews } from "./agent/agent-previews";
import {
  AgentRemoval,
  AgentRemovalFailed,
  type DeletedChat,
  isFolderAccessRefused,
  type ProviderHistoryChoice,
} from "./agent/agent-removal";
import { AgentSettingsRefused, WorkspaceModelUnavailable } from "./agent/agent-settings-refused";
import { automaticApiReference } from "./agent/api-reference";
import { type AgentAppLinks, agentChatUrl } from "./agent/app-links";
import { type ApprovalAutomationPolicy, NO_APPROVAL_AUTOMATION } from "./agent/approval-automation";
import { AttachmentGateway } from "./agent/attachment-gateway";
import { AGENT_ATTACHMENT_ITEM_TYPE, buildAttentionQueue } from "./agent/attention-queue";
import {
  type AgentPersonWait,
  type ApprovalResponder,
  AttentionRegistry,
  type LateAnswerKind,
  type LocalAttentionResponse,
  type PromptResponder,
  type WorkflowStepCard,
} from "./agent/attention-registry";
import type { AvatarImageDecoder } from "./agent/avatar-file";
import { backgroundModel, checkModel, withBackgroundEffort } from "./agent/background-model";
import { BootRecovery, type DeliveryLane } from "./agent/boot-recovery";
import type { AgentBrowserProfiles } from "./agent/browser-profile-tool";
import { BrowserUploads, type PersonUploadFile } from "./agent/browser-uploads";
import type { ChatVisualPreviewHost } from "./agent/chat-visual-preview";
import type { ClientBrowser } from "./agent/client-browser-tools";
import type { ClientComputer } from "./agent/client-computer-tools";
import { CodexIdleSessions } from "./agent/codex-idle-sessions";
import type { SetCommitCoAuthor } from "./agent/commit-co-author-tool";
import { type ConnectionCheck, connectionCheck, isOfflineDiagnostic } from "./agent/connection-check";
import {
  type CompactionStart,
  ContextCompaction,
  type ContextCompactionReport,
  compactsOnRequest,
} from "./agent/context-compaction";
import { ConversationReader } from "./agent/conversation-reader";
import { ConversationRuntime } from "./agent/conversation-runtime";
import {
  type CreditAsksPerson,
  type CreditMediaReport,
  CreditMediaTools,
  DEFAULT_MEDIA_APPROVAL_CREDITS,
} from "./agent/credit-media-tools";
import { CustomEndpoints, MODEL_REMOVED_RETURN_CAUSE, toEndpointChangeFailed } from "./agent/custom-endpoints";
import type { AgentCustomWidgets } from "./agent/custom-widget-tools";
import type { AgentDashboardPages } from "./agent/dashboard-page-tools";
import type { AgentDashboard } from "./agent/dashboard-tools";
import {
  agentNamesById,
  CURRENT_MESSAGE_SEPARATOR,
  type QueuedWait,
  requestPreview,
  type TagReferenceSource,
} from "./agent/delivery-content";
import { DeltaBuffer } from "./agent/delta-buffer";
import type { SectionTeammates } from "./agent/developer-instructions";
import { DrainScheduler, type TurnInputHooks } from "./agent/drain-scheduler";
import { DuplicationGate, toAgentDuplicationFailed } from "./agent/duplication-gate";
import type { AgentEmail } from "./agent/email-tool";
import type { FailureContext, FailureSignal } from "./agent/failure-signal";
import { FeedbackWithdrawal } from "./agent/feedback-withdrawal";
import {
  FINISH_CHECK_ABORT_POLL,
  type FinishCheckInput,
  FinishCheckResult,
  finishCheckPrompt,
  stepSource,
} from "./agent/finish-check";
import { type GameBuildHost, gameProject } from "./agent/game-build";
import { type GamePlaytestHost, GamePlaytests } from "./agent/game-playtest";
import { type GeminiLiveFetch, GeminiLiveVoice } from "./agent/gemini-live-voice";
import { type AgentHostedSites, HostedSiteCoordinator } from "./agent/hosted-site-coordinator";
import { ImageGenRuntime } from "./agent/image-gen-runtime";
import {
  decodeGeneratedImage,
  type GeneratedMediaKind,
  generatedImageName,
  generatedMediaKind,
  generatedVideoName,
  imageGenerationFailure,
  imageGenerationUsageLimited,
} from "./agent/image-generation";
import type { ImageFitter } from "./agent/image-reader";
import { InstructionsChanges } from "./agent/instructions-changes";
import type { LaneModelHooks, LaneModels } from "./agent/lane-models";
import type { AgentLibraryFolders } from "./agent/library-folder-tools";
import {
  LiveVoice,
  type LiveVoiceOwner,
  type LiveVoiceRelayed,
  type LiveVoiceReply,
  type LiveVoiceStart,
  type LiveVoiceStopped,
} from "./agent/live-voice";
import { LOW_USAGE_RETURN_CAUSE, LowUsageSwitch, type UsageLeft } from "./agent/low-usage-switch";
import { MailboxSync } from "./agent/mailbox-sync";
import { type GitHubConnectorSource, McpGateway, type TestMcpServerOptions } from "./agent/mcp-gateway";
import { agentFallbackMcpServers, type MarketplaceAppServer, mcpServersFromGateway } from "./agent/mcp-tools";
import { AgentMeet, type AgentMeetOptions, isMeetRetryMessage } from "./agent/meet";
import { MeetWork } from "./agent/meet-work";
import { MemoryHold } from "./agent/memory-hold";
import { ASKED_SKILL_QUESTION_LIMIT, MEMORY_REVIEW_MESSAGES, MemoryReview } from "./agent/memory-review";
import { MemoryReviewCursors } from "./agent/memory-review-cursors";
import type { ReviewSkill } from "./agent/memory-review-prompt";
import { MessageDeletion } from "./agent/message-deletion";
import { MessagePins } from "./agent/message-pins";
import {
  creationModel,
  developmentDefaultsApply,
  lightModel,
  type ModelChoice,
  modelUnavailableError,
  type ProviderPreference,
  runnableStartingChoice,
  startingChoice,
  startingEffort,
  startingModel,
  workflowProvider,
} from "./agent/model-choice";
import type { ReturnCheck } from "./agent/model-recovery";
import { providerCanRun } from "./agent/model-tools";
import {
  type AgentFeedback,
  type AgentMessageSteer,
  type AgentServerClaims,
  type McpServerOwnerHooks,
  OpenBotToolRouter,
  type OwnTurnReason,
  type ProviderWait,
} from "./agent/openbot-tool-router";
import { PlanContinuation } from "./agent/plan-continuation";
import { type PoolAccountBlock, poolSignInText } from "./agent/pool-sign-in-text";
import { ProfileClients } from "./agent/profile-clients";
import {
  GenerationUsageLimitError,
  generateProfile,
  generateTextWithoutTools,
  ProfileGenerationFailed,
} from "./agent/profile-generation";
import { ProfileSave, standingProfileChanged, toProfileSaveFailed } from "./agent/profile-save";
import { hasRoom, pickPoolAccount, pickSpreadPoolAccount } from "./agent/provider-account-pool";
import type { ProviderAccountStore } from "./agent/provider-account-store";
import { ProviderAccounts } from "./agent/provider-accounts";
import {
  geminiAppealLink,
  isBalanceDiagnostic,
  isGeminiAccountDisabled,
  isGeminiLocationRefusal,
  isLastingGeminiRefusal,
  isPlanLimitDiagnostic,
  providerResetDelayMs,
  reportedRetryAfter,
  usageLimitCause,
} from "./agent/provider-diagnostics";
import { keepsReasoningEffort, modelsOnSharedLimit } from "./agent/provider-models";
import { providerRefusal } from "./agent/provider-refusal";
import {
  type AgentClientFactory,
  type ProviderIdleRelease,
  ProviderOperationFailed,
  ProviderRuntime,
  toProviderOperationFailed,
} from "./agent/provider-runtime";
import { ProviderSignInWaits } from "./agent/provider-sign-in-waits";
import { ProviderUnavailableError } from "./agent/provider-unavailable";
import { QueueControls } from "./agent/queue-controls";
import { RestartStops, type RestartStopsOptions, type UnfinishedChatWork } from "./agent/restart-stops";
import { runRoutineCheckScript } from "./agent/routine-check-script";
import type { RoutineRunsOn } from "./agent/routine-failure-streak";
import { RoutineModels } from "./agent/routine-models";
import {
  type FollowsUpOwnAnswer,
  isEmptyRunAnswer,
  isNoUpdateAnswer,
  quietRoutineRun,
  quietTeammateDelivery,
  quietTeammateTurnDelivery,
  teammateRequest,
} from "./agent/routine-quiet-runs";
import {
  type RoutineReportCheckInput,
  RoutineReportCheckResult,
  routineReportCheckPrompt,
} from "./agent/routine-report-check";
import { type RoutineReport, RoutineReportRetries } from "./agent/routine-report-retries";
import {
  type RoutineRestCheckInput,
  RoutineRestCheckResult,
  routineDoesRest,
  routineRestCheckPrompt,
} from "./agent/routine-rest-check";
import { answerTurnIds, earlierRunTurnIds } from "./agent/routine-run-answer";
import {
  type RoutineMutationOptions,
  RoutineOperationFailed,
  RoutineScheduler,
  toRoutineOperationFailed,
} from "./agent/routine-scheduler";
import { localTimezone } from "./agent/routine-tools";
import { buildRuntimeSnapshot } from "./agent/runtime-snapshot";
import type { ScreenCaptureHost } from "./agent/screen-capture";
import { SessionSettings } from "./agent/session-settings";
import { generateSetupAgents, SETUP_AGENT_MIN_PROMPTS, setupAgentHistory, setupAgentModel } from "./agent/setup-agents";
import { SIDE_QUESTION_CHAT_MESSAGES, SIDE_QUESTION_PROGRESS_STEPS, sideQuestionPrompt } from "./agent/side-question";
import type { AgentSidebar, AgentSidebarUnpin } from "./agent/sidebar-tools";
import { SilentTurns } from "./agent/silent-turns";
import type { SkillInstallSource, SkillLearner } from "./agent/skill-learning";
import type { LocalSkillTools } from "./agent/skill-tools";
import {
  evaluateSmallPaymentTurnNote,
  type SmallPaymentDeliveryContext,
  type SmallPaymentPolicyRuntimeSnapshot,
} from "./agent/small-payment-policy";
import { SPOKEN_TEXT_METHOD, SpokenReplies } from "./agent/spoken-replies";
import type { NewChatStart } from "./agent/start-new-chat-tool";
import type { StoppedProgram } from "./agent/stopped-programs";
import type { StudioShareHost } from "./agent/studio-share";
import { openStudioStarter } from "./agent/studio-starter";
import { DelegatedSubagentRunner } from "./agent/subagent-delegation";
import { keepTeammateApprovals } from "./agent/teammate-limits";
import { TeammateQuestionRelay } from "./agent/teammate-question-relay";
import {
  agentProviderAccount,
  codexRunningTurnId,
  isCodexTurnNotRunning,
  isRequestTimeout,
  type ToolUsageSignal,
} from "./agent/thread-items";
import { type RuntimeRefreshTiming, ThreadLifecycle, type ThreadOperationFailed } from "./agent/thread-lifecycle";
import { type ThreadModelMove, ThreadModels } from "./agent/thread-models";
import { cleanThreadTitle, THREAD_TITLE_DEADLINE, ThreadTitleResult, threadTitlePrompt } from "./agent/thread-title";
import { ToolOperationFailed, toToolOperationFailed } from "./agent/tool-operation";
import { TurnContext } from "./agent/turn-context";
import {
  type AgentBrowserHost,
  type BlockedBackups,
  failsOver,
  isStreamingDelta,
  TURN_END_FIRST_RETRY_MS,
  TURN_END_LONGEST_RETRY_MS,
  TurnLifecycle,
} from "./agent/turn-lifecycle";
import {
  type UnclearMessageCheckInput,
  UnclearMessageCheckResult,
  unclearMessageCheckPrompt,
} from "./agent/unclear-message-check";
import { sideSessionUsageObserver, workflowUsageObserver } from "./agent/usage-collection";
import {
  BACKUP_WAIT_RETURN_CAUSE,
  type HigherBackupCheck,
  type RunAccount,
  returnsAfterProviderError,
  runAccountKey,
  runAccountOf,
  toUsageReadFailed,
  UsageLimitGate,
  type UsageLimitKey,
} from "./agent/usage-limit-gate";
import type { VideoReaderHost } from "./agent/video-reader";
import { WarmGenerations } from "./agent/warm-generations";
import { webSearchError } from "./agent/web-search-error";
import { WebSearchFailed, type WebSearchFailureReason } from "./agent/web-search-failed";
import { removeWebhookSecretKey, type WebhookRoutineWriter } from "./agent/webhook-routine-tool";
import {
  workflowGenerationError,
  workflowMediaAnswerError,
  workflowMediaError,
  workflowMediaStoreError,
} from "./agent/workflow-generation-error";
import {
  promptInstructionsFile,
  readAgentInstructionsFile,
  saveAgentInstructionsFile,
} from "./agent/workspace-instructions";
import {
  agentWriteAreas,
  confinedReadsAllowed,
  confinedWritesAllowed,
  effectiveAgentFolders,
} from "./agent/workspace-sandbox";
import type { AgentApiKeys } from "./agent-api-keys";
import {
  type AgentClient,
  type AgentProvider,
  type BackgroundMoveCause,
  fixedContextCompaction,
  type UnfinishedBackgroundWork,
} from "./agent-client";
import type { AgentTables } from "./agent-data/agent-tables";
import {
  AgentHistoryTransfer,
  AgentHistoryTransferFailed,
  HISTORY_IMPORTED_EVENT,
  type HistoryThread,
  type ImportHistoryThreadInput,
} from "./agent-history-transfer";
import { agentScopeLowMemoryStopText } from "./agent-process-scope";
import type { AgentStore } from "./agent-store";
import { type AgentTaskBranchFailed, AgentTasks, publicHold, type ShownTaskReport } from "./agent-tasks/agent-tasks";
import { type AgentThreadRecord, AgentThreadStore } from "./agent-threads/agent-thread-store";
import { AgentWaitStore } from "./agent-waits/agent-wait-store";
import { AgentWaits } from "./agent-waits/agent-waits";
import { automationRunCommand } from "./automation-command";
import type { BrowserOperationError } from "./browser-effects";
import { channelSync, toChannelOperationError } from "./channel-effects";
import { type ChannelImageFile, ChannelImages } from "./channel-images";
import { ChannelRequestReturns } from "./channel-request-returns";
import { ChannelRoutineScheduler } from "./channel-routine-scheduler";
import {
  ChannelLeadCannotRoute,
  ChannelService,
  type ChannelWorkFailure,
  channelLeadFailureText,
  channelResultId,
} from "./channel-service";
import { readClaudeSettingsFile } from "./claude-client";
import { claudeUserConfigDirectory } from "./claude-user-config";
import type { BundledProviderExecutables } from "./cli";
import { coalescedPasses } from "./coalesced-passes";
import {
  type ConversationSearchBudget,
  type ConversationSearchHandle,
  mainThreadConversationSearch,
} from "./conversation-search";
import type { CrmHandle } from "./crm/crm";
import { crmChangedEvent } from "./crm/crm-changed-event";
import type { CustomAgentSource } from "./custom-acp-agents-client";
import { noteThreadRun } from "./database/agent-usage";
import type { ConversationMarkerExclusions, ConversationPageOptions } from "./database/conversation-queries";
import type { ProviderSession } from "./database/provider-sessions";
import type { ServerRecapPerson } from "./database/server-recap";
import { memberMessageStats } from "./database/usage-report";
import {
  readMemberMessageStatsInWorker,
  readServerRecapInWorker,
  readUsageReportInWorker,
  type UsageReportWorkerFailed,
} from "./database/usage-report-reader";
import { reportOriginalFailure } from "./effect-boundary";
import { assistanceModel } from "./follow-ups/assistance-review";
import { calendarApps } from "./follow-ups/calendar-apps";
import { type FollowUpModel, followUpComposer, followUpFailureReason, followUpReviewer } from "./follow-ups/review";
import { FollowUps } from "./follow-ups/service";
import type { FollowUpSources } from "./follow-ups/sources";
import { GMAIL_MCP_URL } from "./gmail-drafts";
import { holdsOnlyInstalledSkills } from "./home-skills";
import { type HostMemory, lowMemoryStopText } from "./host-memory";
import type { SignInRegion } from "./kimi-region";
import type { LeftAgentFolder } from "./left-agent-folders";
import type { LinkWallet } from "./link-wallet";
import {
  channelLane,
  KEPT_DRAFT_SWEEP_INTERVAL_MS,
  type MailboxStore,
  MESSAGING_LANE,
  type MessageRemovalOptions,
  type ReminderReference,
  type TeammateRequestSender,
} from "./mailbox-store";
import { toMcpOperationError } from "./mcp-effects";
import type { McpSignInAddressOutcome, McpSignInOpener } from "./mcp-oauth-provider";
import { McpServerStore } from "./mcp-server-store";
import type { MessageDeleteAccess, MessageDeleteRefused } from "./message-delete";
import type { MessagePinRefused } from "./message-pins";
import { isAnswer, MessagingThreads, PLATFORM_NAMES, toMessagingThreadFailed } from "./messaging/messaging-threads";
import type { NearWallet } from "./near-wallet";
import type { CustomProviderConfig } from "./opencode-config";
import { OpenCodeHost } from "./opencode-host";
import type { PasswordVault } from "./password-vault";
import { startsOwnSandbox, workspaceOnlyRefusedText, workspaceOnlyUnavailable } from "./process-confinement";
import {
  type AppServerNotification,
  decodeRecordResponse,
  getRecord,
  getString,
  isRecord,
  type ThreadItem,
} from "./protocol";
import {
  mayWorkOffline,
  NO_PROVIDER_CREDENTIALS,
  type ProviderClientContext,
  requireProviderDriver,
} from "./provider-drivers";
import { providerHistoryPersistence } from "./provider-history-persistence";
import { recordAgentRestartActivity } from "./restart-activity";
import { type RetentionFailed, RetentionSweep } from "./retention/retention-sweep";
import type { RoutineFlowTools } from "./routine-flows/routine-flow-tools";
import { RoutineRecords } from "./routine-records";
import { RoutineResultStore } from "./routine-results/routine-result-store";
import {
  type ClosedPeriod,
  type ImportedRoutineRun,
  type RoutineHoldWindow,
  readRoutineCalendarRows,
  routineHoldUntilStart,
} from "./routine-store";
import { type RoutineDueSource, RoutineTimer } from "./routine-timer";
import type { SidebarLayoutStore } from "./sidebar-layout-store";
import { isCompactCommand } from "./slash-command";
import { startInOwnTurn } from "./start-gate";
import { shortenDiagnostic } from "./stderr-diagnostics";
import { storedSync } from "./stored-state-effects";
import { extractJsonObject } from "./structured-output";
import type { UserBrowsingLog } from "./user-browsing-log";
import type { VaultItems } from "./vault-items";
import { type CreditMediaGateway, CreditMediaWorkflows } from "./workflows/credit-media";
import { generateHiggsfieldMedia, HIGGSFIELD_MCP_HOST, readHiggsfieldCredits } from "./workflows/higgsfield-media";
import { WorkflowMediaCatalogCache } from "./workflows/media-catalog";
import { generateSunraMedia, readSunraCredits, SUNRA_MCP_HOST } from "./workflows/sunra-media";
import type { WorkflowTools } from "./workflows/workflow-tools";
import { type MediaImageRole, type MediaPictureRole, mediaInputText } from "./workflows/workflow-walk";
import type { StartedWorkflowRunEnd, WorkflowRunEnd } from "./workflows/workflows";
import {
  findWorkspacePath,
  listWorkspaceDirectory,
  type ResolvedSharedFile,
  resolveSharedFile,
  resolveWorkspaceFile,
} from "./workspace-paths";

const logger = createOpenBotLogger("agent-service");
const WORKFLOW_BUILDER_NAME = "Workflow builder";
const WORKFLOW_BUILDER_INSTRUCTIONS = `# Workflow builder

You are the workflow builder of this OpenBot server. Your only job is to read and change the workflow that the person has open on the workflow canvas.

- Each message starts with a tag such as <workflow id="..." steps="..." />. The id is the workflow that is open. The steps are the ids of the steps that the person selected. When the tag has no steps, the person selected no step.
- Before you change the workflow, read it with openbot.read_workflow and that id. Change it only with openbot.edit_workflow and that id.
- The name of a step on the canvas is its stepName field. To rename a step, set fields.stepName in an update op.
- Do not read, change, run or delete other workflows. Do not do other work. When the person asks for other work, tell them to ask one of their agents.
- Keep your replies short: one or two sentences that say what you changed or what you need to know. Do not repeat the workflow.
`;

const routingLogger = createOpenBotLogger("channel-routing");
const errorLogger = createOpenBotLogger("agent-error");

const MEDIA_SERVICE_HOSTS: Readonly<Record<WorkflowCatalogProvider, string>> = {
  sunra: SUNRA_MCP_HOST,
  higgsfield: HIGGSFIELD_MCP_HOST,
};
const MEDIA_SERVICE_NAMES: Readonly<Record<WorkflowCatalogProvider, string>> = {
  sunra: "Sunra",
  higgsfield: "Higgsfield",
};

const DEFAULT_BUNDLED_EXECUTABLES: BundledProviderExecutables = { claude: null, grok: null };

export interface AgentContextCompactionReport extends ContextCompactionReport {
  agentId: string;
}

interface AgentServiceEvents {
  failure: [failure: FailureSignal];
  event: [event: AgentEvent, memberId?: string];
  threadTurn: [event: Extract<AgentEvent, { type: "turn-started" | "turn-completed" }>];
  toolUsage: [usage: ToolUsageSignal];
  workflowRun: [end: WorkflowRunEnd];
  creditMedia: [report: CreditMediaReport];
  contextCompaction: [report: AgentContextCompactionReport];
  liveVoice: [event: VoiceLiveEvent, memberId: string | null];
  spokenReply: [event: SpokenReplyEvent, memberId: string | null];
  taskReportShown: [report: ShownTaskReport];
  requestAnswered: [requestId: string | number];
  channelWorkFailed: [failure: ChannelWorkFailure];
  geminiLive: [event: GeminiLiveEvent, memberId: string | null];
}

export interface AgentRetentionOptions {
  policy: () => RetentionPolicy;
  savedFiles: () => ReadonlySet<string>;
  filesDeleted: () => void;
}

export interface AgentActivity {
  working: boolean;
  turnStartedAt: number | null;
  queuedMessages: number;
}

export interface AgentServiceOptions {
  meet?: AgentMeetOptions;
  store: AgentStore;
  mailbox: MailboxStore;
  browser: AgentBrowserHost;
  requestTimeoutMs?: number;
  userAnswerLimitMs?: number;
  contextCompactionTimeoutMs?: number;
  cacheExpiryCompactionDelayMs?: number;
  cacheExpiryCompaction?: () => boolean;
  backgroundCompaction?: () => boolean;
  promptSuggestions?: () => boolean;
  contextCompactionSize?: (provider: AgentProvider) => number | null;
  providerIdleRelease?: ProviderIdleRelease;
  mediaApprovalCredits?: () => MediaApprovalCreditsSetting;
  creditAsks?: {
    muted: (personIds: readonly string[]) => boolean;
    enableAgents: () => Effect.Effect<void, unknown>;
    mute: (person: CreditAsksPerson | null) => Effect.Effect<void, unknown>;
  };
  memoryReviewIdleMs?: number;
  turnSilenceNoticeMs?: number;
  restartStops?: RestartStopsOptions;
  finishCheck?: boolean;
  preferredProvider?: AgentProvider;
  preferredModel?: AgentModelId | null;
  preferredReasoningEffort?: AgentReasoningEffort | undefined;
  clientFactory?: AgentClientFactory | null;
  apiReference?: typeof automaticApiReference;
  bundledExecutables?: BundledProviderExecutables;
  prepareAgentWorkspace?: (agent: AgentSummary) => Effect.Effect<void, AgentLifecycleFailed>;
  installNewAgentSkills?: (agentId: string) => Effect.Effect<void>;
  hostedSites?: AgentHostedSites | null;
  visualPreview?: ChatVisualPreviewHost | null;
  gamePlaytest?: GamePlaytestHost;
  gameBuild?: GameBuildHost | undefined;
  remoteChatContent?: (() => boolean) | undefined;
  setCommitCoAuthor?: SetCommitCoAuthor | undefined;
  clearPictureBackground?: ((bytes: Uint8Array) => Uint8Array | null) | undefined;
  screenCapture?: ScreenCaptureHost | null;
  videoReader?: VideoReaderHost | null;
  fitImage?: ImageFitter | null;
  avatarDecoder?: AvatarImageDecoder | null;
  prepareMcpTest?: (config: McpServerConfig) => Effect.Effect<void, unknown>;
  mcpAgentAccess?: (mcpServerId: string, agentId: string | null) => boolean;
  mcpAgentAccessReadable?: () => boolean;
  usageReportWorkerPath?: string | null;
  conversationSearch?: ConversationSearchHandle;
  hiddenModels?: (provider: AgentProvider) => ReadonlySet<string> | undefined;
  sendsVoiceAudio?: (provider: string) => boolean;
  connection?: ConnectionCheck;
  marketplaceAppServer?: (appId: string) => MarketplaceAppServer | null;
  listedMarketplaceApps?: () => readonly string[];
  loadMarketplaceApps?: () => Effect.Effect<void>;
  marketplaceAppNeedsMac?: (appId: string) => boolean;
  passwordManagerConnected?: (manager: PasswordManagerId) => boolean;
  feedbackFacts?: FeedbackFacts | null;
  feedback?: AgentFeedback | null;
  serverClaims?: AgentServerClaims | null;
  browserProfiles?: (() => AgentBrowserProfiles | null) | undefined;
  agentFolders?: (() => AgentFolderGrants | null) | undefined;
  clientBrowser?: ClientBrowser | null;
  clientComputer?: ClientComputer | null;
  sentFromThisApp?: (sender: ConversationMessageSender) => boolean;
  crm?: (() => CrmHandle | null) | undefined;
  crmAgentVisibleToMembers?: ((agentId: string) => boolean) | undefined;
  email?: (() => AgentEmail | null) | undefined;
  appLinks?: (() => AgentAppLinks | null) | undefined;
  personCanAdminister?: ((personId: string) => boolean) | undefined;
  personRole?: ((personId: string) => TeamRole | null) | undefined;
  isTrustedOwnerPerson?: ((personId: string | undefined) => boolean) | undefined;
  mcpServerOwners?: McpServerOwnerHooks | undefined;
  sidebarLayout?: AgentSidebar | null;
  sidebarUnpin?: AgentSidebarUnpin | null;
  libraryFolders?: AgentLibraryFolders | null;
  dashboard?: AgentDashboard | null;
  dashboardPages?: AgentDashboardPages | null;
  customWidgets?: AgentCustomWidgets | null;
  studioShare?: StudioShareHost | null;
  credentials?: ProviderClientContext;
  offProviders?: readonly AgentProvider[];
  providerAccounts?: ProviderAccountStore;
  saveProviderUse?: (provider: AgentProvider, on: boolean) => Effect.Effect<void, AgentLifecycleFailed>;
  installedCliProviders?: readonly AgentProvider[];
  saveInstalledCliChoice?: (provider: AgentProvider, installed: boolean) => Effect.Effect<void, AgentLifecycleFailed>;
  localSkillTools?: (() => LocalSkillTools) | undefined;
  reviewSkills?: ((agentId: string) => Effect.Effect<readonly ReviewSkill[], unknown>) | undefined;
  geminiLiveKey?: (() => string | null) | undefined;
  geminiLiveFetch?: GeminiLiveFetch | undefined;
  reviewSkillsFull?: ((agentId: string) => Effect.Effect<boolean, unknown>) | undefined;
  skillLearning?: (() => SkillLearningMode) | undefined;
  userBrowsing?: Pick<UserBrowsingLog, "pending" | "reviewed" | "forgetAgent"> | undefined;
  skillLearner?: (() => SkillLearner) | undefined;
  routineFlowTools?: () => RoutineFlowTools;
  workflowTools?: () => WorkflowTools;
  webhookRoutines?: () => WebhookRoutineWriter;
  approvalAutomation?: ApprovalAutomationPolicy | undefined;
  busyMessageMode?: () => BusyMessageMode;
  responseStyle?: () => ResponseStyle;
  sharedInstructions?: () => HostSharedInstructions;
  smallPaymentPolicy?: () => SmallPaymentPolicyRuntimeSnapshot;
  agentMemoryLimit?: () => number;
  retention?: AgentRetentionOptions;
  memoryReviewInterval?: () => number;
  timezone?: () => string;
  chosenTimezone?: () => string | null;
  followUpSources?: FollowUpSources;
  followUpIdleMs?: number;
  extraRoutineSources?: () => Iterable<RoutineDueSource>;
  channelPersonAgentLevel?: (personId: string, agentId: string) => AgentAccessLevel;
  channelRemotePerson?: (personId: string) => boolean;
  deleteWithRevokedApproval?: (
    agentId: string,
    remove: () => Effect.Effect<void, AgentRemovalFailed>,
  ) => Effect.Effect<void, AgentRemovalFailed>;
  tables?: AgentTables | null;
  developmentDefaults?: boolean;
  computerUseMcpServer?: (agentId?: string) => McpServerConfig | null;
  stopComputerUse?: (agentId: string) => Effect.Effect<void>;
  githubConnector?: GitHubConnectorSource | null;
  passwordVault?: PasswordVault | null;
  vaultItems?: VaultItems | null;
  linkWallet?: LinkWallet | null;
  nearWallet?: NearWallet | null;
  agentApiKeys?: AgentApiKeys | null;
  hostMemory?: HostMemory | null;
  hostTurnLimits?: { turnLimit(): number | "unlimited" | null; agentTaskLimit(): number };
  hostedStorageGb?: () => number | null;
  agentCursorDrawn?: boolean;
  computerUseOnWayland?: boolean;
  computerUseInputRefused?: () => boolean;
  computerUseForegroundInput?: boolean;
  computerUseMissingPermissions?: () => readonly MacPermissionId[];
  computerUseProblem?: () => string | null;
  codexIdleSessions?: { releaseAfterMs: number; idleLimit: number; retiredAppReleaseMs?: number };
  creditMedia?: CreditMediaGateway | null;
}

const GAME_BUILD_LIMIT = "4 minutes";
const USER_SEND_RETRY_WINDOW_MS = 24 * 60 * 60 * 1000;
const HOLDS_FROM_OUTSIDE_OWN_CHAT: ReadonlySet<string> = new Set([
  "machine",
  "one-turn",
  "channel",
  "agent-client-changing",
  "provider-failover",
  "pending-runtime",
]);
const LIVE_VOICE_RELAYED_LIMIT = 50;
const DELIVERY_MARK_LIMIT = 200;
const UNHEARD_CHANNEL_STOP_LIMIT = 20;

function markDeliveries(marks: Set<string>, deliveryIds: readonly string[]): void {
  for (const deliveryId of deliveryIds) marks.add(deliveryId);
  for (const deliveryId of marks) {
    if (marks.size <= DELIVERY_MARK_LIMIT) break;
    marks.delete(deliveryId);
  }
}
const CLOSED_QUESTION_NOTE_LIMIT = 200;

export function userSendKey(
  sender: ConversationMessageSender | undefined,
  agentId: string,
  clientMessageId: string,
): string {
  return `user-send:${createHash("sha256")
    .update(JSON.stringify([sender?.id ?? null, agentId, clientMessageId]))
    .digest("hex")}`;
}

function enqueuedSender(sender: ConversationMessageSender | TeammateRequestSender | undefined) {
  if (sender === undefined) return { sender: { kind: "user" as const } };
  if (!("agentId" in sender)) return { sender: { kind: "user" as const }, senderMember: sender };
  return {
    sender: { kind: "agent" as const, agentId: sender.agentId },
    requesterIds: sender.requesterIds,
    ...(sender.messagingReturn ? { messagingReturn: sender.messagingReturn } : {}),
    ...(sender.senderTaskId ? { senderTaskId: sender.senderTaskId } : {}),
  };
}

function agentCreateKey(sender: ConversationMessageSender | undefined, operationId: string): string {
  return `agent-create:${createHash("sha256")
    .update(JSON.stringify([sender?.id ?? null, operationId]))
    .digest("hex")}`;
}
const MAX_SECTION_TEAMMATES = 32;
const TASK_STOP_WAIT_MS = 15_000;
const STOPPED_HANDOFF_START_WAIT_MS = 10_000;
const FEEDBACK_SENT_CHECK_MS = 75_000;
const IDLE_THREAD_SWEEP_INTERVAL_MS = 60 * 60_000;
const RETENTION_FIRST_RUN = Duration.minutes(5);
const RETENTION_INTERVAL = Duration.hours(24);
const TURN_COMMAND_STOP_WAIT_MS = 5_000;
const SERVER_RECAP_CACHE_MS = 15 * 60 * 1000;
const KEPT_USAGE_REPORTS = 8;
const SERVER_RECAP_CACHE_SIZE = 64;

function serverRecapPersonKey(person: ServerRecapPerson): string {
  return JSON.stringify([[...new Set(person.memberIds)].sort(), person.unsigned]);
}

const STOP_TURN_END_WAIT_MS = 2_000;
const CODEX_SESSION_IDLE_RELEASE_MS = 15 * 60_000;
const CODEX_RETIRED_APP_RELEASE_MS = 15_000;
const CODEX_IDLE_SESSION_LIMIT = 4;

export type AgentUpdate = UpdateAgentInput & {
  ownBrowserSession?: boolean;
  browserProfileId?: string | null;
  additionalFolders?: string[];
  excludedFolders?: string[];
};

interface ModelLane {
  models: LaneModels;
  key: string;
  threadId: string;
}

interface WorkflowModelInput {
  provider: AgentProvider | null;
  model: string | null;
  effort: AgentReasoningEffort | null;
  light?: boolean;
}

const TURN_CLOSED_POLL = "50 millis";

export class AgentService extends EventEmitter<AgentServiceEvents> {
  readonly channels: ChannelService;
  readonly messaging: MessagingThreads;
  readonly #profileSave: ProfileSave;
  readonly #profileClients = new ProfileClients();
  readonly #serverRecaps = new Map<
    string,
    { readAt: number; people: readonly ServerRecapPerson[]; recaps: Map<string, ServerRecap> }
  >();
  #messageTotals?: { readAt: number; totals: Map<string, SentMessageStats> };
  readonly #usageReports = new Map<string, HostAnalytics>();
  readonly #messageReads = Semaphore.makeUnsafe(1);
  readonly #serverRecapReads = Semaphore.makeUnsafe(1);
  readonly #leftFolderCheck = Semaphore.makeUnsafe(1);
  readonly #backfillProviderHistory = coalescedPasses(() =>
    this.#boot.backfillProviderHistory().pipe(
      Effect.catchCause((cause) => (Cause.hasInterruptsOnly(cause) ? Effect.interrupt : Effect.void)),
      Effect.andThen(
        this.#boot
          .compactImportedHistory()
          .pipe(Effect.andThen(this.#boot.compactThreadEvents()), Effect.forkIn(this.#scope), Effect.asVoid),
      ),
    ),
  );
  readonly #openCodeHost = new OpenCodeHost();
  readonly #tasksToRelease = new Map<string, string>();
  readonly #warmGenerations = new WarmGenerations({
    ownerFor: (provider) => this.#providers.currentClient(provider),
    createClient: (provider) => this.#providers.createProfileClient(provider),
    profileClients: this.#profileClients,
  });
  #scope = Scope.makeUnsafe();
  readonly #failedDeltaTurns = new Map<string, string>();
  readonly #notificationQueues = new WeakMap<AgentClient, Map<string, NotificationQueue>>();
  readonly #pendingUserSends = new Map<string, Deferred.Deferred<QueuedMessageReceipt, AgentLifecycleFailed>>();
  readonly #pendingTaskStarts = new Map<string, Deferred.Deferred<AgentTask, AgentLifecycleFailed>>();
  readonly #pendingAgentCreates = new Map<string, Deferred.Deferred<AgentSummary, AgentLifecycleFailed>>();
  readonly #quietAgentCreates = new Map<string, { agentId: string; creatorId: string | null; createdAt: number }>();
  readonly #copyingStudioApps = new Set<string>();
  readonly #store: AgentStore;
  readonly #mailbox: MailboxStore;
  readonly #browser: AgentBrowserHost;
  readonly #meet: AgentMeet | undefined;
  readonly #reader: ConversationReader;
  readonly #memories: AgentMemories;
  readonly #instructionChanges = new InstructionsChanges();
  readonly #memoryReview: MemoryReview;
  readonly #waits: AgentWaits;
  readonly #tasks: AgentTasks;
  readonly #routineModels: RoutineModels;
  readonly #threadModels: ThreadModels;
  readonly #history: AgentHistoryTransfer;
  readonly #messageDeletion: MessageDeletion;
  readonly #retentionOptions: AgentRetentionOptions | undefined;
  readonly #retention: RetentionSweep;
  readonly #feedbackWithdrawal: FeedbackWithdrawal;
  readonly #messagePins: MessagePins;
  readonly #tables: AgentTables | null;
  readonly #routines: RoutineScheduler;
  readonly followUps: FollowUps;
  readonly #routineTimer: RoutineTimer;
  readonly #routineReports: RoutineReportRetries;
  readonly #channelRoutines: ChannelRoutineScheduler;
  readonly #channelRequestReturns: ChannelRequestReturns;
  readonly routineRecords: RoutineRecords;
  readonly #mcp: McpGateway;
  readonly #mediaCatalog: WorkflowMediaCatalogCache;
  readonly #creditMedia: CreditMediaWorkflows | null;
  readonly #creditMediaTools: CreditMediaTools;
  readonly #mcpAgentAccess: AgentServiceOptions["mcpAgentAccess"];
  readonly #githubConnector: GitHubConnectorSource | null;
  readonly #sharedInstructions: AgentServiceOptions["sharedInstructions"];
  readonly #computerUseMcpServer: (agentId?: string) => McpServerConfig | null;
  readonly #stopComputerUse: (agentId: string) => Effect.Effect<void>;
  readonly #usageReportWorkerPath: string | null;
  readonly #conversationSearch: ConversationSearchHandle;
  readonly #hiddenModels: AgentServiceOptions["hiddenModels"];
  readonly #sendsVoiceAudio: AgentServiceOptions["sendsVoiceAudio"];
  readonly #connection: ConnectionCheck;
  readonly #credentials: ProviderClientContext;
  readonly #gameBuild: AgentServiceOptions["gameBuild"];
  readonly #clearPictureBackground: AgentServiceOptions["clearPictureBackground"];
  readonly #providers: ProviderRuntime;
  readonly #startingPausedBackups = new Set<AgentProvider>();
  readonly #pausedBackupRequests = new Map<string, ReadonlySet<string>>();
  readonly #providerUseChanges = Semaphore.makeUnsafe(1);
  readonly #endpoints: CustomEndpoints;
  readonly #prepareAgentWorkspace: (agent: AgentSummary) => Effect.Effect<void, AgentLifecycleFailed>;
  readonly #installNewAgentSkills: (agentId: string) => Effect.Effect<void>;
  readonly #hostedSites: HostedSiteCoordinator;
  readonly #conversation: ConversationRuntime;
  readonly #attention: AttentionRegistry;
  readonly #images: ImageGenRuntime;
  readonly #threads: ThreadLifecycle;
  readonly #threadsWithoutGitHub = new Map<string, number>();
  readonly #codexIdleSessions: CodexIdleSessions;
  readonly #memoryHold: MemoryHold;
  readonly #usageLimits: UsageLimitGate;
  readonly #silentTurns: SilentTurns;
  readonly #lowUsage: LowUsageSwitch;
  readonly #drain: DrainScheduler;
  readonly #sessionSettings: SessionSettings;
  readonly #liveVoice: LiveVoice;
  readonly #geminiLive: GeminiLiveVoice;
  readonly #liveVoiceRelayed = new Map<string, LiveVoiceRelayed>();
  readonly #spokenDeliveries = new Set<string>();
  readonly #spokenReplies = new SpokenReplies({
    textMask: () => this.#mcp.modelTextMask(),
    agentForThread: (threadId) => this.#conversation.agentForThread(threadId),
    publicThreadId: (agentId, threadId) => this.#conversation.publicThreadId(agentId, threadId),
    emit: (event) => {
      for (const memberId of this.#spokenTurnMembers(event.turnId)) this.emit("spokenReply", event, memberId);
    },
  });
  readonly #fromChrome = new Set<string>();
  readonly #channelPeople = new Map<string, Set<string>>();
  readonly #clientComputer: ClientComputer | null;
  readonly #personRole: ((personId: string) => TeamRole | null) | undefined;
  readonly #sentFromThisApp: (sender: ConversationMessageSender) => boolean;
  readonly #sentHere = new Set<string>();
  readonly #isTrustedOwnerPerson: ((personId: string | undefined) => boolean) | undefined;
  readonly #closedQuestionNotes = new Map<string, { threadId: string; titles: readonly string[] }>();
  readonly #queue: QueueControls;
  readonly #attachments: AttachmentGateway;
  readonly #browserUploads: BrowserUploads;
  readonly #mailboxSync: MailboxSync;
  readonly #boot: BootRecovery;
  readonly #deltas: DeltaBuffer;
  readonly #turn: TurnLifecycle;
  readonly #delegatedSubagents: DelegatedSubagentRunner;
  readonly #compaction: ContextCompaction;
  readonly #duplication: DuplicationGate;
  readonly #removal: AgentRemoval;
  readonly #tools: OpenBotToolRouter;
  readonly #teammateQuestions: TeammateQuestionRelay;
  readonly #sidebarLayout: AgentSidebar | null;
  readonly #sidebarUnpin: AgentSidebarUnpin | null;
  readonly #libraryFolders: AgentLibraryFolders | null;
  readonly #dashboard: AgentDashboard | null;
  readonly #dashboardPages: AgentDashboardPages | null;
  readonly #customWidgets: AgentCustomWidgets | null;
  readonly #studioShare: StudioShareHost | null;
  readonly #localSkillTools: (() => LocalSkillTools) | undefined;
  readonly #routineFlowTools: (() => RoutineFlowTools) | undefined;
  readonly #workflowTools: (() => WorkflowTools) | undefined;
  readonly #developmentDefaults: boolean;
  readonly #busyMessageMode: () => BusyMessageMode;
  readonly #defaultTaskLimit: () => number;
  readonly #stoppedTurns = new Map<string, string>();
  readonly #welcomeSkips = new Set<string>();
  readonly #recoveryRetries = new Set<string>();
  readonly #unsavedTurnEnds = new Map<string, string>();
  readonly #failedStops = new Map<string, string>();
  readonly #steersAfterTurnStart = new Map<string, { agentId: string; taskId: string | null; threadId: string }>();

  readonly #requestedNewChats = new Map<
    string,
    { by: "self" } | { by: "teammate"; requesterId: string } | { by: "routine"; deliveryId: string }
  >();
  readonly #requestedChannelContexts = new Map<string, Map<string, string>>();
  readonly #listedAfterStart = new WeakSet<AgentClient>();
  #slotRetryQueued = false;
  readonly #queuedLimitLeaves = new Set<string>();
  readonly #queuedModelDeadlines = new Map<string, { choice: string; expired: boolean }>();
  readonly #savedCustomAgents: CustomAgentSource;
  readonly #settlingStaleTaskTurns = new Set<string>();
  readonly signInWaits = new ProviderSignInWaits(
    (agentId) => this.#store.get(agentId) !== undefined,
    (agentId, provider) => {
      const agent = this.#store.get(agentId);
      return agent !== undefined && agent.provider === provider && this.#drain.ownSignInRefused(agent);
    },
    (agentId, provider) => this.#drain.hasWorkForSignIn(agentId, provider),
  );
  #signInProviders: ReadonlySet<AgentProvider> = new Set();
  readonly #accountsThatAnswered = new Set<string>();
  readonly #clientsBeforeVariables = new Map<AgentProvider, AgentClient | null>();
  readonly #planContinuation = new PlanContinuation();
  readonly #restartStops: RestartStops;
  readonly #poolReads = new Map<AgentProvider, number>();
  readonly #poolReading = new Set<AgentProvider>();
  #initialized = false;
  #stopping = false;
  #announcedPoolRoom = "";
  #announcedWorkingAgentIds: ReadonlySet<string> = new Set();
  readonly #readWorkingAgentIds = new Set<string>();
  #unheardChannelStops: readonly ChannelWorkFailure[] = [];

  constructor(options: AgentServiceOptions) {
    super();
    this.#meet = options.meet
      ? new AgentMeet(options.meet, {
          snapshot: (agent) => this.#conversation.ensureSnapshot(agent.id, agent.threadId),
          scope: () => this.#scope,
          exists: (agentId) => !this.#stopping && options.store.has(agentId),
          agents: options.store,
          archive: (agentId, taskId) => this.#tasks.archiveStartedWhenIdle(agentId, taskId),
          clean: (text) => redactText(this.#mcp.redact(text)),
          work: (agent) =>
            new MeetWork({
              agentId: agent.id,
              tasks: this.#tasks,
              attachments: this.#attachments,
              clients: this.#profileClients,
              clean: (text) => redactText(this.#mcp.redact(text)),
              append: (threadId, message) =>
                this.#appendSideThreadSystemMessage(agent.id, threadId, message, "thread.meeting"),
              search: (query) => this.#searchWeb(agent.id, query),
              prepare: () =>
                Effect.gen({ self: this }, function* () {
                  const current = options.store.get(agent.id);
                  if (!current)
                    return yield* new ProfileGenerationFailed({ cause: new Error(sourceText("error.agent.gone")) });
                  const { provider, model: modelId, providerAccountId } = current;
                  yield* this.#providers.ensureProvider(provider);
                  const model = this.agentModels(current).find(
                    (candidate) => candidate.provider === provider && candidate.id === modelId,
                  );
                  if (!model || this.#stopping)
                    return yield* new ProfileGenerationFailed({
                      cause: new Error(sourceText("error.provider.noModel")),
                    });
                  const client = yield* Effect.try(() =>
                    this.#providers.createProfileClient(provider, providerAccountId),
                  );
                  return {
                    client,
                    selected: () => {
                      const latest = options.store.get(agent.id);
                      return latest !== undefined && sameAgentModelChoice(latest, current);
                    },
                    model: withBackgroundEffort(model),
                    observe: sideSessionUsageObserver(
                      "meet-reply",
                      options.store.database.usage,
                      agent.id,
                      provider,
                      model.id,
                    ),
                  };
                }),
            }),
          publish: (agentId, text, transcript, speaker, replyToMessageId) =>
            this.#appendCallMessage(agentId, text, transcript, speaker, replyToMessageId),
          request: (agentId, text, sender) => this.#appendCallRequest(agentId, text, sender),
        })
      : undefined;
    this.#clientComputer = options.clientComputer ?? null;
    this.#personRole = options.personRole;
    this.#sentFromThisApp = options.sentFromThisApp ?? (() => false);
    this.#isTrustedOwnerPerson = options.isTrustedOwnerPerson;
    this.#mcpAgentAccess = options.mcpAgentAccess;
    this.#githubConnector = options.githubConnector ?? null;
    this.#sharedInstructions = options.sharedInstructions;
    this.#usageReportWorkerPath = options.usageReportWorkerPath ?? null;
    this.#conversationSearch = options.conversationSearch ?? mainThreadConversationSearch(options.store.database);
    this.#hiddenModels = options.hiddenModels;
    this.#sendsVoiceAudio = options.sendsVoiceAudio;
    this.#connection = options.connection ?? connectionCheck();
    this.#gameBuild = options.gameBuild;
    this.#clearPictureBackground = options.clearPictureBackground;
    const {
      store,
      mailbox,
      browser,
      requestTimeoutMs = 30_000,
      preferredProvider = "codex",
      preferredModel = null,
      preferredReasoningEffort,
      clientFactory = null,
      bundledExecutables = DEFAULT_BUNDLED_EXECUTABLES,
      prepareAgentWorkspace = () => Effect.void,
      installNewAgentSkills = () => Effect.void,
      hostedSites = null,
      sidebarLayout = null,
      sidebarUnpin = null,
      libraryFolders = null,
      dashboard = null,
      dashboardPages = null,
      customWidgets = null,
      studioShare = null,
      credentials = NO_PROVIDER_CREDENTIALS,
      localSkillTools,
      routineFlowTools,
      workflowTools,
      developmentDefaults = false,
      computerUseMcpServer = () => null,
      stopComputerUse = () => Effect.void,
      githubConnector = null,
      hostMemory = null,
      hostTurnLimits,
      busyMessageMode = () => DEFAULT_BUSY_MESSAGE_MODE,
      approvalAutomation,
    } = options;
    this.#restartStops = new RestartStops(options.restartStops ?? null, (text) => this.#mcp.redact(text));
    this.#developmentDefaults = developmentDefaults;
    this.#computerUseMcpServer = computerUseMcpServer;
    this.#stopComputerUse = stopComputerUse;
    this.#credentials = credentials;
    this.#savedCustomAgents = () => credentials.customAgents?.() ?? [];
    this.#busyMessageMode = busyMessageMode;
    this.#defaultTaskLimit = () => hostTurnLimits?.agentTaskLimit() ?? AGENT_TASK_LIMIT_DEFAULT;
    this.#localSkillTools = localSkillTools;
    this.#routineFlowTools = routineFlowTools;
    this.#workflowTools = workflowTools;
    this.#store = store;
    this.#mcp = new McpGateway({
      servers: new McpServerStore(store.database),
      credentials,
      computerUseMcpServer,
      githubConnector,
      agents: () => store.list(),
      providerVersion: (provider) => this.getStatus().providers?.find((row) => row.id === provider)?.version ?? null,
      logger,
      hooks: {
        emitError: (code, error) => this.#emitError(code, error),
        refreshAllAgentRuntimes: (timing) =>
          this.#threads.refreshAllAgentRuntimes(timing).pipe(Effect.ensuring(this.#retireMcpServers())),
        reloadMcpServers: () => this.#providers.reloadMcpServers(),
        refreshChatsWithOtherTools: (config, tested) => this.#threads.refreshChatsWithOtherTools(config, tested),
        mcpServersChanged: () => this.#emit({ type: "mcp-servers-changed" }),
        googleAppsStopped: (agentId, stop) => this.#tools.postGoogleAppsStop(agentId, stop),
        mcpToolCallLimitMs: (agentId) => this.#turn.mcpToolCallLimitMs(agentId),
        mcpApproval: (agentId, prompt, signal) => {
          const turn = this.#turn.turnForMcpTool(agentId, prompt.tool, prompt.origin);
          return turn
            ? this.#attention.awaitMcpApproval(
                {
                  ...turn,
                  serverName: prompt.serverName,
                  message: prompt.message,
                  requestedSchema: prompt.requestedSchema,
                },
                signal,
              )
            : Effect.succeed(null);
        },
      },
    });
    this.#mediaCatalog = new WorkflowMediaCatalogCache({
      signIn: (provider) => this.#mediaSignIn(provider),
      warn: (message, details) => logger.warn(message, details),
    });
    this.#creditMedia = options.creditMedia
      ? new CreditMediaWorkflows({
          gateway: options.creditMedia,
          warn: (message, details) => logger.warn(message, details),
          creditsChanged: () => this.#emit({ type: "openbot-credits-changed" }),
        })
      : null;
    this.#creditMediaTools = new CreditMediaTools({
      media: () => this.#creditMedia,
      approvalCredits: () => options.mediaApprovalCredits?.().credits ?? DEFAULT_MEDIA_APPROVAL_CREDITS,
      agentsAllowed: () => options.mediaApprovalCredits?.().agents ?? true,
      askWhenBlocked: () => options.mediaApprovalCredits?.().askWhenBlocked ?? true,
      asksMuted: (personIds) => options.creditAsks?.muted(personIds) ?? false,
      enableAgents: () => options.creditAsks?.enableAgents() ?? Effect.void,
      muteAsks: (person) => options.creditAsks?.mute(person) ?? Effect.void,
      defaultModels: (kind) => {
        const setting = options.mediaApprovalCredits?.();
        const chosen = kind === "image" ? setting?.imageModel : setting?.videoModel;
        return chosen ? [chosen] : CREDIT_MEDIA_PREFERRED_MODELS[kind];
      },
      fitImage: options.fitImage ?? null,
      scope: () => this.#scope,
      report: (report) => this.emit("creditMedia", report),
      stoppedNotMade: (job) => this.#turn.stoppedMediaNotMade(job),
    });
    this.#sidebarLayout = sidebarLayout;
    this.#sidebarUnpin = sidebarUnpin;
    this.#libraryFolders = libraryFolders;
    this.#dashboard = dashboard;
    this.#dashboardPages = dashboardPages;
    this.#customWidgets = customWidgets;
    this.#studioShare = studioShare;
    this.#profileSave = new ProfileSave(store, {
      create: (input, configure, sender) =>
        this.createAgent(
          { ...input.draft, initialMessage: input.initialMessage ?? "" },
          (agent) => configure(agent).pipe(toLifecycleFailed("configure profile")),
          input.operationId,
          sender,
        ).pipe(toProfileSaveFailed),
      changed: (agent, previous) => {
        if (standingProfileChanged(previous, agent, this.#store.agentDefaults()))
          this.#conversation.unloadAgentThreads(agent.id);
        this.#announceProfile(agent, previous);
        this.#drain.scheduleDrain(agent.id);
      },
      delete: (agent) =>
        this.#removal.deleteData(agent).pipe(
          toProfileSaveFailed,
          Effect.tap(() => Effect.sync(() => this.#emit({ type: "agents-changed", agents: this.listAgents() }))),
        ),
    });
    this.#mailbox = mailbox;
    this.#browser = browser;
    this.#prepareAgentWorkspace = prepareAgentWorkspace;
    this.#installNewAgentSkills = installNewAgentSkills;
    this.#conversation = new ConversationRuntime(
      store,
      (event) => this.#emit(event),
      () => this.listAgents(),
    );
    this.#history = new AgentHistoryTransfer({
      database: store.database,
      threads: new AgentThreadStore(store.database),
      mailbox,
      mainThread: (agentId) => store.ensureThreadIdNow(agentId),
      registerTaskThread: (agentId, threadId) => this.#conversation.registerTaskThread(agentId, threadId),
      threadModel: (threadId) => this.#threadModels.choice(threadId),
    });
    const laneModelHooks: Omit<LaneModelHooks, "changed"> = {
      agent: (agentId) => store.get(agentId),
      allowed: (agent, choice) => !(workspaceAccessEnforced(agent) && workspaceOnlyUnavailable(choice.provider)),
      backupOrder: (agent) => this.#backupOrder(agent),
      offeredAccount: (choice) => this.#offeredAccount(choice),
      mayTryRefused: (agent, choice, chosenAt) =>
        this.#usageLimits.removedBefore(usageLimitOf(choice), agent.id, chosenAt) &&
        !this.#providers.signInRequired(choice.provider),
      held: (agent, choice) =>
        this.#usageLimitHolds(choice, agent.id) ||
        (this.#waitsForConnection(choice, agent.id) && this.#offlineBackup(agent) !== undefined) ||
        (this.#providers.signInRequired(choice.provider) && !this.#providers.signInRecheckPending(choice.provider)),
      ready: (agent, choice) => this.#usageLimitReady(choice, agent.id),
      account: (agent, choice) => this.#routineRunAccount(agent, choice),
      effort: (choice, wanted) => this.#moveInput("", choice, wanted).reasoningEffort ?? wanted,
    };
    this.#routineModels = new RoutineModels({
      database: store.database,
      hooks: {
        ...laneModelHooks,
        changed: (agentId) => {
          this.#emit({ type: "routines-changed", agentId });
          this.#drain.scheduleDrain(agentId);
        },
      },
    });
    this.#threadModels = new ThreadModels({
      database: store.database,
      hooks: {
        ...laneModelHooks,
        changed: (agentId) => {
          this.#tasks.changed(agentId);
          this.#drain.scheduleDrain(agentId);
        },
      },
    });
    this.#tasks = new AgentTasks({
      store: new AgentThreadStore(store.database),
      mailbox,
      conversation: this.#conversation,
      models: this.#threadModels,
      hooks: {
        emit: (event) => this.#emit(event),
        agent: (agentId) => store.get(agentId),
        chatLink: (agentId, taskId) => agentChatUrl(options.appLinks?.() ?? null, agentId, taskId),
        defaultTaskLimit: () => this.#defaultTaskLimit(),
        hold: (agentId, taskId) => this.#drain.taskHold(agentId, taskId),
        queued: (agentId) => {
          this.#mailboxSync.emitQueue(agentId);
          this.#drain.scheduleDrain(agentId);
        },
        messagedTask: (agentId, threadId, deliveryId) => {
          this.#attention.closeDetachedPrompts(agentId, threadId, false, false);
          this.#noteClosedQuestions(deliveryId, threadId, this.#attention.takeClosedQuestions(agentId, threadId));
        },
        reportShown: (report) => this.#reportShown(report),
        turnActive: (agentId, threadId) => this.#store.database.readActiveTurnId(agentId, threadId) !== null,
        selfStartedTurn: (turnId) => this.#turn.selfStartedTurn(turnId),
        backgroundWork: (agentId, threadId) => this.#turn.hasThreadBackgroundWork(agentId, threadId),
        waitsForUser: (agentId, threadId) => this.#attention.waitsForUser(agentId, threadId),
        activeRoutineIds: (agentId) => this.#routines.activeRoutineIds(agentId),
        awaitsChannelResult: (agentId, taskId) => this.#channelRequestReturns.awaitsResult(agentId, taskId, null),
        routineReportThread: (agentId, deliveryId, runThreadId) => {
          const run = this.#routines.runForDelivery(deliveryId);
          if (!run || run.status === "cancelled") return null;
          const route = this.#routines.cards.route(run);
          if (!route?.returnAnswer) return runThreadId;
          return this.#routines.cards.reportThread(agentId, route) ?? store.get(agentId)?.threadId ?? runThreadId;
        },
        sideProgress: (taskId) => this.#meet?.taskProgress(taskId),
        sideSessionActive: (taskId) => this.#meet?.hasWorkThread(taskId) ?? false,
        archived: Effect.fn("AgentService.archivedTasks")(function* (
          this: AgentService,
          agentId: string,
          tasks: readonly AgentThreadRecord[],
        ) {
          for (const task of tasks) {
            yield* this.#drain.endPlanContinuation(agentId, task.taskId);
            yield* this.#memoryReview.threadClosed(agentId, task.threadId);
          }
          this.#drain.scheduleDrain(agentId);
        }).bind(this),
        turnAnswer: (agentId, threadId, turnId) => this.#turnAnswer(agentId, turnId, threadId),
        closeTask: (agentId, taskId) => this.#closeTask({ agentId, taskId }, false),
        closed: (task) => this.#archiveCodexSession(task),
        reopened: (task) => this.#runCodexArchive(this.#threads.keepCodexSession(task.threadId)),
        fork: (work) => {
          Effect.runFork(work.pipe(Effect.forkIn(this.#scope, { startImmediately: true })));
        },
      },
    });
    this.#retentionOptions = options.retention;
    this.#messageDeletion = new MessageDeletion({
      agentsChanged: () => this.#emit({ type: "agents-changed", agents: this.listAgents() }),
      store,
      mailbox,
      conversation: this.#conversation,
      tasks: this.#tasks,
    });
    this.#retention = this.#createRetention();
    this.#feedbackWithdrawal = new FeedbackWithdrawal({
      store,
      conversation: this.#conversation,
      tasks: this.#tasks,
      feedback: options.feedback ?? null,
    });
    this.#messagePins = new MessagePins({
      store,
      tasks: this.#tasks,
      changed: (agentId) => this.#emit({ type: "message-pins-changed", agentId }),
    });
    this.#tables = options.tables ?? null;
    this.#memories = new AgentMemories({
      store,
      conversation: this.#conversation,
      emit: (event) => {
        if (event.type === "turn-progress") this.#turn.noteTurnProgress(event);
        this.#emit(event);
      },
      emitError: (code, error, agentId) => this.#emitError(code, error, agentId),
      ...(options.agentMemoryLimit ? { limit: options.agentMemoryLimit } : {}),
    });
    const reviewSkills = options.reviewSkills;
    const reviewSkillsFull = options.reviewSkillsFull;
    const skillLearner = options.skillLearner;
    this.#memoryReview = new MemoryReview({
      memories: this.#memories,
      profileClients: this.#profileClients,
      listAgents: () => this.listAgents(),
      models: (agent) =>
        this.#providers.prepareBackgroundProfile(agent.provider).pipe(Effect.map(() => this.agentModels(agent))),
      createProfileClient: (agent) => this.#providers.createProfileClient(agent.provider, agent.providerAccountId),
      usageObserver: (agent, model) =>
        sideSessionUsageObserver("memory-review", this.#store.database.usage, agent.id, agent.provider, model.id),
      chat: (agentId, sideThreadId) => {
        const loaded = sideThreadId
          ? this.#conversation.loadedExecutionSnapshot(sideThreadId)
          : this.#conversation.loadedSnapshot(agentId);
        if (loaded)
          return loaded.activeTurnId
            ? loaded.messages.filter((message) => message.turnId !== loaded.activeTurnId)
            : loaded.messages;
        const threadId = sideThreadId ?? this.#store.get(agentId)?.threadId;
        return threadId
          ? this.#store.database.readLatestConversation(agentId, threadId, MEMORY_REVIEW_MESSAGES).messages
          : [];
      },
      skillQuestions: (agentId) =>
        this.#store.database
          .readLatestSkillSuggestions(agentId, ASKED_SKILL_QUESTION_LIMIT)
          .map((message) => message.text),
      turnActive: (agentId, sideThreadId) =>
        Boolean(
          (sideThreadId
            ? this.#conversation.loadedExecutionSnapshot(sideThreadId)
            : this.#conversation.loadedSnapshot(agentId)
          )?.activeTurnId,
        ),
      appendSystemMessage: (agentId, sideThreadId, message) =>
        sideThreadId
          ? this.#appendSideThreadSystemMessage(agentId, sideThreadId, message, "thread.memory-reviewed")
          : this.#appendSystemMessage(agentId, message, "thread.memory-reviewed"),
      ...(reviewSkills ? { skills: reviewSkills } : {}),
      ...(reviewSkillsFull ? { skillsFull: reviewSkillsFull } : {}),
      ...(options.skillLearning ? { skillLearning: options.skillLearning } : {}),
      ...(options.userBrowsing ? { browsing: options.userBrowsing } : {}),
      ...(skillLearner
        ? {
            skillLearner: {
              read: (skillId) => Effect.suspend(() => skillLearner().read(skillId)),
              save: (agentId, draft, source) => Effect.suspend(() => skillLearner().save(agentId, draft, source)),
            },
          }
        : {}),
      redact: (text) => this.#mcp.redact(text),
      stopping: () => this.#stopping,
      ...(options.memoryReviewIdleMs === undefined ? {} : { idleMs: options.memoryReviewIdleMs }),
      ...(options.memoryReviewInterval ? { interval: options.memoryReviewInterval } : {}),
      cursors: new MemoryReviewCursors(join(store.database.userDataPath, "memory-review-cursors.json")),
    });
    const followUpModel: FollowUpModel = {
      profileClients: this.#profileClients,
      models: (agent) =>
        this.#providers.prepareBackgroundProfile(agent.provider).pipe(Effect.map(() => this.agentModels(agent))),
      createProfileClient: (agent) => this.#providers.createProfileClient(agent.provider, agent.providerAccountId),
      usageObserver: (agent, model, sessionId) =>
        sideSessionUsageObserver("follow-up", store.database.usage, agent.id, agent.provider, model.id, sessionId),
      redact: (text) => this.#mcp.redact(text),
    };
    const composeFollowUp = followUpComposer(followUpModel);
    this.followUps = new FollowUps({
      database: store.database,
      agents: () => this.listAgents(),
      timezone: options.chosenTimezone,
      agent: (id) => store.get(id),
      sources: options.followUpSources && {
        ...options.followUpSources,
        allowsGitHub: (agentId) => !this.#withholdsGitHub(agentId),
        ...calendarApps(
          () => this.#mcp,
          (id, agentId) => this.#mcpAgentAccess?.(id, agentId) ?? true,
        ),
      },
      idleMs: options.followUpIdleMs,
      review: followUpReviewer(followUpModel),
      routines: (id) => this.listRoutines(id),
      assistance: assistanceModel(followUpModel, store.database.usage, {
        describe: (agent) => {
          const model = backgroundModel(agent, this.agentModels(agent));
          return (
            model && {
              model: model.id,
              remainingPercent: this.#providers.remainingForBackground(
                agent.provider,
                agent.providerAccountId,
                model.id,
              ),
            }
          );
        },
        available: (agent, model) => {
          const key = { ...runAccountOf(agent), model };
          return (
            this.#usageLimits.mayDrain(agent.id) &&
            !this.#usageLimits.isLimited(key) &&
            !this.#usageLimits.isFailed(key, agent.id)
          );
        },
      }),
      compose: (input) =>
        composeFollowUp(input).pipe(
          Effect.tapError((error) =>
            Effect.sync(() =>
              logger.warn("Could not write a message for a due reminder.", { reason: followUpFailureReason(error) }),
            ),
          ),
        ),
      post: (agentId, message) => {
        const threadId = store.get(agentId)?.threadId;
        if (!threadId) return null;
        this.#appendSystemMessage(agentId, message, "thread.proactive-message");
        return threadId;
      },
      turn: (agentId, ref, current) =>
        this.#startReminderTurn(agentId, { ref, current }).pipe(
          Effect.tapError((error) =>
            Effect.sync(() =>
              logger.warn("Could not start a turn for a due reminder.", { agentId, operation: error.operation }),
            ),
          ),
        ),
      busy: (id) => !!this.#conversation.workingSnapshot(id)?.activeTurnId || !!this.#mailbox.nextQueued(id),
      chatSenders: (agentId) => this.#mailbox.mainChatSenders(agentId),
      spare: (id) =>
        !this.#stopping &&
        this.#profileClients.hasSpare() &&
        !this.#conversation.workingSnapshot(id)?.activeTurnId &&
        !this.#mailbox.nextQueued(id),
      redact: (text) => this.#mcp.redact(text),
      arm: () => this.#routineTimer.arm(),
      failed: () => logger.warn("Could not check follow-ups."),
      removedUnreadable: (entries) =>
        logger.warn("Some saved follow-ups had unreadable parts, so these parts were removed.", {
          entries: entries.map(({ list, position }) => `${list}[${position}]`).join(", "),
        }),
    });
    this.#routineTimer = new RoutineTimer(
      () => [
        this.#routines,
        this.#routineReports,
        this.#channelRoutines,
        this.followUps,
        ...(options.extraRoutineSources?.() ?? []),
      ],
      () => this.#initialized && !this.#stopping,
      (code, error) => this.#emitError(code, error),
      this.#forkRoutineRun,
    );
    this.#routineReports = new RoutineReportRetries({
      database: store.database,
      arm: () => this.#routineTimer.arm(),
      excludedAgents: () => new Set([...this.#duplication.pendingAgents(), ...this.#removal.deleting()]),
      emitError: (code, error, agentId) => this.#emitError(code, error, agentId),
      deliver: (report) => this.#deliverLateRoutineReport(report),
    });
    this.#waits = new AgentWaits({
      store: new AgentWaitStore({ database: store.database }),
      mailbox,
      hooks: {
        emit: (event) => this.#emit(event),
        ownsRoutine: (agentId, routineId) => this.#routines.getRecord(agentId, routineId) !== null,
        hasRoutine: (agentId) => this.#routines.listRecordsFor(agentId).length > 0,
        requireKnownAgent: (agentId) => {
          this.#conversation.requireKnownAgent(agentId);
        },
        isSideThread: (agentId, taskId) => this.#tasks.isSideThread(agentId, taskId),
        wokenWaitClosed: (agentId, turnId, wakeDeliveryId) => {
          const answer = this.#turn.wokenWaitClosed(agentId, turnId, wakeDeliveryId);
          if (answer === "answer-due") this.#tools.reopenQuietRoutineRun(turnId);
          return answer;
        },
      },
    });
    const routineResults = new RoutineResultStore(this.#store.database);
    this.#routines = new RoutineScheduler({
      timer: this.#routineTimer,
      waits: this.#waits,
      ...(options.timezone ? { timezone: options.timezone } : {}),
      webhookRoutines: options.webhookRoutines,
      store,
      mailbox,
      conversation: this.#conversation,
      hooks: {
        emit: (event) => this.#emit(event),
        emitError: (code, error, agentId) => this.#emitError(code, error, agentId),
        redactMcp: (text) => this.#mcp.redact(text),
        emitQueue: (agentId) => this.#mailboxSync.emitQueue(agentId),
        scheduleDrain: (agentId) => this.#drain.scheduleDrain(agentId),
        interrupt: (agentId, turnId) => {
          const agent = this.#store.get(agentId);
          const threadId = this.#conversation.snapshotWithTurn(agentId, turnId)?.threadId;
          if (!agent)
            return Effect.fail(
              new RoutineOperationFailed({ cause: new Error(sourceText("error.backend.routineRunNoSession")) }),
            );
          if (!threadId || !this.#runningSession(agent, threadId, turnId)) {
            if (this.#turn.isCompleting(turnId)) return Effect.void;
            return this.#settleTurnWithoutProvider(agentId, turnId, threadId ?? undefined).pipe(
              toRoutineOperationFailed,
              Effect.asVoid,
            );
          }
          const taskThreadId = this.#conversation.isTaskThread(threadId) ? threadId : undefined;
          return this.interrupt(agentId, turnId, taskThreadId).pipe(toRoutineOperationFailed);
        },
        endStarts: (deliveryIds) => this.#drain.endStarts(deliveryIds)?.pipe(toRoutineOperationFailed),
        syncMailboxMessages: (snapshot) => this.#mailboxSync.syncMailboxMessages(snapshot),
        listAgents: () => this.listAgents(),
        excludedAgents: () => new Set([...this.#duplication.pendingAgents(), ...this.#removal.deleting()]),
        continuedRunEnded: (deliveryId) => {
          const turnId = this.#mailbox.getDelivery(deliveryId)?.delivery.turnId;
          const turnClosed = Effect.sync(() => !turnId || !this.#turn.isCompleting(turnId)).pipe(
            Effect.repeat({ until: (closed) => closed, schedule: Schedule.spaced(TURN_CLOSED_POLL) }),
          );
          Effect.runFork(
            turnClosed.pipe(Effect.andThen(this.#recoverRoutineReport(deliveryId)), Effect.forkIn(this.#scope)),
          );
        },
        usageLimited: (agentId, routineId) =>
          this.#routineAtLimit(agentId, routineId) ??
          (!this.#usageLimits.mayDrain(agentId) &&
            !this.#usageLimits.waitsForBackup(agentId) &&
            this.#waitsForLimit(agentId)),
        hasOwnModel: (agentId, routineId) => {
          const agent = this.#store.get(agentId);
          return agent !== undefined && this.#routineModels.runsOwnModel(agent, routineId);
        },
        routineRunsOn: (agentId, routineId) => this.#routineRunsOn(agentId, routineId),
        answerPlace: (routineId) => {
          const { store } = this.messaging;
          const saved = routineResults.destination(routineId);
          if (saved) {
            const connection = store.connection(saved.connectionId);
            const off =
              !connection?.enabled ||
              connection.lastErrorCode !== null ||
              this.messaging.liveState(saved.connectionId) === "secret_storage_unavailable";
            return { ...saved, app: PLATFORM_NAMES[saved.platform], off };
          }
          return store.connections().some((connection) => connection.enabled) ? "openbot" : null;
        },
        signInFailed: (account) => this.#accountsThatAnswered.delete(runAccountKey(account)),
        waitsForBackup: (agentId, routineId) =>
          this.#routineAtLimit(agentId, routineId) === null && this.#usageLimits.waitsForBackup(agentId),
        awaitsRecovery: (deliveryId) => this.#boot.awaitsRecovery(deliveryId),
        routineThread: (agentId, routineId, routineName, listed) =>
          this.#tasks.routineThread(agentId, routineId, routineName, listed),
        archiveFinishedRoutine: (agentId, taskId) => this.#tasks.archiveFinishedRoutine(agentId, taskId),
        waitThread: (agentId, taskId) => this.#tasks.waitThread(agentId, taskId),
        reportThreadHasRoom: (agentId, taskId) => this.#tasks.reportThreadHasRoom(agentId, taskId),
        openReportThread: (agentId, taskId) => this.#tasks.openReportThread(agentId, taskId),
        queueHold: (agentId, taskId) => this.#drain.laneHold(agentId, taskId),
        endNoticeShown: (report) => this.#reportShown(report),
        pauseNoticeShown: ({ agentId, text }) => this.#updateMessagePreview(agentId, text, "report"),
        checkScriptSkips: (run, checkScript) => {
          const agent = this.listAgents().find((entry) => entry.id === run.agentId);
          if (!agent) return Effect.succeed(false);
          return runRoutineCheckScript({
            agent,
            sharedRoot: this.#store.sharedRoot,
            checkScript,
            routineId: run.routineId,
            scheduledFor: run.scheduledFor,
          }).pipe(Effect.map((outcome) => outcome === "skip"));
        },
        forkRun: this.#forkRoutineRun,
        routineDeleted: (agentId, routineId) => {
          const keys = options.agentApiKeys;
          const removeKey = keys ? removeWebhookSecretKey(keys, agentId, routineId) : Effect.void;
          return this.#archiveRoutineThread(agentId, routineId).pipe(Effect.andThen(removeKey));
        },
      },
    });
    this.#hostedSites = new HostedSiteCoordinator({
      store,
      conversation: this.#conversation,
      hostedSites,
      emitError: (code, error, agentId) => this.#emitError(code, error, agentId),
      reportFailure: (code, error, agentId) => {
        this.#reportFailure(code, error, agentId);
      },
      isStopping: () => this.#stopping,
      redact: (text) => this.#mcp.redact(text),
    });
    this.#providers = new ProviderRuntime({
      offProviders: options.offProviders ?? [],
      ...(options.providerAccounts ? { accounts: options.providerAccounts } : {}),
      ...(options.providerIdleRelease ? { idleRelease: options.providerIdleRelease } : {}),
      saveProviderUse: (provider, on) =>
        (options.saveProviderUse?.(provider, on) ?? Effect.void).pipe(toProviderOperationFailed),
      installedCliProviders: options.installedCliProviders ?? [],
      saveInstalledCliChoice: (provider, installed) =>
        (options.saveInstalledCliChoice?.(provider, installed) ?? Effect.void).pipe(toProviderOperationFailed),
      conversation: this.#conversation,
      hooks: {
        bindClient: (client) => {
          client.on("notification", (notification) => {
            if (
              client.provider === "codex" &&
              (notification.method === "turn/started" || notification.method === "turn/completed")
            ) {
              const threadId = getString(notification.params, "threadId");
              if (threadId && notification.method === "turn/started") this.#codexIdleSessions.busy(threadId, client);
              else if (threadId) this.#codexIdleSessions.idle(threadId, client);
            }
            this.#attention.noteProviderNotification(client, notification);
            if (notification.method === "openbot/sessionSettings/updated") {
              const threadId = getString(notification.params, "threadId");
              const agentId = threadId ? this.#conversation.agentForThread(threadId) : undefined;
              if (agentId) this.#emit({ type: "agent-session-settings-changed", agentId });
              return;
            }
            if (this.#scope.state._tag === "Closed") return;
            if (notification.method === SPOKEN_TEXT_METHOD) {
              this.#spokenReplies.handle(notification.params);
              return;
            }
            const notificationThreadId = getString(notification.params, "threadId") ?? "__global__";
            const streamingDelta = isStreamingDelta(notification.method);
            let perThread = this.#notificationQueues.get(client);
            const existingQueue = perThread?.get(notificationThreadId);
            if (
              streamingDelta &&
              (!existingQueue || (!existingQueue.draining && existingQueue.head >= existingQueue.items.length))
            ) {
              try {
                this.#turn.handleStreamingDelta(notification);
              } catch (error) {
                this.#reportNotificationFailure(notification, error);
              }
              return;
            }
            if (!perThread) {
              perThread = new Map();
              this.#notificationQueues.set(client, perThread);
            }
            let queue = existingQueue;
            if (!queue) {
              queue = {
                items: [],
                head: 0,
                draining: false,
                abandoned: false,
                waitingTurnIds: new Set(),
                currentWaiters: null,
              };
              perThread.set(notificationThreadId, queue);
            }
            const startedTurnId =
              notification.method === "turn/started"
                ? (getString(getRecord(notification.params, "turn"), "id") ?? undefined)
                : undefined;
            if (startedTurnId) queue.waitingTurnIds.add(startedTurnId);
            queue.items.push({ notification, streamingDelta, startedTurnId, waiters: null });
            if (!queue.draining) {
              queue.draining = true;
              Effect.runFork(
                this.#drainNotificationQueue(client, perThread, notificationThreadId, queue).pipe(
                  Effect.forkIn(this.#scope, { startImmediately: true }),
                ),
              );
            }
          });
          client.on("request", (request) =>
            Effect.runFork(
              this.#tools.handle(client, request).pipe(Effect.forkIn(this.#scope, { startImmediately: true })),
            ),
          );
        },
        onProvidersReady: () =>
          Effect.gen({ self: this }, function* () {
            const reportReconcileFailure = Effect.catchCause((cause: Cause.Cause<{ readonly cause: unknown }>) =>
              Cause.hasInterruptsOnly(cause)
                ? Effect.failCause(cause)
                : reportOriginalFailure(cause, (failure) => this.#emitError("delivery_reconcile_failed", failure)),
            );
            yield* this.#tasks.endWorkOfGoneTasks().pipe(
              Effect.tap((agentIds) =>
                Effect.sync(() => {
                  for (const id of agentIds) this.#mailboxSync.emitQueue(id);
                }),
              ),
              reportReconcileFailure,
            );
            yield* this.#boot.reconcileUnresolvedDeliveries().pipe(reportReconcileFailure);
            yield* this.#releaseLostTasks();
            yield* this.channels.recover().pipe(reportReconcileFailure);
            this.#channelRoutines.reconcileAll();
            yield* this.#backfillProviderHistory().pipe(Effect.forkIn(this.#scope));
          }).pipe(
            Effect.ensuring(
              Effect.sync(() => {
                this.#drain.scheduleDrains(this.#store.list().map((agent) => agent.id));
                for (const agentId of this.#mailbox.agentsWithEditHolds()) this.#queue.wakeAfterEditHold(agentId);
                if (!this.#stopping) this.#emitRuntimeSnapshot();
              }),
            ),
            toProviderOperationFailed,
          ),
        onProviderLost: (client, lowMemoryStop) => {
          if (lowMemoryStop) this.#delegatedSubagents?.evictAllWarm();
          else this.#delegatedSubagents?.evictProvider(client.provider);
          this.#boot.orphanDeliveriesOf(
            client.provider,
            (agent) => this.#providers.runsOnOwnProcess(agent),
            lowMemoryStop,
          );
          this.#compaction.clientEnded(client);
          this.#codexIdleSessions.clientStopped(client);
          this.#attention.clearPrompts(client);
          this.#attention.clearBrowserTakeovers(client);
          this.#attention.clearApprovals(client);
          Effect.runFork(
            this.#turn
              .interruptTurnsOf(client, { keepRecoverable: true, lowMemoryStop })
              .pipe(Effect.forkIn(this.#scope, { startImmediately: true })),
          );
        },
        onProviderNotBack: (provider) => {
          this.#delegatedSubagents?.evictProvider(provider);
          Effect.runFork(
            this.#boot.reconcileUnresolvedDeliveries({ lostProvider: provider }).pipe(
              Effect.andThen(Effect.suspend(() => this.#settleChannelsOfLostProvider(provider))),
              Effect.catch((failure) => Effect.sync(() => this.#emitError("delivery_reconcile_failed", failure.cause))),
              Effect.forkIn(this.#scope),
            ),
          );
        },
        onClientStopped: (client) =>
          Effect.gen({ self: this }, function* () {
            this.#delegatedSubagents?.evictProvider(client.provider);
            this.#attention.clearPrompts(client);
            this.#attention.clearBrowserTakeovers(client);
            this.#attention.clearApprovals(client);
            this.#compaction.clientEnded(client);
            this.#codexIdleSessions.clientStopped(client);
            yield* this.#warmGenerations.ownerStopped(client);
            yield* this.#turn.interruptTurnsOf(client);
          }),
        lowMemoryStopText: (provider, exit) => {
          const name = agentProviderDescriptor(provider).displayName;
          return lowMemoryStopText(hostMemory, name) ?? agentScopeLowMemoryStopText(exit, name);
        },
        onAgentClientLost: (agentId, client, lowMemoryStop, ranOn) =>
          Effect.gen({ self: this }, function* () {
            this.#attention.clearPrompts(client);
            this.#attention.clearBrowserTakeovers(client);
            this.#attention.clearApprovals(client);
            this.#boot.orphanDeliveriesOfAgent(agentId, ranOn, lowMemoryStop);
            this.#compaction.clientEnded(client);
            yield* this.#turn.interruptTurnsOf(client, { keepRecoverable: true, lowMemoryStop });
            const requesters = this.#mailbox
              .unresolvedDeliveries()
              .flatMap(({ delivery }) =>
                delivery.recipientAgentId === agentId && delivery.sender.kind === "agent"
                  ? [delivery.sender.agentId]
                  : [],
              );
            yield* this.#settleLostDeliveries(agentId).pipe(
              Effect.ensuring(
                Effect.sync(() => {
                  this.#drain.scheduleDrain(agentId);
                  for (const requester of new Set(requesters)) this.#drain.scheduleDrain(requester);
                }),
              ),
            );
          }),
        sharedRoot: () => this.#store.sharedRoot,
        isStopping: () => this.#stopping,
        isProviderBusy: (provider) => this.#isProviderBusy(provider),
        releasePersonWaits: (provider) => this.#attention.detachPromptsOf(provider),
        endDroppedTurns: (provider) => this.#endDroppedTurns(provider),
        isProviderBusyApartFrom: (provider, agentId) => this.#isProviderBusyApartFrom(provider, agentId),
        busyAgentNames: (provider) => this.#busyAgentNames(provider),
        isAgentBusy: (agentId) => this.#runsTurn(agentId),
        isAgentClientBusy: (agentId, client) =>
          this.#turn.runsTurnsOf(client) ||
          this.#runsTurnWithoutClient(agentId) ||
          this.#compaction.heldThreads(agentId).some((threadId) => {
            const holder = this.#conversation.openClientFor(threadId);
            return holder === undefined || holder === client;
          }),
        isAgentStarting: (agentId, provider) => {
          const agent = this.#store.get(agentId);
          return (
            this.#mailbox.startingDeliveriesForAgent(agentId).length > 0 ||
            this.#drain.startingAgentIds(provider).includes(agentId) ||
            (agent !== undefined && this.#startsTurnOn(agent, provider))
          );
        },
        withholdsGitHub: (agentId) => this.#withholdsGitHub(agentId),
        isProviderAssigned: (provider) => this.#store.list().some((agent) => this.#usesProvider(agent, provider)),
        isProviderAssignedToListedAgent: (provider) =>
          withoutWorkflowBuilder(this.#store.list()).some((agent) => this.#usesProvider(agent, provider)),
        afterIdleCheck: () => this.#leftFolderCheck.withPermitsIfAvailable(1)(this.#removeLeftFolders()),
        captureConfigRevision: () => this.#endpoints.committedRevision(),
        endpointsPending: (harness) => this.#endpoints.pending(harness),
        onModelsRelisted: (provider, configRevision) =>
          Effect.gen({ self: this }, function* () {
            const listConfirmed = !this.#listPendingAtStart(provider);
            this.#noteListedAfterStart(this.#providers.currentClient(provider));
            if (isCustomProviderHarness(provider)) this.#endpoints.clearReleased(provider, configRevision);
            if (listConfirmed) yield* this.#releaseUnlistedModels(provider);
            this.#returnToListedModels(provider);
            this.#retryHeldMoves();
          }),
        onModelsReread: (provider) =>
          Effect.gen({ self: this }, function* () {
            if (this.#listPendingAtStart(provider)) return;
            yield* this.#releaseUnlistedModels(provider);
            this.#returnToListedModels(provider);
          }),
        onProviderActivated: (provider, configRevision) =>
          Effect.gen({ self: this }, function* () {
            this.#delegatedSubagents?.evictProvider(provider);
            if (isCustomProviderHarness(provider)) {
              this.#endpoints.clearReleased(provider, configRevision);
              logUnlistedEndpoints(
                provider,
                credentials.customProviders().filter((endpoint) => !this.#endpoints.waits(provider, endpoint.id)),
                this.#providers.listModels(),
              );
            }
            const catalog = requireProviderDriver(provider).catalog;
            const recheck =
              catalog?.partialListAtStart && (catalog.relistAfterStart || this.#endpoints.hasAgentsOffList(provider));
            const listConfirmed = !recheck || (yield* this.#confirmStartupModels(provider));
            yield* this.#endpoints.runExclusive(() =>
              Effect.gen({ self: this }, function* () {
                if (isCustomProviderHarness(provider)) yield* this.#endpoints.moveAgentsToHarness(provider);
                if (!listConfirmed) return;
                yield* catalog?.partialListAtStart
                  ? this.#endpoints.moveAgentsOffModelsUnlistedTwice(provider)
                  : this.#endpoints.moveAgentsOffUnlistedModels(provider);
              }),
            );
            if (listConfirmed) yield* this.#releaseUnlistedModels(provider);
            this.#returnToListedModels(provider);
            this.#retryHeldMoves();
          }),
        onAccountModelsListed: (provider, accountId) =>
          requireProviderDriver(provider).catalog?.partialListAtStart
            ? Effect.void
            : this.#endpoints.moveAccountAgentsOffUnlistedModels(provider, accountId),
        onProviderResumed: (provider) => {
          this.#drain.providerResumed(provider);
          this.#drain.scheduleDrains(
            this.#store
              .list()
              .filter(
                (agent) =>
                  this.#usesProvider(agent, provider) ||
                  (agent.usageLimitReturn?.provider === provider && agent.usageLimitReturn.cause === "provider-error"),
              )
              .map((agent) => agent.id),
          );
          this.#retryHeldMoves();
          this.#emitProviderQueues(provider);
        },
        onProviderHeld: (provider) => this.#emitProviderQueues(provider),
        onSignInRecheckEnded: () => this.#retryHeldMoves(),
        onAccountSignedIn: (provider, accountId) =>
          this.#usageLimits.signedIn(provider, accountId === DEFAULT_PROVIDER_ACCOUNT_ID ? null : accountId),
        onAccountsChanged: () => this.#retryHeldMoves(),
        signedOutText: (agent) => this.#builderClaudeKeyText(agent) ?? this.#poolSignInText(agent),
        onProvidersUnready: () => this.#refreshHeldAgents(),
      },
      emit: (event) => this.#emit(event),
      emitError: (code, error, agentId, context) => this.#emitError(code, error, agentId, context),
      requestTimeoutMs,
      preferredProvider,
      preferredModel,
      preferredReasoningEffort,
      clientFactory,
      bundledExecutables,
      credentials: {
        ...credentials,
        hostedPlan: hostMemory?.host === "hosted",
        ...(options.fitImage ? { fitImage: options.fitImage } : {}),
        ...(credentials.serverEnvironment
          ? {
              agentEnvironment: (inherited, gitConfig, agentId) => ({
                ...credentials.serverEnvironment,
                ...credentials.agentEnvironment?.(inherited, gitConfig, agentId),
              }),
            }
          : {}),
        history: (provider) => {
          const history = credentials.history
            ? credentials.history(provider)
            : providerHistoryPersistence(this.#store.database, provider);
          const append = history?.append;
          return append
            ? {
                ...history,
                append: (threadId, fragment) =>
                  this.#conversation.isRoutineSession(threadId) ? Effect.void : append(threadId, fragment),
              }
            : history;
        },
        servesModel: (modelId) => this.#endpoints.serves(modelId, "opencode"),
        codexTurnContext: new TurnContext(),
        claudeTurnContext: new TurnContext(),
        claudeCompactWindow: (agentId) =>
          (agentId === undefined ? undefined : this.#store.get(agentId)?.compactChatsAt) ??
          credentials.claudeCompactWindow?.(agentId) ??
          null,
        waitsForPerson: (threadId, turnId) => this.#attention.hasAttentionForTurn(threadId, turnId),
        endsQuietWithCallText: (threadId, turnId, answer) => this.#turn.endsQuietWithCallText(threadId, turnId, answer),
        judgeUnfinishedReply: (threadId, turnId, reply, notice) =>
          this.#turn.judgeUnfinishedReply(threadId, turnId, reply, notice),
        openBotAgents: (agentId, turnId) => this.#tools.reachableTeammates(agentId, turnId),
        mcpServers: (agentId) => {
          const servers = credentials.mcpServers();
          if (agentId === undefined && servers === this.#mcp.enabled()) return servers;
          return this.#mcp.record(this.#mcpServersFor(servers, agentId));
        },
        reportMcpDrops: (provider, drops) => this.#mcp.reportDrops(provider, drops),
        mcpEndpoint: (config, agentId) => this.#mcp.endpoint(config, agentId).pipe(toMcpOperationError),
        mcpReconnect: (mcpServerId) => this.#mcp.reconnects(mcpServerId),
        openCodeHost: this.#openCodeHost,
      },
      mcpHandoff: this.#mcp.handoffLog(),
      redactMcp: (text) => this.#mcp.redact(text),
      reportMcpSignIn: (provider, server, signInText) => this.#mcp.reportSignInFailure(provider, server, signInText),
      recordMcpStartFailure: (config) => this.#mcp.recordFailedStart(config),
      mcpAwaitsSignIn: (config) => this.#mcp.awaitsSignIn(config),
    });
    this.#endpoints = new CustomEndpoints({
      store,
      mailbox: this.#mailbox,
      conversation: this.#conversation,
      providers: this.#providers,
      hooks: {
        applyAgentUpdate: (input) => this.#applyAgentUpdate(input).pipe(toEndpointChangeFailed),
        moveOffRemovedModel: (input, returnTo) =>
          this.#applyAgentUpdate(input, undefined, null, false, returnTo).pipe(toEndpointChangeFailed),
        queueAgentUpdate: (input) => this.#applyAgentUpdate(input, undefined, null, true).pipe(toEndpointChangeFailed),
        endpointHarness: (endpointId) => {
          const endpoint = credentials.customProviders().find((provider) => provider.id === endpointId);
          return endpoint ? (endpoint.harness ?? DEFAULT_CUSTOM_PROVIDER_HARNESS) : null;
        },
        savedEndpoints: () =>
          new Map(
            credentials.customProviders().map((endpoint) => [
              endpoint.id,
              {
                harness: endpoint.harness ?? DEFAULT_CUSTOM_PROVIDER_HARNESS,
                modelIds: endpoint.models.map((model) => model.id),
              },
            ]),
          ),
        modelsChanged: () => this.#emit({ type: "status", status: this.getStatus() }),
        stopProfileClients: () =>
          this.#profileClients
            .stopEndpointClients()
            .pipe(
              Effect.andThen(this.#warmGenerations.stopIdle("opencode")),
              Effect.andThen(this.#warmGenerations.stopIdle("pi")),
            ),
        emitError: (code, error, agentId) => this.#emitError(code, error, agentId),
        removedModelBackup: (agent) => {
          const backup = this.#readyBackupOrLowModel(agent);
          return backup ? this.#moveInput(agent.id, backup, backupEffort(agent, backup)) : null;
        },
        noteModelRemoved: (agent, removed) =>
          this.#appendModelSwitchMarker(agent, "model-removed", removed, null, false),
        providerAvailable: (provider) => this.#providerAvailable(provider),
        preference: () => this.#preference(),
        offersNoMoreTo: (limit, agentId) => this.#usageLimits.offersNoMoreTo(limit, agentId),
      },
    });
    this.#compaction = new ContextCompaction({
      timeoutMs: options.contextCompactionTimeoutMs,
      cacheExpiryDelayMs: options.cacheExpiryCompactionDelayMs,
      cacheExpiryEnabled: options.cacheExpiryCompaction,
      backgroundCompactionEnabled: options.backgroundCompaction,
      compactionSize: options.contextCompactionSize,
      changed: () => this.#emitRuntimeSnapshot(),
      store,
      providers: this.#providers,
      emitError: (code, error, agentId, context) => this.#emitError(code, error, agentId, context),
      scheduleDrain: (agentId) => {
        this.#drain.scheduleDrain(agentId);
        this.#announceWorkingAgents(false);
      },
      rotateSession: (agentId, client, threadId) => this.#threads.rotateProviderSession(agentId, client, threadId),
      loadSession: (agentId, client, threadId) =>
        this.#conversation.openClientFor(threadId) === client
          ? Effect.succeed(true)
          : this.#threads.loadExistingSession(agentId, client, threadId),
      rotatesSession: (agentId, threadId) => this.#threads.rotatesSession(agentId, threadId),
      threadAgent: (agent, threadId) => this.#threadAgent(agent, threadId),
      adoptPreparedSession: (agentId, client, threadId, requested) =>
        this.#threads.adoptCompactedSession(agentId, client, threadId, requested),
      runningCompactionMode: (agent) =>
        this.#providers.agentClientRunning(agent) ? this.#compactionMode(agent) : undefined,
      isStopping: () => this.#stopping,
      reported: (threadId, report) => {
        const agentId = this.#conversation.agentForThread(threadId);
        if (agentId) this.emit("contextCompaction", { ...report, agentId });
      },
      saveUsage: (threadId, stored) => {
        const agentId = this.#conversation.agentForThread(threadId);
        if (!agentId) return;
        this.#store.database.saveThreadContextUsage(
          this.#conversation.publicThreadId(agentId, threadId),
          threadId,
          stored,
        );
      },
      compacted: (threadId) => {
        this.#threads.forgetRoutineSource(threadId);
        this.channels.contextCompacted(threadId);
        this.messaging.contextCompacted(threadId);
        this.#browser.contextCompacted?.(threadId);
      },
      compactBeforeCacheExpiry: (agentId, threadId) =>
        Effect.runFork(this.#compactBeforeCacheExpiry(agentId, threadId).pipe(Effect.forkIn(this.#scope))),
    });
    this.#attention = new AttentionRegistry({
      ...(options.userAnswerLimitMs === undefined ? {} : { userAnswerLimitMs: options.userAnswerLimitMs }),
      conversation: this.#conversation,
      browser: this.#browser,
      hostedSites: this.#hostedSites,
      routines: this.#routines,
      ...(approvalAutomation === undefined ? {} : { approvalAutomation }),
      workspaceSandboxed: (agentId) => {
        const agent = store.get(agentId);
        return agent !== undefined && workspaceAccessEnforced(agent);
      },
      confinedWritesAllowed: (agentId, threadId, paths) => {
        const agent = this.#agentWithThreadFolders(agentId, threadId);
        return agent !== undefined && confinedWritesAllowed(agent, store.sharedRoot, paths);
      },
      confinedReadsAllowed: (agentId, threadId, paths) => {
        const agent = this.#agentWithThreadFolders(agentId, threadId);
        return agent !== undefined && confinedReadsAllowed(agent, store.sharedRoot, paths);
      },
      beforeFileChangeAccepted: (client, threadId, agentId, paths) => {
        const workspace = store.get(agentId)?.workspacePath;
        if (!workspace) return Effect.void;
        const queue = threadId ? this.#notificationQueues.get(client)?.get(threadId) : undefined;
        const handled = queue ? awaitNotificationQueueTail(queue) : Effect.void;
        return this.#instructionChanges.beforeAgentWrite(agentId, workspace, paths, handled);
      },
      messagingThread: (threadId) => this.messaging.store.linkForThread(threadId) !== null,
      messagingRequestTurn: (agentId, turnId) => this.#mailbox.answersMessagingRequest(agentId, turnId),
      approvalChatThread: (agentId, threadId) =>
        this.messaging.store.linkForThread(threadId) ? (this.#store.get(agentId)?.threadId ?? threadId) : threadId,
      emit: (event) => {
        this.#emit(event);
        this.#retrySlotWaitersSoon();
        this.#relayTeammateQuestion(event);
      },
      emitError: (code, error, agentId) => this.#emitError(code, error, agentId),
      emitRuntimeSnapshot: () => {
        this.#emitRuntimeSnapshot();
        this.#retrySlotWaitersSoon();
      },
      ...(options.passwordVault === undefined ? {} : { passwordVault: options.passwordVault }),
      ...(options.vaultItems === undefined ? {} : { vaultItems: options.vaultItems }),
      linkWallet: options.linkWallet ?? null,
      nearWallet: options.nearWallet ?? null,
      securityChecks: {
        needed: (agentId, hostname) => {
          const agent = store.get(agentId);
          return (
            agent !== undefined &&
            agentOpenBotMemoryActive(agent) &&
            !this.#memories.securityChecksAllowed(agentId, hostname)
          );
        },
        approve: (agentId, hostname) => this.#memories.allowSecurityChecks(agentId, hostname),
      },
      agentName: (agentId) => store.get(agentId)?.name,
      taskTitle: (agentId, publicThreadId) => {
        const taskId = this.#tasks.taskForThread(publicThreadId);
        return taskId !== null && this.#tasks.has(agentId, taskId)
          ? this.#mcp.redactForAgent(redactText(this.#tasks.require(agentId, taskId).title))
          : undefined;
      },
      noteVaultChange: (agentId, threadId, turnId, text) => this.#tools.postVaultNote(agentId, threadId, turnId, text),
      personAnsweredPrompt: (requestId, answers) => this.#teammateQuestions.answeredByPerson(requestId, answers),
      promptDetached: (requestId) => this.#teammateQuestions.detached(requestId),
      apiKeys: options.agentApiKeys ?? null,
      codexSubagentParent: (...args) => this.#turn.codexSubagentParent(...args),
      lateAnswerTarget: (agentId, publicThreadId) => {
        if (store.get(agentId)?.threadId === publicThreadId) return {};
        const taskId = this.#tasks.taskForThread(publicThreadId);
        return taskId && !this.#tasks.isRoutineThreadId(publicThreadId) ? { taskId } : null;
      },
      routineAnswerTarget: (agentId, publicThreadId, turnId) => {
        const routineId = this.#tasks.routineOfThread(publicThreadId);
        const taskId = this.#tasks.taskForThread(publicThreadId);
        const waits =
          routineId !== null &&
          (this.#routines.getRecord(agentId, routineId) || this.#routines.workflowStepOfTurn(turnId) !== null);
        return taskId && waits ? { taskId, untilNextRun: true } : null;
      },
      userStoppedTurn: (agentId, publicThreadId, turnId) => {
        if (store.get(agentId)?.threadId === publicThreadId) return this.#stopHolds(agentId, null, turnId);
        const taskId = this.#tasks.taskForThread(publicThreadId);
        return (
          taskId !== null && this.#tasks.userStoppedTurn(taskId) === turnId && this.#stopHolds(agentId, taskId, turnId)
        );
      },
      takeoverAnswerDelivery: (deliveryId) => mailbox.isTakeoverAnswerDelivery(deliveryId),
      sendLateAnswer: (
        agentId,
        { taskId, untilNextRun, requestTurnId, workflowStepId },
        text,
        sender,
        kind = "answer",
      ) => {
        if (taskId && untilNextRun) this.#tasks.keepOpenForAnswer(agentId, taskId);
        Effect.runFork(
          this.#sendUserMessage(
            { agentId, text, ...(taskId ? { taskId } : {}) },
            sender,
            undefined,
            workflowStepId && `workflow-step:${workflowStepId}:late-answer:${randomUUID()}`,
            false,
            false,
            undefined,
            {
              kind,
              ...(requestTurnId ? { requestTurnId } : {}),
              ...(workflowStepId ? { workflowStepId } : {}),
            },
          ).pipe(
            Effect.onExit((exit) =>
              Effect.sync(() => {
                if (!workflowStepId) return;
                this.#attention.workflowStepAnswerEnded(workflowStepId, Exit.isSuccess(exit));
                this.#mailboxSync.emitQueue(agentId);
              }),
            ),
            Effect.catch((failure) => Effect.sync(() => this.#emitError("late_answer_failed", failure.cause, agentId))),
            Effect.forkIn(this.#scope, { startImmediately: true }),
          ),
        );
      },
    });
    this.#duplication = new DuplicationGate({
      store,
      mailbox,
      conversation: this.#conversation,
      memories: this.#memories,
      routines: this.#routines,
      hooks: {
        emit: (event) => this.#emit(event),
        listAgents: () => this.listAgents(),
        deleteAgentData: (agent) =>
          this.#removal
            .deleteUncommittedCopy(agent)
            .pipe(toAgentDuplicationFailed, Effect.andThen(this.#removeSharedStudioApp(agent.id))),
        hasAttentionFor: (agentId) => this.#attention.hasAttentionFor(agentId),
        scheduleDrain: (agentId) => this.#drain.scheduleDrain(agentId),
        keepApprovals: (sourceAgentId, copyId) =>
          keepTeammateApprovals(approvalAutomation ?? NO_APPROVAL_AUTOMATION, sourceAgentId, copyId).pipe(
            toAgentDuplicationFailed,
          ),
        keepStudioCopy: (sourceAgentId, copyId) =>
          this.copiedStudioApp(sourceAgentId) && this.#studioShare
            ? this.#studioShare.markCopied(copyId).pipe(toAgentDuplicationFailed)
            : Effect.void,
        routinesDuplicated: (copies) => this.#routineModels.duplicate(copies),
      },
    });
    let userControlTabIds = "";
    let browserPageStates = "";
    let browserPermissions = "[]";
    let browserHttpSignIns = "";
    let browserAppLinkTabs = "[]";
    let browserElementNoteTabs = "[]";
    this.#browser.onChanged((tabs, activeTabId) => {
      this.#attention.cancelTakeoversForMissingTabs(tabs);
      Effect.runFork(this.#browserUploads.retainTabs(tabs).pipe(Effect.forkIn(this.#scope)));
      this.#emit({ type: "browser-changed", tabs, activeTabId });
      const pageStates = tabs.map((tab) => ({
        tabId: tab.id,
        canGoBack: tab.canGoBack === true,
        canGoForward: tab.canGoForward === true,
      }));
      const pageStateKey = JSON.stringify(pageStates);
      if (pageStateKey !== browserPageStates) {
        browserPageStates = pageStateKey;
        this.#emit({ type: "browser-page-state-changed", tabs: pageStates });
      }
      const permissionRequests = browserPermissionRequests(tabs);
      const permissionKey = JSON.stringify(permissionRequests);
      if (permissionKey !== browserPermissions) {
        browserPermissions = permissionKey;
        this.#emit({ type: "browser-permissions-changed", requests: permissionRequests });
      }
      const httpSignIns = browserHttpSignInPrompts(tabs);
      const httpSignInKey = JSON.stringify(httpSignIns);
      if (httpSignInKey !== browserHttpSignIns) {
        browserHttpSignIns = httpSignInKey;
        this.#emit({ type: "browser-http-sign-in-changed", tabs: httpSignIns });
      }
      const appLinkTabs = browserAppLinks(tabs);
      const appLinksKey = JSON.stringify(appLinkTabs);
      if (appLinksKey !== browserAppLinkTabs) {
        browserAppLinkTabs = appLinksKey;
        this.#emit({ type: "browser-app-links-changed", tabs: appLinkTabs });
      }
      const elementNoteTabs = browserElementNotes(tabs);
      const elementNotesKey = JSON.stringify(elementNoteTabs);
      if (elementNotesKey !== browserElementNoteTabs) {
        browserElementNoteTabs = elementNotesKey;
        this.#emit({ type: "browser-element-notes-changed", tabs: elementNoteTabs });
      }
      const held = tabs.filter((tab) => tab.userControl).map((tab) => tab.id);
      if (held.join("\n") === userControlTabIds) return;
      userControlTabIds = held.join("\n");
      this.#emit({ type: "browser-user-control-changed", tabIds: held });
    });
    this.#browser.onDocumentChanged((tabId, documentIds) =>
      Effect.runFork(this.#browserUploads.retainDocuments(tabId, documentIds).pipe(Effect.forkIn(this.#scope))),
    );
    this.#images = new ImageGenRuntime({
      conversation: this.#conversation,
      mailbox,
      hooks: {
        trackItem: (itemId, turnId) => {
          this.#turn.trackItem(itemId, turnId);
        },
      },
    });
    this.#deltas = new DeltaBuffer({
      conversation: this.#conversation,
      database: store.database,
      hooks: { emit: (event) => this.#emit(event) },
    });
    this.#mailboxSync = new MailboxSync({
      database: store.database,
      mailbox,
      conversation: this.#conversation,
      routines: this.#routines,
      scope: () => this.#scope,
      hooks: {
        emit: (event) => this.#emit(event),
        emitError: (code, error, agentId) => this.#emitError(code, error, agentId),
        queueHold: (agentId) =>
          (this.#tasks.oneTurnAtATime(agentId) ? this.channels.queueHold(agentId) : null) ??
          this.#providerRestartHold(agentId) ??
          this.#signInHold(agentId) ??
          this.#ownChatWorkHold(agentId),
        channelRequests: (agentId) => this.#channelRequestReturns.openRequests(agentId),
        threadRequestsChanged: (agentId) => this.#tasks.requestsChanged(agentId),
      },
    });
    this.#reader = new ConversationReader({
      store,
      conversation: this.#conversation,
      mailboxSync: this.#mailboxSync,
      hooks: {
        emit: (event, memberId) => this.#emit(event, memberId),
        listAgents: () => this.listAgents(),
        saveStreamedText: (agentId) => this.#deltas.saveAgent(agentId),
      },
    });
    this.#attachments = new AttachmentGateway({
      conversation: this.#conversation,
      mailbox,
      sharedRoot: store.sharedRoot,
      libraryFolders,
      hooks: {
        emit: (event) => this.#emit(event),
        emitError: (code, error, agentId) => this.#emitError(code, error, agentId),
      },
    });
    this.#browserUploads = new BrowserUploads({
      browser,
      attachments: this.#attachments,
      isStopping: () => this.#stopping,
      takeoverBlock: (agentId, threadId, tabId) => this.#attention.browserTakeoverBlock(agentId, threadId, tabId),
    });
    this.#threads = new ThreadLifecycle({
      store,
      mailbox,
      conversation: this.#conversation,
      memories: this.#memories,
      compaction: this.#compaction,
      mcpServers: (agentId) => this.#mcpServersFor(this.#mcp.enabled(), agentId),
      mcpToolRuntimes: () => this.#mcp.toolRuntimes(),
      mcpEndpoint: (config, agentId) => this.#mcp.endpoint(config, agentId).pipe(toMcpOperationError),
      mcpProxyFingerprint: (configs) => this.#mcp.proxyFingerprint(configs).pipe(toMcpOperationError),
      mcpProxiedServerIds: (configs) => this.#mcp.proxiedServerIds(configs),
      mcpReconnect: (mcpServerId) => this.#mcp.reconnects(mcpServerId),
      releaseMcpToolSessions: (externalThreadId) => this.#mcp.releaseToolSessions(externalThreadId),
      ...(credentials.agentEnvironment ? { agentEnvironment: credentials.agentEnvironment } : {}),
      ...(credentials.serverEnvironment?.SSL_CERT_FILE
        ? {
            codexCommandCertificates: codexCommandCertificates(
              credentials,
              credentials.serverEnvironment.SSL_CERT_FILE,
            ),
          }
        : {}),
      passwordVaultConnected: () => options.passwordVault?.connected() ?? false,
      vaultItems: (agentId) => ({
        available: options.vaultItems?.ready() ?? false,
        cards: options.vaultItems?.hasCards(agentId) ?? false,
        contacts: options.vaultItems?.hasContacts(agentId) ?? false,
        link: options.linkWallet?.connected() ?? false,
        near: options.nearWallet?.ready() ?? false,
      }),
      serverHost: hostMemory !== null && hostMemory.host !== "computer",
      godotGames: !!options.gameBuild?.godot,
      ...(options.hostedStorageGb ? { hostedStorageGb: options.hostedStorageGb } : {}),
      ...(options.agentCursorDrawn ? { agentCursorDrawn: true } : {}),
      ...(options.computerUseOnWayland ? { computerUseOnWayland: true } : {}),
      ...(options.computerUseInputRefused ? { computerUseInputRefused: options.computerUseInputRefused } : {}),
      ...(options.computerUseForegroundInput ? { computerUseForegroundInput: true } : {}),
      ...(options.responseStyle ? { responseStyle: options.responseStyle } : {}),
      ...(options.sharedInstructions ? { sharedInstructions: options.sharedInstructions } : {}),
      ...(options.smallPaymentPolicy ? { smallPaymentPolicy: options.smallPaymentPolicy } : {}),
      memoryReview: () => this.#memoryReview.running(),
      skillRevision: () => options.skillLearning?.() === "automatic",
      sectionTeammates: (agentId) => this.sectionTeammates(agentId),
      channelForThread: (threadId) => this.channels.store.channelForThread(threadId),
      mcpTaskThread: (threadId) => this.#tasks.isMcpTaskThread(threadId),
      branchThread: (threadId) => this.#tasks.isBranchThread(threadId),
      importedHistory: (threadId) => store.database.threadHasEvent(threadId, HISTORY_IMPORTED_EVENT),
      ...(approvalAutomation === undefined
        ? {}
        : { asksFirst: (agentId: string) => !approvalAutomation.autoApproves(agentId) }),
      hooks: {
        isRoutineThread: (threadId) => this.#tasks.isRoutineThreadId(threadId),
        threadAgent: (agent, threadId) => this.#threadAgent(agent, threadId),
        isArchivedThread: (threadId) => this.#tasks.isArchivedThread(threadId),
        shortRoutineCache: (agentId) => this.#routines.runsTooFarApartForLongCache(agentId),
        logRecovery: (agentId, provider, outcome) =>
          logger.warn("Recovered an unavailable provider session.", { agentId, provider, outcome }),
        logReleaseFailure: (provider, error) =>
          logger.warn("Could not close a replaced provider session.", { provider, error }),
        reportMcpDrops: (provider, drops) => this.#mcp.reportDrops(provider, drops),
        recordCodexMcpKeys: (client, keys) => this.#providers.recordCodexMcpKeys(client, keys),
        logHandoffReadFailure: (provider, error) =>
          logger.warn("Could not read the work steps of an earlier provider session.", { provider, error }),
        endThreadWork: (externalThreadId) => this.#turn.endThreadWork(externalThreadId),
        endThreadContext: (threadId) => this.#turn.forgetMovedWork(threadId),
      },
    });
    this.#codexIdleSessions = new CodexIdleSessions({
      releaseAfterMs: options.codexIdleSessions?.releaseAfterMs ?? CODEX_SESSION_IDLE_RELEASE_MS,
      retiredAppReleaseMs: options.codexIdleSessions?.retiredAppReleaseMs ?? CODEX_RETIRED_APP_RELEASE_MS,
      idleLimit: options.codexIdleSessions?.idleLimit ?? CODEX_IDLE_SESSION_LIMIT,
      scope: () => this.#scope,
      tracks: (threadId, client) =>
        this.#conversation.loadedClientFor(threadId) === client &&
        this.#conversation.agentForThread(threadId) !== undefined &&
        !this.#conversation.isRoutineSession(threadId),
      holdsRetiredApp: (threadId) => this.#threads.holdsRetiredApp(threadId),
      release: (threadId, client) =>
        this.#threads.releaseIdleSession(
          threadId,
          client,
          (agentId) => this.#stopping || this.#runsTurn(agentId) || this.#attention.hasAttentionFor(agentId),
        ),
    });
    this.#boot = new BootRecovery({
      store,
      mailbox,
      providers: this.#providers,
      conversation: this.#conversation,
      mailboxSync: this.#mailboxSync,
      threads: this.#threads,
      planContinuation: this.#planContinuation,
      hooks: {
        emitError: (code, error, agentId) => this.#emitError(code, error, agentId),
        redact: (text) => this.#mcp.redact(text),
        redactModelText: (text) => this.#mcp.redactModelText(text),
        turnFailed: (agentId, turnId) => this.#turn.markFailedTurn(agentId, turnId),
        continuesAfterProviderExit: (agentId, turnId, deliveryIds) =>
          this.#turn.continuesAfterProviderExit(agentId, turnId, deliveryIds),
        quietRoutineDelivery: (deliveryId) => {
          const run = this.#routines.runForDelivery(deliveryId);
          return run === null ? !this.#routines.workflowStepFeedsWork(deliveryId) : quietRoutineRun(run);
        },
        quietRunDelivery: (deliveryId) => this.#routines.quietRunForDelivery(deliveryId),
        noUpdateCallTextEndsRun: (deliveryId) => this.#routines.noUpdateCallTextEndsRun(deliveryId),
        retriesAfterRestart: (deliveryId) => this.#routines.retriesAfterRestart(deliveryId),
        openRoutineRun: (deliveryId) => {
          const run = this.#routines.runForDelivery(deliveryId);
          return run !== null && run.status !== "cancelled";
        },
        isRoutineThread: (threadId) => this.#tasks.isRoutineThreadId(threadId),
        threadAgent: (agent, threadId) => this.#threadAgent(agent, threadId),
        executionThreads: () => [...this.channels.store.executionThreads(), ...this.messaging.store.executionThreads()],
        taskThreads: () => this.#tasks.executionThreads(),
        recoverTaskTurn: (threadId, turnId, outcome, startedAt) =>
          this.#tasks.recoverTurn(threadId, turnId, outcome, startedAt),
        deliveryThreadId: (deliveryId) => this.#deliveryThreadId(deliveryId),
        recoverRoutineReport: (deliveryId) => this.#recoverRoutineReport(deliveryId),
        deliverySettled: (deliveryId, terminal) => this.messaging.deliverySettled(deliveryId, terminal),
        taskOpen: (taskId) => this.#tasks.threadId(taskId) !== null,
        relayHeldAnswers: (deliveryId, note) => this.#relayHeldAnswers(deliveryId, note),
        startInProgress: (deliveryId) => this.#drain.startInProgress(deliveryId),
        retryRecovery: (lane) => this.#retryRecovery(lane),
        questionsClosed: (agentId, threadId, titles, turnIds) => {
          this.#attention.noteClosedQuestions(agentId, threadId, titles);
          for (const turnId of turnIds) {
            const stepId = this.#routines.idleWorkflowStepOfTurn(turnId);
            if (stepId) this.#attention.noteWorkflowStepUnanswered(stepId);
          }
        },
      },
    });
    this.channels = new ChannelService(store.database, mailbox, new ChannelImages(store.channelImagesRoot), {
      agents: () => withoutWorkflowBuilder(this.listAgents()),
      generate: (lead, prompt, fallbacks = [], background = false) =>
        Effect.gen({ self: this }, function* () {
          const modelOf = (agent: AgentSummary) =>
            (background
              ? backgroundModel(agent, this.agentModels(agent))
              : this.agentModels(agent).find((item) => item.provider === agent.provider && item.id === agent.model)) ??
            undefined;
          const leadStarted = yield* Effect.result(this.#providers.ensureProvider(lead.provider));
          const leadModel = Result.isSuccess(leadStarted) ? modelOf(lead) : undefined;
          const readyLeadCannotRoute =
            !providerRunsToolless(lead.provider) &&
            Result.isSuccess(leadStarted) &&
            (leadModel !== undefined || this.#listPendingAtStart(lead.provider));
          let selected = lead;
          let model = readyLeadCannotRoute ? undefined : leadModel;
          for (const fallback of fallbacks) {
            if (model) break;
            if (!providerRunsToolless(fallback.provider)) continue;
            if (readyLeadCannotRoute && !this.#usageLimits.mayDrain(fallback.id)) continue;
            if (Result.isFailure(yield* Effect.result(this.#providers.ensureProvider(fallback.provider)))) continue;
            model = modelOf(fallback);
            selected = fallback;
          }
          if (!model && readyLeadCannotRoute)
            return yield* new ProfileGenerationFailed({ cause: new ChannelLeadCannotRoute() });
          if (!model && !background && Result.isSuccess(leadStarted) && this.#listPendingAtStart(lead.provider)) {
            model = savedModelOption(lead);
            selected = lead;
            logger.info("A channel routes with the lead's saved model because its provider is still listing models.", {
              provider: lead.provider,
              model: lead.model,
            });
          }
          if (!model) {
            if (Result.isFailure(leadStarted)) return yield* Effect.fail(leadStarted.failure);
            const unlisted = sourceText("error.backend.channelLeadModelUnavailable");
            if (!background && this.#mayFailOver(lead.id)) this.#holdUnavailableLead(lead, unlisted);
            return yield* new ProfileGenerationFailed({ cause: new Error(unlisted) });
          }
          if (selected !== lead)
            logger.info("A channel used a member's model because the lead's model cannot do this step.", {
              leadProvider: lead.provider,
              leadModel: lead.model,
              provider: selected.provider,
              model: selected.model,
            });
          if (model.id !== selected.model)
            logger.info("A channel summary uses the provider's smaller model.", {
              provider: selected.provider,
              model: model.id,
              memberModel: selected.model,
            });
          const turnModel = background
            ? withBackgroundEffort(model)
            : model.id === selected.model
              ? { ...model, defaultReasoningEffort: selected.reasoningEffort }
              : model;
          const memberCannotRoute = (cause: unknown) =>
            !background && !readyLeadCannotRoute && selected !== lead && !leadTakesRequestAfter(cause);
          const client = this.#providers.createProfileClient(selected.provider, selected.providerAccountId);
          if (!background) this.#usageLimits.tryStarted(selected.id);
          let providerError: RoutingFailure | null = null;
          let certificateFailure = false;
          const recordUsage = sideSessionUsageObserver(
            background ? "channel-summary" : "channel-routing",
            store.database.usage,
            selected.id,
            selected.provider,
            turnModel.id,
          );
          const observe = (notification: AppServerNotification) => {
            recordUsage(notification);
            const params = notification.params;
            if (notification.method === "turn/completed") {
              const turn = getRecord(params, "turn");
              const error = getRecord(turn, "error");
              if (turn?.status === "failed" && routingCertificateFailure(error)) {
                const cause = classifyFailure(error);
                certificateFailure = cause === "provider_unavailable" || cause === "unknown";
              }
              return;
            }
            if (notification.method !== "error" || !isRecord(params) || params.willRetry === true) return;
            const error = getRecord(params, "error");
            const message = getString(params, "message") ?? getString(error, "message") ?? "";
            const causeCode = usageLimitCause(
              isCauseCode(params.causeCode) ? params.causeCode : classifyFailure(error ?? message),
              message,
            );
            providerError = {
              causeCode,
              message,
              failsOver: failsOver(causeCode, params, message),
              refusedRequest: causeCode === "invalid_request" && params.refusedRequest === true,
              ...reportedRetryAfter(params),
            };
            certificateFailure = routingCertificateFailure(error, message);
          };
          return yield* this.#profileClients
            .run(client, (cancelled) =>
              generateTextWithoutTools(
                client,
                turnModel,
                prompt,
                cancelled,
                observe,
                "text",
                [],
                null,
                claudeSettingsFolder(selected),
              ),
            )
            .pipe(
              Effect.tapError((failure) => {
                if (readyLeadCannotRoute)
                  logger.warn("A member's model failed in a step that the lead's model cannot do.", {
                    provider: selected.provider,
                    model: selected.model,
                    cause: failureMessages(failure.cause).map((message) => this.#mcp.redact(message)),
                  });
                if (Result.isSuccess(leadStarted) && memberCannotRoute(failure.cause) && this.#mayFailOver(lead.id))
                  this.#holdUnavailableLead(lead, sourceText("error.backend.channelLeadModelUnavailable"));
                const limit =
                  failure instanceof GenerationUsageLimitError
                    ? failure
                    : failure.cause instanceof Error && isPlanLimitDiagnostic(failure.cause.message)
                      ? { resetsAt: null, creditsRefused: false, spendLimit: false }
                      : null;
                if (limit)
                  return this.#usageLimits.reached(
                    selected.id,
                    limit.resetsAt,
                    selected.model,
                    runAccountOf(selected),
                    false,
                    limit.creditsRefused,
                    null,
                    [],
                    limit.spendLimit,
                  );
                const signedOut = providerError ? null : routingSignInRefusal(failure.cause);
                if (!background && selected === lead && signedOut && this.#mayFailOver(lead.id)) {
                  this.#holdUnavailableLead(lead, signedOut);
                  return Effect.void;
                }
                const failed: RoutingFailure | null = providerError ?? routingStartTimeout(failure.cause);
                if (!background && selected === lead && failed?.failsOver && this.#mayFailOver(lead.id)) {
                  const resetDelayMs = providerResetDelayMs(failed.message, failed.retryAfterMs);
                  const spent = resetDelayMs === null && isBalanceDiagnostic(failed.message);
                  const refused = failed.causeCode === "authentication";
                  const run = runAccountOf(lead);
                  const offline = isOfflineDiagnostic(failed.message)
                    ? this.#computerOffline(lead.provider)
                    : Effect.succeed(false);
                  const waitOffline = Effect.sync(() => {
                    const key = this.#usageLimits.failureKey(lead.id, lead.model, run);
                    if (key !== null && this.#offlineBackup(lead)) this.#turn.holdUntilOnline(lead.id, key);
                  });
                  const moveLead = Effect.sync(() =>
                    logger.info("A provider error stopped a routing turn, so the lead moves to its backup model.", {
                      provider: lead.provider,
                      model: lead.model,
                      cause: failed.causeCode,
                    }),
                  ).pipe(
                    Effect.andThen(
                      spent && !refused
                        ? this.#usageLimits.spentWindowReset(lead.id, lead.model, run)
                        : Effect.succeed(null),
                    ),
                  );
                  const failLead = moveLead.pipe(
                    Effect.flatMap((windowReset) =>
                      windowReset !== null
                        ? this.#usageLimits.reached(lead.id, windowReset, lead.model, run, false, true)
                        : Effect.sync(() => {
                            this.#usageLimits.failed(
                              lead.id,
                              lead.model,
                              resetDelayMs,
                              spent,
                              refused,
                              false,
                              failed.message,
                              isLastingGeminiRefusal(lead.provider, failed.message),
                              failed.causeCode === "usage_limit",
                              run,
                              failed.causeCode,
                            );
                            const balanceEmpty = resetDelayMs === null && (spent || failed.causeCode === "billing");
                            this.#usageLimits.refused(lead.id, failed.causeCode, balanceEmpty, lead.model, run);
                          }),
                    ),
                  );
                  return offline.pipe(Effect.flatMap((isOffline) => (isOffline ? waitOffline : failLead)));
                }
                return Effect.void;
              }),
              Effect.mapError((failure) => {
                if (readyLeadCannotRoute) return new ProfileGenerationFailed({ cause: new ChannelLeadCannotRoute() });
                if (memberCannotRoute(failure.cause))
                  return new ProfileGenerationFailed({
                    cause: new Error(sourceText("error.backend.channelLeadModelUnavailable"), { cause: failure }),
                  });
                const failed: RoutingFailure | null = providerError ?? routingStartTimeout(failure.cause);
                const ended =
                  failure instanceof ProfileGenerationFailed && failure.cause instanceof Error ? failure.cause : null;
                const exited = ended?.message === sourceText("error.agent.profileDisconnected");
                const cause =
                  failed && isGeminiAccountDisabled(selected.provider, failed.message)
                    ? "permission"
                    : failed && !isGeminiLocationRefusal(selected.provider, failed.message)
                      ? failed.causeCode
                      : "unknown";
                const connectionFailed =
                  certificateFailure && (cause === "provider_unavailable" || cause === "unknown");
                const shown =
                  background || selected !== lead || failed?.refusedRequest
                    ? null
                    : (channelLeadFailureText(connectionFailed ? "network" : cause) ??
                      (exited ? channelLeadFailureText("provider_exited") : null));
                const replaced =
                  exited ||
                  ended?.message === sourceText("error.agent.profileFailed") ||
                  routingStartTimeout(ended) !== null;
                return shown && ended && replaced
                  ? new ProfileGenerationFailed({ cause: new Error(shown, { cause: ended }) })
                  : failure;
              }),
            );
        }).pipe(toChannelOperationError),
      schedule: (agentId) => {
        this.#drain.scheduleDrain(agentId);
        for (const channelId of this.#requestedChannelContexts.get(agentId)?.keys() ?? [])
          this.#drain.scheduleChannelDrain(agentId, channelId);
      },
      fromChrome: (deliveryId, personIds) => {
        this.#noteChannelPeople(deliveryId, personIds);
        markDeliveries(this.#fromChrome, [deliveryId]);
      },
      steeredByOther: (deliveryId, personId) => this.#noteChannelPeople(deliveryId, [personId]),
      settleUnconfirmedStart: (deliveryId) => this.#drain.settleUnconfirmedStart(deliveryId),
      turnSettled: (turnId) => this.#turn.turnStartedAt(turnId) === null && !this.#turn.isCompleting(turnId),
      spareGeneration: () => this.#profileClients.hasSpare(),
      endStarts: (deliveryIds) => this.#drain.endStarts(deliveryIds)?.pipe(toChannelOperationError),
      contextCharacters: (agentId, threadId) => {
        const agent = this.#store.get(agentId);
        const session = agent ? this.#store.database.activeProviderSession(threadId, agent.provider) : null;
        return session ? this.#compaction.contextInputCharacters(session.externalSessionId) : 120_000;
      },
      reportsCompactions: (agentId) => this.#reportsCompactions(agentId),
      quietTurn: (turnId) => this.#turn.quietChannelTurn(turnId),
      channelNote: (turnId, messageId) => this.#turn.channelNote(turnId, messageId),
      failedAttempt: (messageId) => this.#turn.isFailedAttempt(messageId),
      provisionalAnswers: (agentId) => {
        const agent = this.#store.get(agentId);
        return (agent ? this.#providers.clientForAgent(agent)?.provisionalAnswers : undefined) === true;
      },
      forgetThread: (threadId) => this.#forgetExecutionThread(threadId).pipe(toChannelOperationError),
      removeFromSidebar: (channelId) =>
        (this.#sidebarLayout?.removeAgent(channelId) ?? Effect.void).pipe(
          Effect.asVoid,
          Effect.catch((failure) =>
            Effect.sync(() =>
              logger.warn("Could not remove a deleted channel from the sidebar.", { channelId, error: failure.cause }),
            ),
          ),
        ),
      loadedSnapshot: (threadId) => this.#conversation.loadedExecutionSnapshot(threadId),
      selfStartedOrigins: (turnId) => this.#turn.selfStartedOrigins(turnId),
      channelTurnLimit: (agentId) => this.#drain.channelTurnLimit(agentId),
      busy: (agentId, channelId) =>
        this.#channelHeld(agentId) ||
        this.#drain.channelTurnFull(agentId, channelId) ||
        (this.#tasks.oneTurnAtATime(agentId) &&
          (Boolean(this.#conversation.workingSnapshot(agentId)?.activeTurnId || this.#mailbox.nextQueued(agentId)) ||
            this.#mailbox.laneActive(agentId, null) ||
            this.#conversation.workingTaskSnapshots(agentId).some((snapshot) => snapshot.activeTurnId))),
      usageLimited: (agentId) => this.#channelHeld(agentId),
      queueHold: (agentId, channelId) => publicHold(this.#drain.taskHold(agentId, channelLane(channelId))),
      silentService: (turnId) => {
        const service = this.#silentTurns.channelService(turnId);
        return service && this.#mcp.redact(service).slice(0, CHANNEL_WAIT_SERVICE_NAME_LIMIT);
      },
      retry: (agentId) => this.#usageLimits.retry(agentId),
      skipAtLimit: (task) => {
        const agentId =
          task.ownerAgentId ??
          (this.channels.store.exists(task.channelId) ? this.channels.store.get(task.channelId).leadAgentId : null);
        if (agentId !== null && (this.#usageLimits.waitsForBackup(agentId) || this.#mayFailOver(agentId))) return false;
        return this.#channelRoutines.skipAtLimit(task.channelId, task.requestMessageId);
      },
      quietRoutineRequest: (requestMessageId) => this.#channelRoutines.quietRun(requestMessageId),
      scheduledRoutineRequest: (requestMessageId) => this.#channelRoutines.scheduledRun(requestMessageId),
      routineRequestTimezone: (requestMessageId) => this.#channelRoutines.timezoneForRequest(requestMessageId),
      usageLimitBackup: (agentId) => this.#mayFailOver(agentId),
      waitsAtLimit: (agentId, taskId) => this.#startPausedBackupsForNewWork(agentId, [taskId]),
      failedOver: (agentId) => {
        const agent = this.#store.get(agentId);
        if (agent === undefined) return false;
        if (this.#waitsForConnection(agentModelChoice(agent), agentId)) return this.#offlineBackup(agent) !== undefined;
        return this.#usageLimits.passesOver(agentId) && this.#mayFailOver(agentId);
      },
      steersWhenBusy: (agentId) => {
        const agent = this.#store.get(agentId);
        return (
          agent !== undefined &&
          this.#steersWhenBusy(agent) &&
          agentSteersTurns({ provider: agent.provider, model: agent.model }, this.#endpoints.available())
        );
      },
      steer: (agentId, threadId, turnId, messageId, text, meta) =>
        Effect.gen({ self: this }, function* () {
          this.#turn.keepChannelTurnAnswers(turnId);
          const agent = this.#store.get(agentId);
          const session = agent ? this.#store.database.activeProviderSession(threadId, agent.provider) : null;
          const client = agent ? this.#providers.clientForAgent(agent) : null;
          if (!agent || !session || !client) return "rejected" as const;
          const smallPaymentTurnNote = (() => {
            const latestSnapshot = options.smallPaymentPolicy?.();
            if (!latestSnapshot) return null;
            const isHumanMember = meta?.authorKind === "member" && !meta.authorId.startsWith("agent:");
            const delivery: SmallPaymentDeliveryContext = {
              senderKind: isHumanMember
                ? "user"
                : meta?.authorKind === "member"
                  ? "agent"
                  : (meta?.authorKind ?? "unknown"),
              trustedOwner: isHumanMember ? this.#isTrustedOwner(meta.authorId) : false,
              externalChat: false,
              channelId: meta?.channelId ?? threadId,
              isReminder: false,
              isLiveVoice: false,
            };
            return evaluateSmallPaymentTurnNote(latestSnapshot.policy, {
              agentId: agent.id,
              deliveries: [delivery],
              isSideThread: threadId !== agent.threadId,
              sessionHadSmallPaymentPolicy: this.#threads.sessionHasSmallPaymentPolicy(session.externalSessionId),
              sessionPolicyFingerprint: this.#threads.sessionSmallPaymentFingerprint(session.externalSessionId),
              currentPolicyFingerprint: latestSnapshot.fingerprint,
            });
          })();
          const steerText = smallPaymentTurnNote ? `${smallPaymentTurnNote}${CURRENT_MESSAGE_SEPARATOR}${text}` : text;
          const releaseQuestions = Effect.sync(() => this.#attention.releaseForUserMessage(agentId, threadId, turnId));
          const steerFirst = agent.provider === "claude";
          if (!steerFirst) yield* releaseQuestions;
          return yield* client
            .request(
              "turn/steer",
              {
                threadId: session.externalSessionId,
                expectedTurnId: turnId,
                clientUserMessageId: messageId,
                ...(steerFirst && this.#attention.asksUserInTurn(agentId, threadId, turnId)
                  ? { waitsForRunningTools: true }
                  : {}),
                input: [{ type: "text", text: steerText }],
              },
              decodeRecordResponse,
            )
            .pipe(
              Effect.match({
                onSuccess: () => "accepted" as const,
                onFailure: (failure) =>
                  isRequestTimeout(failure.cause, "turn/steer") ? ("uncertain" as const) : ("rejected" as const),
              }),
              Effect.ensuring(steerFirst ? releaseQuestions : Effect.void),
            );
        }),
      releaseQuestions: (agentId, threadId, turnId) => this.#attention.releaseForUserMessage(agentId, threadId, turnId),
      interrupt: (agentId, turnId, threadId) => this.interrupt(agentId, turnId, threadId).pipe(toChannelOperationError),

      changed: (channelId, revision, messagesOnly) => {
        if (!messagesOnly) {
          this.#channelRoutines.reconcile(channelId);
          this.#returnChannelResults(channelId);
          for (const agentId of this.#channelRequestReturns.requesterIds(channelId))
            if (this.#store.has(agentId)) this.#mailboxSync.emitQueue(agentId);
          this.#routineTimer.arm();
        }
        this.#emit({ type: "channels-changed", channelId, revision });
      },
      memoriesChanged: (channelId) => this.#emit({ type: "channel-memories-changed", channelId }),
      ...(options.channelPersonAgentLevel ? { personAgentLevel: options.channelPersonAgentLevel } : {}),
      ...(options.channelRemotePerson ? { remotePerson: options.channelRemotePerson } : {}),
      routines: {
        list: (channelId) => this.#channelRoutines.list(channelId),
        create: (input) => this.#channelRoutines.create(input),
        update: (input) => this.#channelRoutines.update(input),
        delete: (input) => this.#channelRoutines.delete(input),
        timezone: options.timezone ?? localTimezone,
      },
      settleMissedRoutines: (channelId) => this.#channelRoutines.settleMissedOnRestore(channelId),
      routinesChanged: (channelId) => this.#emit({ type: "channel-routines-changed", channelId }),
      queueHoldChanged: () => {
        for (const agent of this.#store.list())
          if (this.#mailbox.queuedDeliveryIds(agent.id).length) this.#mailboxSync.emitQueue(agent.id);
      },
      memberFoldersChanged: (agentIds) => {
        for (const agentId of agentIds) this.#conversation.unloadAgentThreads(agentId);
      },
      error: (error) => this.#emitError("channel_coordination_failed", error),
      routingFailed: ({ channelId, taskId, lead, error }) =>
        routingLogger.warn("channel_coordination_failed", {
          channelId,
          taskId,
          ...(lead ? { provider: lead.provider, model: lead.model, effort: lead.reasoningEffort } : {}),
          cause: failureMessages(error).map((message) => this.#mcp.redact(message)),
        }),
      summaryFailed: ({ channelId, lead, error, pauseMs }) =>
        logger.warn("A background channel summary failed.", {
          channelId,
          provider: lead.provider,
          model: backgroundModel(lead, this.agentModels(lead))?.id ?? lead.model,
          cause: failureMessages(error).map((message) => this.#mcp.redact(message)),
          pauseMs,
        }),
      workFailed: (failure) => {
        if (this.emit("channelWorkFailed", failure) || !failure.stopped) return;
        this.#unheardChannelStops = [...this.#unheardChannelStops, failure].slice(-UNHEARD_CHANNEL_STOP_LIMIT);
      },
    });
    this.#channelRequestReturns = new ChannelRequestReturns(this.channels, mailbox, {
      agentExists: (agentId) => this.#store.has(agentId),
      taskOpen: (taskId) => this.#tasks.threadId(taskId) !== null,
      delivered: (recipientAgentId, deliveryIds) =>
        Effect.gen({ self: this }, function* () {
          for (const deliveryId of deliveryIds) yield* this.#steerAgentMessage(recipientAgentId, deliveryId, false);
          this.#mailboxSync.emitQueue(recipientAgentId);
          this.#drain.scheduleDrain(recipientAgentId);
        }),
      error: (error) => this.#emitError("channel_request_return_failed", error),
    });
    this.#channelRoutines = new ChannelRoutineScheduler({
      channels: this.channels,
      hooks: {
        changed: (channelId) => {
          this.#emit({ type: "channel-routines-changed", channelId });
          this.#routineTimer.arm();
        },
        emitError: (code, error) => this.#emitError(code, error),
        usageLimited: (channelId) => {
          const lead = this.channels.store.get(channelId).leadAgentId;
          return (
            lead !== null &&
            !this.#usageLimits.mayDrain(lead) &&
            !this.#usageLimits.waitsForBackup(lead) &&
            this.#waitsForLimit(lead)
          );
        },
        forkRun: this.#forkRoutineRun,
      },
    });
    this.routineRecords = new RoutineRecords({
      database: store.database,
      agentRoutines: this.#routines,
      channelRoutines: this.#channelRoutines,
      agentExists: (agentId) => this.listAgents().some((agent) => agent.id === agentId),
      channelExists: (channelId) =>
        this.channels.store.exists(channelId) && this.channels.store.parentId(channelId) === channelId,
      channelRoutinesChanged: (channelId) => this.#emit({ type: "channel-routines-changed", channelId }),
      routinesHeld: () => this.#routineTimer.held,
    });
    this.messaging = new MessagingThreads(store.database, mailbox, {
      schedule: (agentId) => this.#drain.scheduleDrain(agentId),
      queueChanged: (agentId) => this.#mailboxSync.emitQueue(agentId),
      busy: (agentId, linkId) =>
        this.#mailbox.inMessagingLane(agentId, linkId)
          ? this.#mailbox.laneActive(agentId, MESSAGING_LANE) ||
            this.#mailbox.laneQueuedIds(agentId, MESSAGING_LANE).length > 0 ||
            this.#drain.messagingTurnActive(agentId)
          : Boolean(this.#conversation.workingSnapshot(agentId)?.activeTurnId || this.#mailbox.nextQueued(agentId)),
      laneBusy: (agentId, lane) => this.#drain.busyWithOtherWork(agentId, lane),
      interrupt: (agentId, turnId, threadId) => this.interrupt(agentId, turnId, threadId).pipe(toMessagingThreadFailed),
      forgetThread: (threadId) => this.#forgetExecutionThread(threadId).pipe(toMessagingThreadFailed),
      ownChat: (threadId) => this.#store.ownsThread(threadId),
      appendSystemMessage: (agentId, sideThreadId, message) =>
        sideThreadId
          ? this.#appendSideThreadSystemMessage(agentId, sideThreadId, message, "messaging.undelivered")
          : this.#appendSystemMessage(agentId, message, "messaging.undelivered"),
      contextSession: (agentId, threadId) => {
        const agent = this.#store.get(agentId);
        if (!agent || !this.#reportsCompactions(agentId)) return null;
        return this.#store.database.activeProviderSession(threadId, agent.provider)?.externalSessionId ?? null;
      },
      progressUpdates: (agentId) =>
        (options.responseStyle?.() ?? DEFAULT_RESPONSE_STYLE) === "natural"
          ? (this.#store.get(agentId)?.provider ?? null)
          : null,
    });
    this.#memoryHold = new MemoryHold({
      memory: hostMemory,
      chosenTurnLimit: () => hostTurnLimits?.turnLimit() ?? null,
      hooks: {
        scheduleAll: () => this.#drain.scheduleDrains(this.#store.list().map((agent) => agent.id)),
        retryWaiting: () => this.#drain.retrySlotWaiters(),
        releaseIdleThreads: () =>
          Effect.sync(() => this.#codexIdleSessions.releaseIdle()).pipe(
            Effect.andThen(this.#providers.releaseIdleThreads()),
          ),
        releaseExtraIdleThreads: () => this.#providers.releaseExtraIdleThreads(),
        releaseQuietBackgroundThreads: () =>
          this.#providers.releaseQuietBackgroundThreads({
            tellAgent: true,
            stopped: (threadId, work) => {
              const agentId = this.#conversation.agentForThread(threadId);
              if (!agentId) return;
              this.#turn.stoppedPrograms.addTold(
                agentId,
                work.map((label) => this.#mcp.redact(label)),
              );
            },
          }),
        releaseIdleBrowserTabs: () =>
          Effect.suspend(
            () =>
              this.#browser.releaseIdleTabs?.(new Set(this.#store.database.readRunningTurnIds().keys())) ?? Effect.void,
          ),
        emitError: (code, error, agentId) => this.#emitError(code, error, agentId),
      },
    });
    this.#silentTurns = new SilentTurns({
      candidates: () => this.#turn.silentTurns(),
      running: () => this.#turn.hasRunningTurns(),
      changed: () => this.#emitRuntimeSnapshot(),
      channelChanged: (channelId) => this.channels.serviceSilenceChanged(channelId),
      noticeAfterMs: options.turnSilenceNoticeMs,
    });
    this.#usageLimits = new UsageLimitGate({
      store,
      hooks: {
        emit: (event) => this.#emit(event),
        emitRuntimeSnapshot: () => this.#emitRuntimeSnapshot(),
        scheduleDrain: (agentId) => this.#drain.scheduleDrain(agentId),
        readUsage: (provider, model, accountId) =>
          this.#providers.usage({ provider, model, ...(accountId ? { accountId } : {}) }).pipe(toUsageReadFailed),
        held: (agentIds) => {
          const waiting = agentIds.filter((agentId) => this.#waitsAtLimit(agentId));
          return Effect.sync(() => {
            for (const agentId of agentIds) this.#drain.scheduleDrain(agentId);
            this.#startPausedBackups(waiting);
          }).pipe(
            Effect.andThen(this.#settleHeldQueues(waiting)),
            Effect.catch((failure) => Effect.sync(() => this.#emitError("usage_limit_hold_failed", failure.cause))),
            Effect.forkIn(this.#scope, { startImmediately: true }),
            Effect.asVoid,
          );
        },
        waits: (agentId) => this.#waitsAtLimit(agentId),
        paused: (agentId, deliveryIds) => this.#tellRequestersOfLimitWait(agentId, deliveryIds),
        released: (limit) =>
          this.channels.wake().pipe(
            Effect.catch((failure) => Effect.sync(() => this.#emitError("usage_limit_release_failed", failure.cause))),
            Effect.andThen(
              Effect.forEach(
                this.#store
                  .list()
                  .filter(
                    (agent) =>
                      (agent.usageLimitReturn?.provider === limit.provider &&
                        agent.usageLimitReturn.model === limit.model) ||
                      this.#waitsOnAccount(agent, limit) ||
                      this.#runsLanesOn(agent.id, limit.provider),
                  ),
                (agent) => Effect.sync(() => this.#drain.scheduleDrain(agent.id)),
                { discard: true },
              ),
            ),
            Effect.andThen(Effect.sync(() => this.#retryHeldMoves())),
            Effect.forkIn(this.#scope, { startImmediately: true }),
            Effect.asVoid,
          ),
        credentialChanged: (provider, accountId) => {
          if (this.#hasSignIn(provider, accountId)) this.#resumeRoutinesAfterSignIn({ provider, accountId });
        },
        signInCoversAccount: (provider) => ProviderAccounts.signInCoversAccount(provider),
        readsUsage: (provider) => agentProviderDescriptor(provider).reportsUsage,
        offeredNoMore: (limit) => {
          Effect.runFork(
            this.#endpoints
              .moveAgentsOffRefusedModel(limit)
              .pipe(Effect.forkIn(this.#scope, { startImmediately: true })),
          );
        },
        sharedModels: ({ provider, accountId, model }) =>
          modelsOnSharedLimit(
            provider,
            model,
            this.agentModels({ provider, ...(accountId ? { providerAccountId: accountId } : {}) }),
          ),
      },
    });
    this.#lowUsage = new LowUsageSwitch({
      accounts: (agent, choice) => this.#usageAccounts(agent, choice),
      windows: (choice) => this.#providers.keptUsageWindows(choice.provider, choice.providerAccountId, choice.model),
      readWhenStale: (provider) => this.#readUsageWhenStale(provider),
      reading: (provider) => this.#poolReading.has(provider),
    });
    const turnInputHooks: TurnInputHooks = {
      isTrustedOwner: (memberId) => this.#isTrustedOwner(memberId),
      tagReferences: (agentId, threadId) => this.#tagReferences(agentId, threadId),
      liveVoiceRelayed: (deliveryId) => this.#liveVoiceRelayed.get(deliveryId) ?? null,
      spoken: (deliveryId) => this.#spokenDeliveries.has(deliveryId),
      fromChrome: (deliveryId) => this.#fromChrome.has(deliveryId),
      appChrome: (agentId, threadId, deliveries) => this.#tools.appChrome(agentId, threadId, deliveries),
      sendsVoiceAudio: (provider) => this.#sendsVoiceAudio?.(provider) === true,
      sharedComputers: (memberId) => this.#sharedComputers(memberId),
      senderRole: (memberId) => this.#senderRole(memberId),
      closedQuestions: (deliveryId) => this.#closedQuestionNotes.get(deliveryId)?.titles ?? [],
      personAnswers: (delivery) => this.#teammateQuestions.personAnswers(delivery),
      dropClosedTeammateQuestion: (deliveryId) => this.#teammateQuestions.dropIfClosed(deliveryId),
      chatGuidance: (...args) => this.followUps.chatGuidance(...args),
    };
    this.#drain = new DrainScheduler({
      channels: this.channels,
      messaging: this.messaging,
      store,
      mailbox,
      mailboxSync: this.#mailboxSync,
      conversation: this.#conversation,
      providers: this.#providers,
      duplication: this.#duplication,
      profileSave: this.#profileSave,
      compaction: this.#compaction,
      routines: this.#routines,
      threads: this.#threads,
      memory: this.#memoryHold,
      usageLimits: this.#usageLimits,
      planContinuation: this.#planContinuation,
      tasks: this.#tasks,
      hooks: {
        apiReference: options.apiReference ?? automaticApiReference,
        emitError: (code, error, agentId, context) => this.#emitError(code, error, agentId, context),
        prepareGame: (agent) => {
          if (options.gameBuild)
            Effect.runFork(options.gameBuild.prepare(gameProject(agent)).pipe(Effect.forkIn(this.#scope)));
        },
        runsSubagents: (agentId) => this.#turn.runsSubagents(agentId),
        redactMcp: (text) => this.#mcp.redact(text),
        ...turnInputHooks,
        hasMeetingTranscript: (threadId) => this.#meet?.hasTranscript(threadId) ?? false,
        ...(options.smallPaymentPolicy ? { smallPaymentPolicy: options.smallPaymentPolicy } : {}),
        reminderText: (agent, threadId, ref) => this.followUps.reminderText(agent, threadId, ref),
        reminderFailed: (ref) => this.followUps.reminderFailed(ref),
        restartWakeNote: (threadId) => this.#restartStops.wakeNote(threadId),
        isStopping: () => this.#stopping,
        isDeleting: (agentId) => this.#removal.deleting().has(agentId),
        servesModel: (model, provider, configRevision) => this.#endpoints.servesClient(model, provider, configRevision),
        requeueChannelDelivery: (deliveryId, continueWork, backupWait) =>
          this.channels.requeueForLimit(deliveryId, continueWork, backupWait),
        blockedBackups: (agentId) => this.#retryBlockedBackups(agentId, null),
        mayFailOver: (agentId) => this.#mayFailOver(agentId),
        mayContinueOnBackup: (agentId) => this.#mayContinueStoppedWork(agentId),
        runAgent: (agent, taskId) => this.#laneRunAgent(agent, taskId),
        runStarted: (agent, taskId, run, messageIds) => {
          const lane = this.#laneOfTask(taskId);
          if (!lane) return;
          if (lane.models === this.#threadModels) this.#noteThreadModelMove(agent, lane.threadId, run, messageIds[0]);
          lane.models.runStarted(agent, lane.key, run);
          noteThreadRun(this.#store.database.connection, lane.threadId, run, messageIds);
        },
        runFailsOver: (agent, taskId, run) => {
          const lane = this.#laneOfTask(taskId);
          return lane?.models.failsOver(agent, lane.key, agentModelChoice(run)) ?? false;
        },
        turnEndState: (turnId) =>
          this.#turn.isCompleting(turnId) ? "completing" : this.#turn.hasEnded(turnId) ? "ended" : null,
        turnRunning: (turnId) => this.#turn.turnStartedAt(turnId) !== null,
        staleTurnSettlement: (agentId, threadId, turnId, channelLaneId) =>
          this.#turnRunsNowhere(agentId, turnId, channelLaneId)
            ? this.#settleStaleTurn(agentId, threadId, turnId, channelLaneId)
            : null,
        orphanedDeliveryRecovery: (agentId, laneId) => {
          if (this.#mayRecoverOrphanedDeliveries({ agentId, laneId }))
            return this.#recoverOrphanedDeliveries({ agentId, laneId });
          return laneId === null ? this.#unsavedTurnEndRecovery(agentId) : null;
        },
        waitsForPersonInTurn: (agentId, turnId) => this.#attention.waitsForPersonInTurn(agentId, turnId),
        routineRunStarts: (agentId, threadId) => {
          this.#attention.closeQuestionsOfEarlierRuns(agentId, threadId);
          this.#attention.closeTakeoversOfEarlierRuns(agentId, threadId);
        },
        forgetRequeuedProviderExit: (deliveryId) => this.#boot.forgetRequeuedProviderExit(deliveryId),
        startEnded: (agentId, deliveryIds) => {
          if (this.#boot.startEnded(deliveryIds, (turnId) => this.#turn.turnStartedAt(turnId) !== null))
            Effect.runFork(
              this.#settleLostDeliveries(agentId).pipe(
                Effect.ensuring(Effect.sync(() => this.#drain.scheduleDrain(agentId))),
                Effect.forkIn(this.#scope),
              ),
            );
        },
        relayHeldAnswers: (deliveryId, note) => this.#relayHeldAnswers(deliveryId, note),
        continuationsSettled: (agentId, deliveryIds) =>
          Effect.forEach(
            deliveryIds,
            (deliveryId) =>
              this.#turn
                .relayUncontinuedAcknowledgement(agentId, deliveryId)
                .pipe(
                  Effect.catch((failure) =>
                    Effect.sync(() => this.#emitError("failed_request_answer_failed", failure, agentId)),
                  ),
                ),
            { discard: true },
          ),
        routineRunOpen: (deliveryId) => {
          const run = this.#routines.runForDelivery(deliveryId);
          return run !== null && run.status !== "cancelled";
        },
        turnRestarting: (turnId) => this.#turn.forgetEnded(turnId),
        stopNote: (threadId) => this.#turn.stopNote(threadId),
        runsAgainAfterEmptyAnswer: (deliveryId) => this.#turn.runsAgainAfterEmptyAnswer(deliveryId),
        clearStopNote: (threadId, sent, turnId) => this.#turn.clearStopNote(threadId, sent, turnId),
        stoppedProgramsNote: (agentId) => this.#turn.stoppedPrograms.note(agentId),
        stoppedProgramsTold: (agentId, note) => this.#turn.stoppedPrograms.told(agentId, note),
        deliveriesStarting: (deliveryIds, start) => this.#turn.deliveriesStarting(deliveryIds, start),
        startRequestedNewChat: (agentId, queuedRuns) =>
          this.#startRequestedNewChat(agentId, queuedRuns).pipe(Effect.asVoid),
        startRequestedChannelContext: (agentId, channelId) => this.#startRequestedChannelContext(agentId, channelId),
        dropRequestedNewChat: (agentId) => {
          if (this.#requestedNewChats.delete(agentId))
            logger.info(`Agent ${agentId} dropped its new chat request: a turn in its chat started first.`);
        },
        newChatBeforeQueued: (agentId, deliveryIds) =>
          deliveryIds.every((id) => this.#waitsForTeammateNewChat(agentId, id)),
        pendingRuntimeWaits: (agentId) =>
          Boolean(this.#store.get(agentId)?.pendingRuntime) &&
          !this.#queuedLimitLeaveEnded(agentId) &&
          (this.#runtimeHandoverBusy(agentId) || this.#queuedModelWaits(agentId)),
        settleStaleTaskTurns: (agentId) => this.#settleStaleTaskTurnsOnce(agentId),
        signInWait: (agentId, provider) => this.signInWaits.note(agentId, provider),
        stoppedTurnBlocks: (agentId) => this.#stoppedTurnBlocks(agentId),
        waitsForStoppedTurn: (agentId) => this.#waitsForStoppedTurn(agentId),
        waitsForConnection: (agent) => this.#waitsForConnection(agentModelChoice(agent), agent.id),
        offlineBackupReady: (agentId) => this.#offlineBackupReady(agentId),
        offlineWait: (agentId, deliveryIds, provider, model) =>
          this.#turn.offlineWait(agentId, deliveryIds, provider, model),
        followPendingRuntime: (agentId) => this.#startPendingRuntime(agentId),
        followUsageLimit: (agentId, returnOnly = false) => {
          if (this.#startPendingRuntime(agentId)) return true;
          if (!this.#usageLimitMove(agentId, returnOnly)) {
            if (!returnOnly) this.#startPausedBackupsForNewWork(agentId, this.#mailbox.queuedDeliveryIds(agentId));
            return false;
          }
          Effect.runFork(
            this.#followUsageLimit(agentId, returnOnly).pipe(
              Effect.tap((moved) =>
                moved || this.#usageLimits.mayDrain(agentId)
                  ? Effect.void
                  : this.#settleHeldQueues([agentId]).pipe(
                      Effect.catch((failure) =>
                        Effect.sync(() => this.#emitError("usage_limit_hold_failed", failure.cause, agentId)),
                      ),
                    ),
              ),
              Effect.tap((moved) =>
                moved
                  ? this.channels
                      .wake()
                      .pipe(
                        Effect.catch((failure) =>
                          Effect.sync(() => this.#emitError("channel_coordination_failed", failure.cause, agentId)),
                        ),
                      )
                  : Effect.void,
              ),
              Effect.andThen((moved) => Effect.sync(() => this.#drain.scheduleDrain(agentId, moved))),
              Effect.forkIn(this.#scope, { startImmediately: true }),
            ),
          );
          return true;
        },
      },
    });
    this.#sessionSettings = new SessionSettings({
      store,
      providers: this.#providers,
      threads: this.#threads,
      drain: this.#drain,
      busy: (agentId) => this.#runsTurn(agentId),
      exclusive: (run) => this.#endpoints.runExclusive(run),
      changed: (agentId) => this.#emit({ type: "agent-session-settings-changed", agentId }),
    });
    this.#liveVoice = new LiveVoice({
      agent: (agentId) => {
        const agent = this.#store.get(agentId);
        if (!agent) throw new Error(sourceText("error.agent.selectedGone"));
        return agent;
      },
      requireThread: (agentId, taskId) => void this.#tasks.requireOpen(agentId, taskId),
      relay: (agent) => this.#liveVoiceRelay(agent),
      prepare: (agentId) => this.prepareVoiceAgent(agentId),
      send: (agentId, relayed, sender, privileged, taskId) =>
        this.#sendLiveVoiceRequest(agentId, relayed, sender, privileged, taskId),
      reply: (agentId, deliveryId) => this.#liveVoiceReply(agentId, deliveryId),
      turn: (deliveryId) => this.#mailbox.getDelivery(deliveryId)?.delivery.turnId ?? null,
      questions: (agentId, turnId, requestId) => this.#attention.speakableQuestions(agentId, turnId, requestId),
      queued: (deliveryId) => this.#mailbox.getDelivery(deliveryId)?.delivery.status === "queued",
      queueNoticeDelay: Effect.sleep(2_000),
      busy: (agentId, taskId) => this.#drain.busyWithOtherWork(agentId, taskId),
      answer: (agentId, threadId, turnId, taskId) => {
        const calledThreadId = taskId === null ? this.#store.get(agentId)?.threadId : this.#tasks.threadId(taskId);
        if (calledThreadId !== threadId) return null;
        return this.#turnAnswer(agentId, turnId, taskId === null ? undefined : threadId);
      },
      summarize: (agentId, prompt) => this.#liveVoiceSummary(agentId, prompt),
      emit: (event, memberId) => this.emit("liveVoice", event, memberId),
      redact: (text) => this.#mcp.redact(text),
      redactForAgent: (text) => this.#mcp.redactForAgent(text),
      otherAccounts: (agentId) =>
        this.#providers.otherCodexAccounts(
          this.#liveVoiceAccountId(this.#store.get(agentId)) ?? DEFAULT_PROVIDER_ACCOUNT_ID,
        ),
      signInRequired: () => this.#providers.signInRequired("codex"),
    });
    this.#geminiLive = new GeminiLiveVoice({
      agent: (agentId) => {
        const agent = this.#store.get(agentId);
        if (!agent) throw new Error(sourceText("error.agent.selectedGone"));
        return agent;
      },
      requireThread: (agentId, taskId) => void this.#tasks.requireOpen(agentId, taskId),
      apiKey: () => options.geminiLiveKey?.() ?? null,
      send: (agentId, relayed, sender, privileged, taskId) =>
        this.#sendLiveVoiceRequest(agentId, relayed, sender, privileged, taskId),
      reply: (agentId, deliveryId) => this.#liveVoiceReply(agentId, deliveryId),
      inFinishCheck: (deliveryId) => this.#mailbox.deliveryInFinishCheck(deliveryId),
      earlierTurns: (deliveryId) => this.#mailbox.earlierTurnIds(deliveryId),
      answer: (agentId, turnId) => this.#turnAnswer(agentId, turnId),
      turn: (deliveryId) => this.#mailbox.getDelivery(deliveryId)?.delivery.turnId ?? null,
      emit: (event, memberId) => this.emit("geminiLive", event, memberId),
      redact: (text) => this.#mcp.redact(text),
      ...(options.geminiLiveFetch ? { fetch: options.geminiLiveFetch } : {}),
    });
    this.#browser.onControlChanged((state) => {
      this.#emit({ type: "browser-control-changed", state });
    });
    this.#queue = new QueueControls({
      store,
      mailbox,
      mailboxSync: this.#mailboxSync,
      conversation: this.#conversation,
      providers: this.#providers,
      endpoints: this.#endpoints,
      drain: this.#drain,
      routines: this.#routines,
      hooks: {
        channelAssignment: (deliveryId) => this.channels.store.assignmentForDelivery(deliveryId),
        taskThreadId: (deliveryId) => {
          if (this.#tasks.deliveryTaskGone(deliveryId)) throw new Error(sourceText("error.backend.threadNotFound"));
          return this.#tasks.threadForDelivery(deliveryId);
        },
        threadAgent: (agent, threadId) => this.#threadAgent(agent, threadId),
        ...turnInputHooks,
        externalChat: (deliveryId) => this.messaging?.chatReader(deliveryId) ?? null,
        sessionHasSmallPaymentPolicy: (externalThreadId) =>
          this.#threads.sessionHasSmallPaymentPolicy(externalThreadId),
        sessionSmallPaymentFingerprint: (externalThreadId) =>
          this.#threads.sessionSmallPaymentFingerprint(externalThreadId),
        ...(options.smallPaymentPolicy ? { smallPaymentPolicy: options.smallPaymentPolicy } : {}),
        routineRunsTurn: (agent, threadId, turnId) => this.#routineRunsTurn(agent, threadId, turnId),
        runningSession: (agent, threadId, turnId) => this.#runningSession(agent, threadId, turnId),
        asksUserInTurn: (agentId, threadId, turnId, messageId) =>
          this.#attention.asksUserInTurn(
            agentId,
            threadId,
            turnId,
            this.#sentByOwner(this.#mailbox.senderMember(messageId)?.id),
          ),
      },
    });
    this.#turn = new TurnLifecycle({
      restartStops: this.#restartStops,
      store,
      mailbox,
      mailboxSync: this.#mailboxSync,
      conversation: this.#conversation,
      providers: this.#providers,
      memories: this.#memories,
      instructions: this.#instructionChanges,
      attention: this.#attention,
      browser,
      compaction: this.#compaction,
      images: this.#images,
      deltas: this.#deltas,
      usageLimits: this.#usageLimits,
      planContinuation: this.#planContinuation,
      hooks: {
        emitFailure: (failure) => this.emit("failure", failure),
        reportProviderFailure: (agentId, failure) =>
          this.#reportFailure("agent_error", failure.message, agentId, failure.context),
        emit: (event) => this.#emit(event),
        emitError: (code, error, agentId, context, link) =>
          this.#emitError(code, error, agentId, context, link, this.#retryOffer(agentId, context?.turnId)),
        emitRuntimeSnapshot: () => this.#emitRuntimeSnapshot(),
        scheduleDrain: (agentId) => this.#drain.scheduleDrain(agentId),
        releaseTaskQueue: (agentId, taskId, turnDeliveryIds) =>
          this.#drain.releaseTaskQueue(agentId, taskId, turnDeliveryIds),
        steerAgentMessage: (recipientAgentId, deliveryId) =>
          this.#steerAgentMessage(recipientAgentId, deliveryId, false).pipe(Effect.asVoid),
        dropRefusedSession: (agentId, externalThreadId, failedTurnImages, refusedFiles) =>
          this.#threads.dropRefusedProviderSession(agentId, externalThreadId, failedTurnImages, refusedFiles),
        forgetKeptToolPromises: (agentId, externalThreadId) => {
          Effect.runFork(
            this.#threads
              .forgetKeptToolPromises(agentId, externalThreadId)
              .pipe(Effect.forkIn(this.#scope, { startImmediately: true })),
          );
        },
        keepRefusedSound: (agentId, externalThreadId) => this.#threads.keepRefusedSound(agentId, externalThreadId),
        forgetRefusedInput: (agentId, externalThreadId) => this.#threads.forgetRefusedInput(agentId, externalThreadId),
        listAgents: () => this.listAgents(),
        approvalsReviewer: (client) => this.#threads.approvalsReviewer(client),
        finishGame: (agent, messageId) => this.#finishGame(agent, messageId),
        redactMcp: (text) => this.#mcp.redact(text),
        redactMcpKeepingUnscanned: (text) => this.#mcp.redactKeepingUnscanned(text),
        modelTextMask: () => this.#mcp.modelTextMask(),
        ...(options.finishCheck === true
          ? {
              checkFinish: (agentId: string, input: FinishCheckInput) => this.#checkFinish(agentId, input),
              checkRoutineReport: (agentId: string, input: RoutineReportCheckInput) =>
                this.#checkRoutineReport(agentId, input),
              skipsFinishCheck: (agentId: string) => this.#sideRequestsShareEndpointCache(agentId),
              requestTimezone: (deliveryId: string) => this.#routines.deliveryTimezone(deliveryId),
              activeRoutines: (agentId: string) => this.#routines.workingRoutines(agentId),
              checkRoutineRest: (agentId: string, input: RoutineRestCheckInput) =>
                this.#checkRoutineRest(agentId, input),
              checkUnclearMessage: (agentId: string, input: UnclearMessageCheckInput) =>
                this.#checkUnclearMessage(agentId, input),
            }
          : {}),
        awaitsChannelResult: (agentId, taskId, turnIds) =>
          this.#channelRequestReturns.awaitsResult(agentId, taskId, turnIds),
        briefedTaskWorks: (agentId, taskId, turnIds) => this.#tasks.briefedTaskWorks(agentId, taskId, turnIds),
        workflowRunWorks: (agentId, taskId, turnIds) =>
          this.#workflowTools?.().agentRunWorks(agentId, taskId, turnIds) === true,
        openWaitsInChat: (agentId, taskId) =>
          this.#waits.openInChat(
            agentId,
            (chat) =>
              chat === taskId ||
              (chat !== null &&
                (taskId === null
                  ? this.#tasks.reportsToMainChat(agentId, chat) || this.#tasks.isRoutineThread(chat)
                  : this.#tasks.reportsToThread(agentId, chat, taskId))),
          ),
        waitServesRequests: (agentId, deliveryIds) => this.#waits.servesDeliveries(agentId, deliveryIds),
        emitToolUsage: (usage) => this.emit("toolUsage", usage),
        noteMcpCall: (externalThreadId, server, failed) => this.#threads.noteMcpCall(externalThreadId, server, failed),
        forgetMcpCalls: (externalThreadId) => this.#threads.forgetMcpCalls(externalThreadId),
        turnModel: (agentId, turnId) => this.#drain.modelForTurn(agentId, turnId),
        followProviderModel: (agentId, from, to) => {
          Effect.runFork(
            this.#followProviderModel(agentId, from, to).pipe(Effect.forkIn(this.#scope, { startImmediately: true })),
          );
        },
        turnAccount: (agentId, turnId) => this.#drain.accountForTurn(agentId, turnId),
        signInMissing: (agentId) => {
          const agent = this.#store.get(agentId);
          return (
            agent !== undefined &&
            (this.#providers.signInRequired(agent.provider) || this.#drain.ownSignInRefused(agent))
          );
        },
        holdForSignIn: (agentId, provider, deliveryIds) => this.#drain.holdForSignIn(agentId, provider, deliveryIds),
        threadAgent: (agent, threadId) => this.#threadAgent(agent, threadId),
        mayFailOver: (agentId, turnId) => this.#turnFailsOver(agentId, turnId) ?? this.#mayFailOver(agentId),
        runsOnBackup: (agentId, model) => this.#runsOnBackup(agentId, model),
        automaticBackupReady: (agentId) => this.#automaticBackupReady(agentId),
        computerOffline: (provider) => this.#computerOffline(provider),
        offlineBackupReady: (agentId) => this.#offlineBackupReady(agentId),
        waitForConnection: () => this.#connection.waitUntilOnline(),
        wakeChannels: () =>
          this.channels
            .wake()
            .pipe(
              Effect.catch((failure) =>
                Effect.sync(() => this.#emitError("offline_wait_release_failed", failure.cause)),
              ),
            ),
        backupReadyAt: (agentId) => this.#backupReadyAt(agentId),
        blockedBackups: (agentId, turnId) => this.#retryBlockedBackups(agentId, turnId),
        poolHasOtherAccount: (agentId) => this.#poolHasOtherAccount(agentId),
        poolMovesOffAccount: (agentId) => this.#poolMovesOffAccount(agentId),
        mayContinueOnBackup: (agentId, turnId) =>
          this.#turnFailsOver(agentId, turnId) ?? this.#mayContinueStoppedWork(agentId),
        requeueChannelDelivery: (deliveryId, continueWork, backupWait) =>
          this.channels.requeueForLimit(deliveryId, continueWork, backupWait),
        keepChannelDelivery: (deliveryId, costUsd) => this.channels.keepForRetry(deliveryId, costUsd),
        channelAnswerMissing: (deliveryId) => this.channels.answerMissing(deliveryId),
        channelMessagesUnread: (agentId, threadId, turnId, messageIds) =>
          this.channels
            .messagesUnread(agentId, threadId, turnId, messageIds)
            .pipe(
              Effect.catch((failure) =>
                Effect.sync(() => this.#emitError("delivery_turn_association_failed", failure.cause, agentId)),
              ),
            ),
        channelFollowUpStopped: (turnId, messageIds) => this.channels.followUpStopped(turnId, messageIds),
        channelWaitsForMember: (deliveryId) => this.channels.waitsForMember(deliveryId),
        channelResultPosted: (deliveryId) => {
          const assignment = this.channels.store.assignmentForDelivery(deliveryId);
          return (
            !!assignment && this.channels.store.message(assignment.channelId, channelResultId(assignment)) !== null
          );
        },
        quietRoutineDelivery: (deliveryId) => this.#routines.quietRunForDelivery(deliveryId),
        noUpdateCallTextEndsRun: (deliveryId) => this.#routines.noUpdateCallTextEndsRun(deliveryId),
        routineRunCancelled: (deliveryId) => this.#routines.runForDelivery(deliveryId)?.status === "cancelled",
        routineRunEndedQuiet: (agentId, turnId, nothingNew) => {
          this.#tools.endQuietRoutineRun(turnId);
          if (nothingNew) this.#routines.rememberQuietRuns(agentId, turnId);
        },
        routineRunFailed: (turnId) => this.#tools.endFailedRoutineRun(turnId),
        startedRoutineRun: (deliveryId) => this.#routines.runForDelivery(deliveryId) !== null,
        routineRunFailureCause: (deliveryId, cause) => this.#routines.noteFailureCause(deliveryId, cause),
        closeRoutineSession: (externalThreadId, archive) => this.#threads.closeRoutineThread(externalThreadId, archive),
        followUpMessages: (agentId, messages) => this.followUps.completed(agentId, messages),
        followUpResults: (agentId, messages) => this.followUps.delivered(agentId, messages),
        reminderFailed: (ref) => this.followUps.reminderFailed(ref),
        forgetRoutineSource: (sessionId) => this.#threads.forgetRoutineSource(sessionId),
        stopDelegatedSubagents: (turnId) => this.#delegatedSubagents.stopTurn(turnId),
        conversationTurnEnded: (agentId, sideThreadId, counts, memoryCommitted) =>
          this.#memoryReview.turnEnded(agentId, sideThreadId, counts, memoryCommitted),
        turnStopped: (agentId, taskId, turnId) =>
          this.#stoppedTurn(agentId, taskId) === turnId ||
          (taskId === null && this.#requestedNewChats.get(agentId)?.by === "self"),
        turnInterrupted: (agentId, taskId, turnId) => this.#stoppedTurn(agentId, taskId) === turnId,
        endedByPerson: (agentId, taskId, turnId) =>
          (taskId === null ? this.#stoppedTurns.get(agentId) : this.#tasks.personEndedTurn(taskId)) === turnId,
        modelAnswered: (agentId, threadId, turnId) => this.#resumeRoutinesAfterFirstAnswer(agentId, threadId, turnId),
        stoppedMedia: (threadId, turnId) => this.#creditMediaTools.showStop(threadId, turnId),
        userStoppedTask: (taskId, turnId) => this.#tasks.userStoppedTurn(taskId) === turnId,
        isStopping: () => this.#stopping,
        newChatRequested: (agentId) => this.#requestedNewChats.has(agentId),
        nextTurnWaits: (client, externalThreadId, turnId) => this.#nextTurnWaits(client, externalThreadId, turnId),
        hasOpenWait: (agentId, deliveryIds) =>
          this.#waits
            .list(agentId)
            .waits.some(
              (wait) =>
                deliveryIds.includes(wait.requestMessageId) ||
                (wait.wakeDeliveryId !== null && deliveryIds.includes(wait.wakeDeliveryId)),
            ),
        continuesWait: (deliveryId) => this.#routines.continuesWait(deliveryId),
        runsInWaitThread: (deliveryId) => this.#routines.runsInWaitThread(deliveryId),
        continuesClosedWait: (deliveryId) =>
          this.#routines.continuesWait(deliveryId) && this.#routines.wokenWaits(deliveryId).length === 0,
        routineReportDue: (report) => this.#expectRoutineReport(report),
        answerStays: (turnId) => this.#geminiLive.keepAnswerOf(turnId),
        routineAnswered: (agentId, deliveryId, answer, worker) =>
          this.#routineAnswered(agentId, deliveryId, answer, worker),
        attachAnswerFiles: (agentId, snapshot, answer, paths) =>
          this.#attachments
            .attachAnswerFiles(agentId, snapshot, answer, paths)
            .pipe(
              Effect.catch((failure) =>
                Effect.sync(() => this.#emitError("answer_attachments_failed", failure.cause, agentId)),
              ),
            ),
        taskForThread: (threadId) => this.#tasks.taskForThread(threadId),
        inMessagingLane: (agentId, threadId) => this.messaging.inMessagingLane(agentId, threadId),
        sendChatAppHistoryAgain: (threadId) => this.messaging.sendHistoryAgain(threadId),
        promptSuggestions: () => options.promptSuggestions?.() ?? false,
        isRoutineThread: (threadId) => this.#tasks.isRoutineThreadId(threadId),
        startedThread: (agentId, taskId) => this.#tasks.startedThread(agentId, taskId),
        taskOpen: (taskId) => this.#tasks.threadId(taskId) !== null,
        deliveryThreadId: (deliveryId) => this.#deliveryThreadId(deliveryId),
        dropClosedTeammateQuestion: (deliveryId) => this.#teammateQuestions.dropIfClosed(deliveryId),
        taskBackgroundLost: (taskId) =>
          Effect.runFork(
            this.#tasks.releaseAfterLostWork(taskId).pipe(Effect.forkIn(this.#scope, { startImmediately: true })),
          ),
        taskReportsLostWork: (taskId) => this.#tasks.reportsLostWork(taskId),
        taskReporting: (taskId) => this.#tasks.reporting(taskId),
        followUpsFailed: (taskId, deliveries, reason) =>
          this.#tasks.followUpsFailed(taskId, deliveries, reason, (text) => this.#mcp.redact(text)),
        reportBriefs: (agentId) => this.#tasks.reportBriefs(agentId),
        keepTurnsRead: (agentId, turnIds, waitingSince) => this.#reader.keepTurnsRead(agentId, turnIds, waitingSince),
        keepThreadTurnsRead: (agentId, threadId, turnIds, waitingSince) =>
          this.#reader.keepThreadTurnsRead(agentId, threadId, turnIds, waitingSince),
        taskFailed: (taskId, message, link) => this.#tasks.failed(taskId, this.#mcp.redact(message), link),
      },
    });
    this.#removal = new AgentRemoval({
      store,
      mailbox,
      conversation: this.#conversation,
      browser,
      channels: this.channels,
      messaging: this.messaging,
      routines: this.#routines,
      duplication: this.#duplication,
      drain: this.#drain,
      threads: this.#threads,
      turn: this.#turn,
      hostedSites: this.#hostedSites,
      compaction: this.#compaction,
      apiKeys: options.agentApiKeys ?? null,
      deleteWithRevokedApproval: options.deleteWithRevokedApproval ?? ((_agentId, remove) => remove()),
      logger: createOpenBotLogger("agent-removal"),
      hooks: {
        emit: (event) => this.#emit(event),
        emitQueue: (agentId) => this.#mailboxSync.emitQueue(agentId),
        taskAnswerLost: (agentId, taskId) => {
          if (this.#mailbox.taskStillWorks(agentId, taskId)) return;
          Effect.runFork(
            this.#tasks.releaseAfterLostWork(taskId).pipe(Effect.forkIn(this.#scope, { startImmediately: true })),
          );
        },
        listAgents: () => this.listAgents(),
        cancelPlan: (agentId) => this.#planContinuation.cancel(agentId),
        deleteTasks: (agentId) =>
          Effect.gen({ self: this }, function* () {
            this.#attention.expireDetached(agentId, null);
            const threadIds = yield* lifecycleStep("list agent tasks", () => this.#tasks.threadIdsForAgent(agentId));
            for (const threadId of threadIds) yield* this.#forgetExecutionThread(threadId);
            yield* lifecycleStep("delete agent tasks", () => this.#tasks.deleteForAgent(agentId));
          }).pipe(Effect.mapError((failure) => new AgentRemovalFailed({ cause: failure.cause }))),
        clearChannelContexts: (agentId) =>
          Effect.gen({ self: this }, function* () {
            const threadIds = yield* lifecycleStep("list agent channel contexts", () =>
              this.channels.store.contextThreadsForAgent(agentId),
            );
            for (const threadId of threadIds) yield* this.#forgetExecutionThread(threadId);
            yield* lifecycleStep("clear agent channel contexts", () => this.channels.store.clearAgentContexts(agentId));
          }).pipe(Effect.mapError((failure) => new AgentRemovalFailed({ cause: failure.cause }))),
        cancelMemoryReview: (agentId) => this.#memoryReview.cancel(agentId),
        stopAgentProcess: (agentId) =>
          Effect.gen({ self: this }, function* () {
            this.#delegatedSubagents.stopAgent(agentId);
            yield* this.#providers
              .stopAgentProcess(agentId)
              .pipe(Effect.mapError((failure) => new AgentRemovalFailed({ cause: failure.cause })));
            if (process.platform !== "win32") return false;
            const providers = yield* Effect.try({
              try: () => this.#sharedProcessesToRelease(agentId),
              catch: (cause) => new AgentRemovalFailed({ cause }),
            });
            return providers.includes("opencode") ? yield* this.#providers.releaseSharedProcess("opencode") : false;
          }),
        releaseFolderHolders: (agentId) =>
          Effect.gen({ self: this }, function* () {
            if (process.platform !== "win32") return false;
            const providers = yield* Effect.try({
              try: () => this.#sharedProcessesToRelease(agentId),
              catch: (cause) => new AgentRemovalFailed({ cause }),
            });
            return yield* this.#releaseFolderHolders(
              providers.filter((provider) => provider !== "opencode"),
              this.#store.get(agentId)?.workspacePath ?? null,
            );
          }),
        folderProviders: (agentId) => this.#folderProviders(agentId),
        currentClient: (provider) => this.#providers.currentClient(provider),
        chatClient: (agentId, provider) => {
          const agent = this.#store.get(agentId);
          return agent?.provider === provider
            ? this.#providers.clientForAgent(agent)
            : this.#providers.currentClient(provider);
        },
        sessionHistoryEnvironments: (provider) => this.#providers.sessionHistoryEnvironments(provider),
        sessionHistoryClient: (provider) =>
          this.#providers.ensureProvider(provider).pipe(
            Effect.map(() => this.#providers.currentClient(provider)),
            Effect.catch(() => Effect.succeed(null)),
          ),
        usageLimitHolds: (agentId) => !this.#usageLimits.mayDrain(agentId),
        settleModelMoves: () => this.#endpoints.runExclusive(() => Effect.void),
      },
    });
    this.#delegatedSubagents = new DelegatedSubagentRunner({
      listModels: () => this.listModels(),
      agentModels: (choice) => this.agentModels(choice),
      hiddenModels: (provider) => this.#hiddenModels?.(provider),
      providerStatuses: () => this.getStatus().providers ?? [],
      customEndpoints: () =>
        credentials.customProviders().map((endpoint) => {
          const provider = endpoint.harness ?? DEFAULT_CUSTOM_PROVIDER_HARNESS;
          const waitFor = this.getStatus().providers?.find((row) => row.id === provider)?.endpointsWaitFor;
          return {
            id: endpoint.id,
            name: endpoint.name,
            provider,
            loading: this.#endpoints.waits(provider, endpoint.id),
            modelIds: endpoint.models.map((model) => savedCustomModelId(endpoint.id, provider, model.id)),
            ...(waitFor ? { waitsForAgents: waitFor.flatMap((agentId) => this.#store.get(agentId)?.name ?? []) } : {}),
          };
        }),
      recheckMissingProviders: (providers) => this.#providers.recheckMissingForAgent(providers),
      ensureProvider: (provider) => this.#providers.prepareBackgroundProfile(provider),
      createSubagentClient: (provider, accountId, tools, confinement) =>
        this.#providers.createSubagentClient(provider, accountId, tools, confinement),
      sharedRoot: () => this.#store.sharedRoot,
      writeAreas: () => agentWriteAreas(this.#store.list(), this.#store.sharedRoot),
      autoApproves: (agentId) => (approvalAutomation ?? NO_APPROVAL_AUTOMATION).autoApproves(agentId),
      upsertSubagent: (agentId, threadId, turnId, row) =>
        this.#turn.upsertDelegatedSubagent(agentId, threadId, turnId, row),
      redact: (text) => this.#mcp.redactForAgent(text),
      scope: () => this.#scope,
    });
    this.#teammateQuestions = new TeammateQuestionRelay({
      attention: this.#attention,
      mailbox,
      mailboxSync: this.#mailboxSync,
      conversation: this.#conversation,
      hooks: {
        taskForThread: (threadId) => this.#tasks.taskForThread(threadId),
        taskOpen: (taskId) => this.#tasks.threadId(taskId) !== null,
        steerAgentMessage: (recipientAgentId, deliveryId) =>
          this.#steerAgentMessage(recipientAgentId, deliveryId, false).pipe(Effect.asVoid),
        scheduleDrain: (agentId) => this.#drain.scheduleDrain(agentId),
        agentName: (agentId) => store.get(agentId)?.name,
        redact: (text) => this.#mcp.redact(redactText(text)),
      },
    });
    this.#tools = new OpenBotToolRouter({
      capturedSteps: (session) => this.#threads.capturedWorkSteps(session).pipe(toToolOperationFailed),
      store,
      mailbox,
      mailboxSync: this.#mailboxSync,
      conversation: this.#conversation,
      attention: this.#attention,
      browser,
      browserUploads: this.#browserUploads,
      attachments: this.#attachments,
      channels: this.channels,
      messaging: this.messaging,
      hostedSites: this.#hostedSites,
      soundFiles: this.#turn.soundFiles,
      routines: this.#routines,
      memories: this.#memories,
      waits: this.#waits,
      tasks: this.#tasks,
      teammateQuestions: this.#teammateQuestions,
      messagePins: this.#messagePins,
      drain: this.#drain,
      tables: this.#tables,
      sidebarLayout: this.#sidebarLayout,
      sidebarUnpin: this.#sidebarUnpin,
      libraryFolders: this.#libraryFolders,
      dashboard: this.#dashboard,
      dashboardPages: this.#dashboardPages,
      customWidgets: this.#customWidgets,
      proactivity: () => this.followUps,
      localSkillTools: this.#localSkillTools,
      routineFlowTools: this.#routineFlowTools,
      workflowTools: this.#workflowTools,
      chosenTimezone: options.chosenTimezone,
      approvalAutomation,
      visualPreview: options.visualPreview,
      gamePlaytests: new GamePlaytests({
        play: options.gamePlaytest,
        build: options.gameBuild,
        scope: () => this.#scope,
      }),
      studioShare,
      remoteChatContent: options.remoteChatContent,
      setCommitCoAuthor: options.setCommitCoAuthor,
      screenCapture: options.screenCapture,
      videoReader: options.videoReader,
      avatarDecoder: options.avatarDecoder,
      fitImage: options.fitImage,
      creditMediaTools: this.#creditMediaTools,
      mcpServers: mcpServersFromGateway(
        this.#mcp,
        options.prepareMcpTest,
        (agentId) => {
          const agent = this.#store.get(agentId) ?? { access: "workspace" };
          const saved = new Set(this.#mcp.list().map((config) => config.id));
          return agentFallbackMcpServers(this.enabledMcpServers(agentId), saved, agent);
        },
        (mcpServerId, agentId) => this.#mcpAgentAccess?.(mcpServerId, agentId) ?? true,
        {
          pendingSince: (agentId, threadId) => this.#threads.runtimeRefreshPendingSince(agentId, threadId),
          waitsForBackground: (agentId, threadId) => this.#threads.runtimeRefreshWaitsForBackground(agentId, threadId),
          missingChatTools: (agentId, threadId, config, tested) =>
            this.#threads.missingChatTools(agentId, threadId, config, tested),
          callsFailUntilReload: (agentId, threadId, config) =>
            this.#threads.mcpCallsFailUntilRefresh(agentId, threadId, config),
        },
        () => options.mcpAgentAccessReadable?.() ?? true,
      ),
      gmailAccounts: (agentId) =>
        this.#mcp.accountTokens(GMAIL_MCP_URL, (id) => this.#mcpAgentAccess?.(id, agentId) ?? true),
      outlookAccounts: (agentId) =>
        this.#mcp.accountTokens(OUTLOOK_MAIL_MCP_URL, (id) => this.#mcpAgentAccess?.(id, agentId) ?? true),
      marketplaceAppServer: options.marketplaceAppServer,
      listedMarketplaceApps: options.listedMarketplaceApps,
      loadMarketplaceApps: options.loadMarketplaceApps,
      marketplaceAppNeedsMac: options.marketplaceAppNeedsMac,
      githubConnected: () => Boolean(githubConnector?.mcpServer()),
      threadMissesGitHub: (threadId) => this.#threadMissesGitHub(threadId),
      withholdsGitHub: (agentId) => this.#withholdsGitHub(agentId),
      passwordManagerConnected: options.passwordManagerConnected,
      feedbackFacts: options.feedbackFacts ?? null,
      feedback: options.feedback ?? null,
      feedbackWithdrawal: this.#feedbackWithdrawal,
      serverClaims: options.serverClaims ?? null,
      browserProfiles: options.browserProfiles,
      agentFolders: options.agentFolders,
      clientBrowser: options.clientBrowser,
      clientComputer: options.clientComputer,
      fromChrome: (deliveryId) => this.#fromChrome.has(deliveryId),
      sentHere: (deliveryId) => this.#sentHere.has(deliveryId),
      channelPeople: (deliveryId) => this.#channelPeople.get(deliveryId),
      crm: options.crm,
      email: options.email,
      appLinks: options.appLinks,
      crmAgentVisibleToMembers: options.crmAgentVisibleToMembers,
      personCanAdminister: options.personCanAdminister,
      mcpServerOwners: options.mcpServerOwners,
      apiKeys: options.agentApiKeys ?? null,
      vaultItems: options.vaultItems ?? null,
      codexSubagentParent: (...args) => this.#turn.codexSubagentParent(...args),
      hooks: {
        listAgents: () => this.listAgents(),
        listModels: () => this.listModels(),
        hiddenModels: (provider) => this.#hiddenModels?.(provider),
        agentModels: (choice) => this.agentModels(choice),
        namedAccountModels: (provider, accountId) => this.#namedAccountModels(provider, accountId),
        poolModel: (provider, model) => this.poolModel(provider, model),
        poolsAccount: (provider, accountId) => this.#providers.poolsAccount(provider, accountId),
        providerAccounts: (provider) => this.getStatus().providers?.find((row) => row.id === provider)?.accounts,
        providerStatuses: () => this.getStatus().providers ?? [],
        recheckMissingProviders: (providers) => this.#providers.recheckMissingForAgent(providers),
        accountUsage: () =>
          this.getUsage().pipe(
            Effect.map((usage) => ({ usage, statuses: this.getStatus().providers ?? [] })),
            toToolOperationFailed,
          ),
        customEndpoints: () =>
          credentials.customProviders().map((endpoint) => {
            const provider = endpoint.harness ?? DEFAULT_CUSTOM_PROVIDER_HARNESS;
            const waitFor = this.getStatus().providers?.find((row) => row.id === provider)?.endpointsWaitFor;
            return {
              id: endpoint.id,
              name: endpoint.name,
              provider,
              loading: this.#endpoints.waits(provider, endpoint.id),
              modelIds: endpoint.models.map((model) => savedCustomModelId(endpoint.id, provider, model.id)),
              ...(waitFor
                ? { waitsForAgents: waitFor.flatMap((agentId) => this.#store.get(agentId)?.name ?? []) }
                : {}),
            };
          }),
        preferredProvider: () => this.preferredProvider(),
        delegateTask: (context, input) => {
          const publicThreadId = this.#conversation.publicThreadId(context.agent.id, context.threadId);
          const scopedAgent = this.#threads.withThreadFolders(
            this.#threadAgent(context.agent, context.threadId),
            publicThreadId,
          );
          return this.#delegatedSubagents.run({ ...context, agent: scopedAgent }, input);
        },
        createAgent: (input, configure, request) =>
          this.createAgent(
            input,
            configure ? (agent) => configure(agent).pipe(toLifecycleFailed("configure tool agent")) : undefined,
            undefined,
            undefined,
            false,
            true,
            request,
          ).pipe(toToolOperationFailed),
        updateAgent: (input, initiatingAgentId) =>
          this.updateAgent(input, initiatingAgentId).pipe(toToolOperationFailed),
        setAvatar: (agentId, image) => this.setAvatar(agentId, image).pipe(toToolOperationFailed),
        ensureAgentDeletable: (agentId) => this.ensureAgentDeletable(agentId).pipe(toToolOperationFailed),
        deleteAgent: (agentId) => this.#deleteAgentAndPlaces(agentId).pipe(toToolOperationFailed),
        agentFolderLeft: (agentId) => this.#store.leftFolders.has(agentId),
        enabledMcpServers: (agentId) => this.enabledMcpServers(agentId),
        computerUseMissingPermissions: () => options.computerUseMissingPermissions?.() ?? [],
        computerUseProblem: () => options.computerUseProblem?.() ?? null,
        computerUseArrival: (agentId, threadId, externalThreadId) =>
          this.#threads.computerUseAwaitsRefresh(agentId, threadId, externalThreadId)
            ? this.#threads
                .runtimeRefreshWaitsForBackground(agentId, threadId)
                .pipe(Effect.map((waits) => (waits ? "after-background-work" : "next-turn")))
            : Effect.succeed(null),
        emitError: (code, error, agentId) => this.#emitError(code, error, agentId),
        redactMcp: (text) => this.#mcp.redact(text),
        redactMcpForAgent: (text) => this.#mcp.redactForAgent(text),
        redactModelText: (text) => this.#mcp.redactModelText(text),
        workingAgentIds: () => this.#workingAgentIds(),
        isDeleting: (agentId) => this.isDeletingAgent(agentId),
        interrupt: (agentId, turnId, mayStop, stop) => {
          this.#turn.markAgentStop(turnId, stop);
          return this.#interruptTurn(agentId, turnId, undefined, mayStop, true, true).pipe(
            Effect.tap((stopped) => (stopped ? Effect.void : Effect.sync(() => this.#turn.forgetOpenBotStop(turnId)))),
            Effect.tapError(() => Effect.sync(() => this.#turn.forgetOpenBotStop(turnId))),
            toToolOperationFailed,
          );
        },
        turnActivity: (agentId, turnId) => ({
          startedAt: turnId ? this.#turn.turnStartedAt(turnId) : null,
          lastEventAt: this.#turn.lastEventAt(agentId),
        }),
        storedActivity: () => this.#store.database.readLatestMessageTimes(new Date().toISOString()),
        turnStoppedByAgent: (turnId) => this.#turn.isStoppedByAgent(turnId),
        turnUnfinished: (turnId) => this.#turn.turnStartedAt(turnId) !== null || this.#turn.isCompleting(turnId),
        requestsBehindSelfStartedTurn: (agentId, turnId) => this.#turn.requestsBehindSelfStartedTurn(agentId, turnId),
        startedTask: (turnId) => this.#turn.startedTask(turnId),
        channelResultMustWait: (turnId) => this.#turn.channelResultMustWait(turnId),
        showWaitLine: (agentId, threadId, turnId, callId, text) =>
          this.#turn.showWaitLine(agentId, threadId, turnId, callId, text),
        endWaitLine: (turnId, callId) => this.#turn.endWaitLine(turnId, callId),
        toolSucceeded: (turnId, tool, args) => this.#turn.toolSucceeded(turnId, tool, args),
        routineDeliveryBehindTurn: (agentId, turnId) => this.#turn.routineDeliveryBehindTurn(agentId, turnId),
        requestNoUpdate: (agentId, threadId, turnId, channelRun) =>
          this.#turn.requestNoUpdate(agentId, threadId, turnId, channelRun),
        reportRoutineFailure: (agentId, turnId, reason, channelRun, alreadyAsked) =>
          this.#turn.reportRoutineFailure(agentId, turnId, reason, channelRun, alreadyAsked),
        withdrawRoutineFailure: (agentId, turnId, channelRun) =>
          this.#turn.withdrawRoutineFailure(agentId, turnId, channelRun),
        requestNewChat: (agentId, routineDeliveryId) => {
          if (routineDeliveryId === null) this.#requestedNewChats.set(agentId, { by: "self" });
          else if (this.#noNewChatRequestOutsideRoutines(agentId))
            this.#requestedNewChats.set(agentId, { by: "routine", deliveryId: routineDeliveryId });
        },
        requestChannelContext: (agentId, channelId, taskId) => {
          const requests = this.#requestedChannelContexts.get(agentId) ?? new Map<string, string>();
          requests.set(channelId, taskId);
          this.#requestedChannelContexts.set(agentId, requests);
        },
        startNewChatFor: (agentId, requesterId) => {
          if (this.#noNewChatRequestOutsideRoutines(agentId))
            this.#requestedNewChats.set(agentId, { by: "teammate", requesterId });
          const target = this.#store.get(agentId);
          if (target && this.#mainChatBusy(target)) return Effect.succeed("waiting");
          return this.#startRequestedNewChat(agentId);
        },
        steerAgentMessage: (recipientAgentId, deliveryId) =>
          this.#steerAgentMessage(recipientAgentId, deliveryId, true),
        providerWait: (agentId, deliveryId) => this.#providerWait(agentId, deliveryId),
        threadQueue: (agentId) => this.#threadQueue(agentId),
        personWaits: (agentId, deliveryId) => this.#personWaits(agentId, deliveryId),
        searchWeb: (agentId, query) =>
          this.#searchWeb(agentId, query).pipe(Effect.mapError(({ cause }) => new ToolOperationFailed({ cause }))),
        providerVersion: (provider) => this.getStatus().providers?.find((row) => row.id === provider)?.version ?? null,
        mcpSignInRequested: (agentId, threadId, server) => this.signInWaits.noteMcp({ agentId, threadId, server }),
        feedbackSent: (agentId, threadId, issue) => this.#checkSentFeedback(agentId, threadId, issue),
      },
    });
  }

  takeUnheardChannelStops(): readonly ChannelWorkFailure[] {
    const stops = this.#unheardChannelStops;
    this.#unheardChannelStops = [];
    return stops;
  }

  getStatus(): AgentStatus {
    return this.#providers.status();
  }

  getProviderAccountKind(provider: AgentProvider): { type: string; planType: string | null } | null {
    return this.#providers.accountKind(provider);
  }

  getAnalytics(input: AgentAnalyticsInput) {
    if (!this.listAgents().some((agent) => agent.id === input.agentId))
      throw new Error(sourceText("error.team.agentNotFound"));
    return this.#store.database.usage.read(input);
  }

  readonly getHostAnalytics = Effect.fn("AgentService.getHostAnalytics")(function* (
    this: AgentService,
    input: HostAnalyticsInput,
  ) {
    yield* lifecycleStep("find usage report agent", () => {
      if (
        input.agentId &&
        input.agentId !== WORKFLOWS_USAGE_ID &&
        !this.listAgents().some((agent) => agent.id === input.agentId)
      )
        throw new Error(sourceText("error.team.agentNotFound"));
    });
    const version = yield* lifecycleStep("read usage change version", () => this.#store.database.usage.changeVersion());
    const key =
      version === null
        ? null
        : JSON.stringify([version, input.startDate, input.endDate, input.timeZone, input.agentId ?? null]);
    const kept = key === null ? undefined : this.#usageReports.get(key);
    if (kept) return kept;
    const readOnMain = lifecycleStep("read usage report", () => this.#store.database.usage.readHost(input));
    const workerPath = this.#usageReportWorkerPath;
    const report = workerPath
      ? yield* readUsageReportInWorker({ databasePath: this.#store.database.path, workerPath }, input).pipe(
          Effect.catch((failure) =>
            Effect.sync(() =>
              logger.warn(
                "The usage report worker failed. The report runs on the main thread.",
                toLogValue(failure.cause),
              ),
            ).pipe(Effect.andThen(readOnMain)),
          ),
        )
      : yield* readOnMain;
    if (key !== null) this.#keepUsageReport(key, report);
    return report;
  }).bind(this);

  #keepUsageReport(key: string, report: HostAnalytics): void {
    this.#usageReports.delete(key);
    this.#usageReports.set(key, report);
    for (const oldest of this.#usageReports.keys()) {
      if (this.#usageReports.size <= KEPT_USAGE_REPORTS) break;
      this.#usageReports.delete(oldest);
    }
  }

  readonly getMemberMessageStats = Effect.fn("AgentService.getMemberMessageStats")(function* (
    this: AgentService,
    senderIds: readonly string[],
  ): Effect.fn.Return<SentMessageStats, AgentLifecycleFailed | UsageReportWorkerFailed> {
    const service = this;
    return yield* this.#messageReads.withPermits(1)(
      Effect.gen(function* () {
        const cached = service.#messageTotals;
        if (cached && Date.now() - cached.readAt < 30_000) return memberMessageStats(cached.totals, senderIds);
        const workerPath = service.#usageReportWorkerPath;
        const totals = yield* workerPath
          ? readMemberMessageStatsInWorker({ databasePath: service.#store.database.path, workerPath })
          : lifecycleStep("read member message stats", () => service.#store.database.usage.readMemberMessageStats());
        service.#messageTotals = { readAt: Date.now(), totals };
        return memberMessageStats(totals, senderIds);
      }),
    );
  }).bind(this);

  readonly getServerRecap = Effect.fn("AgentService.getServerRecap")(function* (
    this: AgentService,
    timeZone: string,
    person: ServerRecapPerson,
    hiddenAgentIds: readonly string[] = [],
    people: readonly ServerRecapPerson[] = [],
  ): Effect.fn.Return<ServerRecap, AgentLifecycleFailed | UsageReportWorkerFailed> {
    const service = this;
    return yield* this.#serverRecapReads.withPermits(1)(
      Effect.gen(function* () {
        const key = JSON.stringify([timeZone, hiddenAgentIds]);
        const personKey = serverRecapPersonKey(person);
        const cached = service.#serverRecaps.get(key);
        const known =
          cached && Date.now() - cached.readAt < SERVER_RECAP_CACHE_MS ? cached.recaps.get(personKey) : undefined;
        if (known) return known;
        const batch = new Map<string, ServerRecapPerson>();
        for (const value of [...(people.length > 0 ? people : (cached?.people ?? [])), person])
          batch.set(serverRecapPersonKey(value), value);
        const query = {
          timeZone,
          people: [...batch.values()],
          hiddenAgentIds,
          now: new Date().toISOString(),
          agents: service.listAgents().map((agent) => ({ id: agent.id, name: agent.name })),
        };
        const workerPath = service.#usageReportWorkerPath;
        const read = yield* workerPath
          ? readServerRecapInWorker({ databasePath: service.#store.database.path, workerPath }, query)
          : lifecycleStep("read server recap", () => service.#store.database.usage.readRecaps(query));
        const recaps = new Map<string, ServerRecap>();
        query.people.forEach((value, index) => {
          const recap = read[index];
          if (recap) recaps.set(serverRecapPersonKey(value), recap);
        });
        if (service.#serverRecaps.size >= SERVER_RECAP_CACHE_SIZE) service.#serverRecaps.clear();
        service.#serverRecaps.set(key, { readAt: Date.now(), people: query.people, recaps });
        const recap = recaps.get(personKey);
        if (!recap) return yield* Effect.die(new Error("The server recap batch has no recap for the person."));
        return recap;
      }),
    );
  }).bind(this);

  getTurnUsage(agentId: string, turnId: string, since: string) {
    return this.#store.database.usage.readTurn(agentId, turnId, since);
  }

  routineRunFailure(runId: string) {
    return this.#routines.runFailure(runId);
  }

  isGreetingTurn(turnId: string) {
    return this.#turn.isGreetingTurn(turnId);
  }

  takeTurnTiming(turnId: string) {
    return this.#turn.takeTurnTiming(turnId);
  }

  readonly getUsage = Effect.fn("AgentService.getUsage")(function* (this: AgentService, agentId?: string) {
    const agent = yield* lifecycleStep("find usage agent", () => {
      if (!agentId) return null;
      const found = this.listAgents().find((candidate) => candidate.id === agentId);
      if (!found) throw new Error(sourceText("error.team.agentNotFound"));
      return found;
    });
    const usage = yield* this.#providers
      .usage(
        agent
          ? {
              provider: agent.provider,
              model: agent.model,
              ...(agent.providerAccountId ? { accountId: agent.providerAccountId } : {}),
            }
          : undefined,
      )
      .pipe(toLifecycleFailed("get usage"));
    return { limits: usage.limits };
  }).bind(this);

  refreshUsage(provider: AgentProvider) {
    return this.#providers.readUsageNow(provider).pipe(toLifecycleFailed("refresh usage"));
  }

  getProviderAccountUsage() {
    return this.#providers.accountUsage();
  }

  listAgents(): AgentSummary[] {
    return this.#duplication.visibleAgents(this.#store.list());
  }

  get sharedRoot(): string {
    return this.#store.sharedRoot;
  }

  agentDefaultsChanged(previous: AgentDefaults): void {
    const defaults = this.#store.agentDefaults();
    for (const agent of this.#store.list()) {
      if (standingProfileChanged(agent, agent, defaults, previous)) this.#conversation.unloadAgentThreads(agent.id);
    }
    this.#emit({ type: "agents-changed", agents: this.listAgents() });
  }

  smallPaymentPolicyChanged(): void {
    this.agentPromptChanged();
  }

  agentPromptChanged(): void {
    for (const agent of this.#store.list()) this.#conversation.unloadAgentThreads(agent.id);
  }

  sectionTeammates(agentId: string): SectionTeammates | null {
    const layout = this.#sidebarLayout?.getSnapshot();
    const section = layout?.sections.find((entry) => entry.id === layout.agentAssignments[agentId]);
    if (!layout || !section || section.name === sourceText("status.messaging.integrationsSection")) return null;
    const rank = (id: string) => {
      const index = layout.agentOrder.indexOf(id);
      return index === -1 ? Number.MAX_SAFE_INTEGER : index;
    };
    const members = this.listAgents()
      .filter((agent) => agent.id !== agentId && layout.agentAssignments[agent.id] === section.id)
      .sort((a, b) => rank(a.id) - rank(b.id))
      .slice(0, MAX_SECTION_TEAMMATES)
      .map((agent) => ({ id: agent.id, name: agent.name, title: agent.title }));
    return members.length > 0 ? { name: section.name, members } : null;
  }

  sidebarChatIds(): Set<string> {
    const ids = new Set(this.channels.store.listedIds());
    for (const agent of withoutWorkflowBuilder(this.listAgents())) ids.add(agent.id);
    return ids;
  }

  runningTurnSteps(): RunningTurnStepsEvent[] {
    return this.#turn
      .runningTurnSteps()
      .filter(
        ({ agentId, threadId }) =>
          this.#store.get(agentId)?.threadId === threadId || this.#tasks.taskForThread(threadId) !== null,
      );
  }

  getRuntimeSnapshot(): AgentRuntimeSnapshot {
    const snapshot = buildRuntimeSnapshot({
      contextStates: this.#compaction.snapshot(),
      threadContextStates: this.#compaction.threadSnapshot([
        ...this.#tasks.openExecutionThreads(),
        ...this.#compactingChatThreads(),
      ]),
      agents: this.listAgents(),
      conversation: this.#conversation,
      database: this.#store.database,
      mailbox: this.#mailbox,
      turn: this.#turn,
      attention: this.#attention,
      usageLimits: this.#usageLimits,
      waitsForLimit: (agentId) => this.#waitsForLimit(agentId),
      waitsForHeldBackup: (agentId) => this.#waitsForHeldBackup(agentId),
      agentsWithPoolRoom: this.#agentsWithPoolRoom(),
      workingAgentIds: this.#workingAgentIds(),
      silentTurns: this.#silentTurns.read(),
    });
    for (const { agentId } of snapshot.workingAgents ?? []) this.#readWorkingAgentIds.add(agentId);
    return snapshot;
  }

  agentIdForRequest(requestId: string | number): string | undefined {
    return this.#attention.agentIdForRequest(requestId);
  }

  pendingApproval(requestId: string | number): AgentApproval | undefined {
    return this.#attention.pendingApproval(requestId);
  }

  pendingMediaApproval(agentId: string, requestId: string | number): MediaApprovalOffer | undefined {
    return this.#attention.pendingMediaApproval(agentId, requestId);
  }

  pendingCreditsHold(
    agentId: string,
    requestId: string | number,
    canEnable: boolean,
    owner: boolean,
  ): CreditsHold | undefined {
    return this.#attention.pendingCreditsHold(agentId, requestId, canEnable, owner);
  }

  recheckCreditsHolds(): void {
    this.#attention.recheckCreditsHolds();
  }

  approvalExecutionThreadId(requestId: string | number): string | undefined {
    return this.#attention.approvalExecutionThreadId(requestId);
  }

  #relayTeammateQuestion(event: AgentEvent): void {
    if (event.type === "agent-input-resolved" && event.kind === "prompt")
      this.#teammateQuestions.closed(event.requestId);
    if (event.type !== "prompt") return;
    const { requestId, agentId } = event;
    Effect.runFork(
      this.#teammateQuestions.opened(requestId).pipe(
        Effect.catchCause((cause) =>
          Effect.sync(() =>
            logger.warn("A teammate question did not reach the requester.", { agentId, error: toLogValue(cause) }),
          ),
        ),
        Effect.forkIn(this.#scope),
      ),
    );
  }

  #retrySlotWaitersSoon(): void {
    if (this.#slotRetryQueued) return;
    this.#slotRetryQueued = true;
    queueMicrotask(() => {
      this.#slotRetryQueued = false;
      this.#drain.retrySlotWaiters();
    });
  }

  pendingPrompts(): AgentRuntimePrompt[] {
    return this.#attention.pendingPrompts();
  }

  attentionQueue(
    agentIds: ReadonlySet<string>,
    memberId: string,
    options?: ConversationMarkerExclusions,
  ): AttentionQueueItem[] {
    const database = this.#store.database;
    return buildAttentionQueue({
      agents: this.listAgents().filter((agent) => agentIds.has(agent.id)),
      tasks: (agentId) => this.#tasks.snapshot(agentId).tasks,
      pending: this.#attention.pendingAttention(),
      askedAt: (requestId) => this.#attention.requestAskedAt(requestId),
      needsChat: (requestId) => this.#attention.requestNeedsChat(requestId),
      unread: (task) => this.#reader.readThread(memberId, task.threadId, options).unreadCount > 0,
      latestReply: (agentId, threadId) => database.readConversationRuntime(agentId, threadId).latestMessage,
      turnAttachments: (agentId, threadId, turnId, limit) =>
        database.readTurnMessagesOfItemType(agentId, threadId, turnId, AGENT_ATTACHMENT_ITEM_TYPE, limit),
    });
  }

  openRequestTimes(): OpenRequestTime[] {
    return this.#attention.openRequestTimes();
  }

  getLocalAttention(agentId: string) {
    return this.#attention.localAttention(agentId);
  }

  taskWaitsForPerson(agentId: string, taskId: string, turnId?: string): boolean {
    const task = this.#tasks.require(agentId, taskId);
    const active = turnId ?? this.#conversation.loadedExecutionSnapshot(task.threadId)?.activeTurnId;
    return Boolean(active && this.#attention.hasAttentionForTurn(task.threadId, active));
  }

  respondToLocalAttention(agentId: string, input: LocalAttentionResponse): Effect.Effect<void, AgentLifecycleFailed> {
    return this.#attention.respondToLocalAttention(agentId, input).pipe(toLifecycleFailed("respondToLocalAttention"));
  }

  nextRoutineDueAt(): string | null {
    return this.#routineTimer.nextDueAt();
  }

  agentActivity(): Map<string, AgentActivity> {
    const working = this.#workingAgentIds();
    const turnStarts = this.#turn.runningTurnStarts();
    const queues = this.#mailbox.listActiveQueues(
      this.listAgents().map((agent) => agent.id),
      new Map(),
    );
    return new Map(
      queues.map(({ agentId, deliveries }) => {
        const works = working.has(agentId) || this.#mailbox.hasStartedDelivery(agentId);
        const waiting = deliveries.filter(
          ({ id, status }) =>
            status === "queued" ||
            (status === "running" && this.#mailbox.getDelivery(id)?.planContinuation?.queued === true),
        );
        return [
          agentId,
          {
            working: works,
            turnStartedAt: works ? (turnStarts.get(agentId) ?? null) : null,
            queuedMessages: waiting.length,
          },
        ];
      }),
    );
  }

  workingAgents(): AgentSummary[] {
    const working = new Set<string>();
    for (const [agentId, snapshot] of this.#conversation.activeSnapshots()) {
      if (snapshot.activeTurnId) working.add(agentId);
    }
    return this.listAgents().filter((agent) => working.has(agent.id) || this.#mailbox.hasUnfinishedDelivery(agent.id));
  }

  hasActiveWork(): string[] {
    return this.#activeWork(() => false);
  }

  workBeforeRestart(): string[] {
    const work = this.#activeWork((agentId) => this.#queueWaits(agentId));
    if (this.#turn.holdsRestartForBackgroundWork(Date.now())) work.push("background-work");
    return this.#attention.hasDetachedQuestionHoldingRestart() ? [...work, "open-question"] : work;
  }

  #agentWithThreadFolders(agentId: string, threadId: string | null) {
    const saved = this.#store.get(agentId);
    return saved && threadId
      ? this.#threads.withThreadFolders(saved, this.#conversation.publicThreadId(agentId, threadId))
      : saved;
  }

  #queueWaits(agentId: string): boolean {
    const agentWaits = this.#queueWaitsForLimitReset(agentId) || this.#queueWaitsForSignIn(agentId);
    const ownLanes = this.#mailbox.queuedTaskIds(agentId).filter((taskId) => this.#drain.runsOwnModel(agentId, taskId));
    if (ownLanes.length === 0) return agentWaits;
    const otherWork = [null, ...this.#mailbox.queuedTaskIds(agentId), ...this.#mailbox.sideLanes(agentId, true)].some(
      (taskId) => (taskId === null || !ownLanes.includes(taskId)) && this.#mailbox.nextQueued(agentId, taskId) !== null,
    );
    return (
      (agentWaits || !otherWork) &&
      ownLanes.every((taskId) => {
        const hold = this.#drain.laneHold(agentId, taskId);
        return hold === "usage-limit" || hold === "sign-in";
      })
    );
  }

  #queueWaitsForLimitReset(agentId: string): boolean {
    return !this.#usageLimits.mayDrain(agentId) && !this.#usageLimits.mayTry(agentId) && this.#waitsForLimit(agentId);
  }

  #queueWaitsForSignIn(agentId: string): boolean {
    const agent = this.#store.get(agentId);
    if (!agent) return false;
    return this.#providers.signInRequired(agent.provider) || this.#drain.ownChatHold(agentId) === "sign-in";
  }

  #activeWork(queuedWorkWaits: (agentId: string) => boolean): string[] {
    const reasons: string[] = [];
    const unfinishedDelivery = (agentId: string) =>
      queuedWorkWaits(agentId)
        ? this.#mailbox.hasStartedDelivery(agentId)
        : this.#mailbox.hasUnfinishedDelivery(agentId);
    for (const [, snapshot] of this.#conversation.activeSnapshots()) {
      if (snapshot.activeTurnId && !this.#conversation.isExecutionThread(snapshot.threadId)) {
        reasons.push("agent-turn");
        break;
      }
    }
    const agents = this.listAgents();
    if (!reasons.includes("agent-turn") && agents.some((agent) => this.#mailbox.hasStartedDelivery(agent.id))) {
      reasons.push("agent-turn");
    }
    if (agents.some((agent) => !queuedWorkWaits(agent.id) && this.#mailbox.hasQueuedDelivery(agent.id))) {
      reasons.push("queued-delivery");
    }
    for (const agent of agents) {
      if (
        this.#drain.taskFor(agent.id) &&
        (unfinishedDelivery(agent.id) || this.#conversation.anyWorkingSnapshot(agent.id)?.activeTurnId)
      ) {
        reasons.push("drain-task");
        break;
      }
    }
    if (this.#routines.hasActiveRuns(queuedWorkWaits) || this.#channelRoutines.hasActiveRuns())
      reasons.push("routine-run");
    if (this.channels.hasActiveWork(queuedWorkWaits)) reasons.push("channel-work");
    if (this.#providers.activeProcessCount() > 0) reasons.push("provider-process");
    return reasons;
  }

  hasRunningTurn(): boolean {
    for (const [, snapshot] of this.#conversation.activeSnapshots()) {
      if (snapshot.activeTurnId && !this.#conversation.isExecutionThread(snapshot.threadId)) return true;
    }
    return this.#mailbox.unresolvedDeliveries().some(({ delivery }) => !this.#boot.isOrphanedDelivery(delivery.id));
  }

  hasProviderOperation(): boolean {
    return this.#providers.hasPendingOperation();
  }

  instructionsSaving(agentId: string, text: string): (written: boolean) => void {
    return this.#instructionChanges.saving(agentId, text);
  }

  listMemories(agentId: string): AgentMemory[] {
    return this.#memories.list(agentId);
  }

  getMemorySelection(agentId: string): AgentMemorySelectionState {
    return this.#memories.selectionState(agentId);
  }

  setMemoryInclusion(input: SetAgentMemoryInclusionInput): AgentMemorySelectionState {
    return this.#memories.setInclusions(input);
  }

  initializeMemorySelection(agentId: string): void {
    this.#memories.initializeSelection(agentId);
  }

  restoreMemorySelection(agentId: string, selections: readonly Omit<AgentMemorySelection, "revision">[]): void {
    this.#memories.restoreSelection(agentId, selections);
  }

  memoryLimit(): number {
    return this.#memories.limit();
  }

  agentLimit(): number {
    return this.#store.agentLimit();
  }

  backgroundCompactionChanged(enabled: boolean): void {
    this.#compaction.backgroundCompactionChanged(enabled);
  }

  turnLimitsChanged(): void {
    const agentIds = this.#store.list().map((agent) => agent.id);
    for (const agentId of agentIds) this.#tasks.changed(agentId);
    this.#drain.scheduleDrains(agentIds);
    this.#drain.retrySlotWaiters();
    this.#emit({ type: "host-turn-limits-changed" });
  }

  providerAccountsChanged(parts: readonly ProviderAccountsPart[]): void {
    this.#emit({ type: "provider-accounts-changed", parts });
  }

  retentionChanged(): void {
    Effect.runFork(this.runRetention().pipe(Effect.forkIn(this.#scope)));
  }

  runRetention(): Effect.Effect<void> {
    return this.#retention.run();
  }

  previewRetention(policy: RetentionPolicy): Effect.Effect<RetentionPreview, RetentionFailed> {
    return this.#retention.preview(policy);
  }

  #retentionPolicy(): RetentionPolicy {
    return this.#retentionOptions?.policy() ?? DEFAULT_RETENTION_POLICY;
  }

  #archiveIdleThreads(): void {
    const policy = this.#retentionPolicy();
    this.#tasks.archiveIdleThreads(
      this.#store.list().map((agent) => agent.id),
      Date.now(),
      policy.enabled && policy.kinds.includes("threads") ? policy.archiveDays * 24 * 60 * 60_000 : undefined,
    );
  }

  #createRetention(): RetentionSweep {
    const agentIds = () => this.#store.list().map((agent) => agent.id);
    return new RetentionSweep({
      database: this.#store.database,
      mailbox: this.#mailbox,
      policy: () => this.#retentionPolicy(),
      ports: {
        agents: () => this.#store.list(),
        waitsForUser: (agentId, threadId) => this.#attention.waitsForUser(agentId, threadId),
        idleThreadsBefore: (before) => this.#tasks.countIdleThreads(agentIds(), before),
        archiveIdleThreads: () => this.#archiveIdleThreads(),
        threadInUse: ({ agentId, threadId, taskId }) =>
          this.#attention.waitsForUser(agentId, threadId) ||
          this.#mailbox.taskBusy(agentId, taskId) ||
          this.#mailbox.queuedTaskMessages(agentId, taskId).length > 0,
        deleteThread: ({ agentId, taskId }, expired) =>
          this.deleteTask({ agentId, taskId }, { keepFiles: true, onlyWhile: expired }),
        archiveMemory: (agentId, memoryId) => this.#memories.archive({ agentId, memoryId }),
        deleteMemory: (agentId, memoryId) => this.#memories.delete({ agentId, memoryId }),
        expireMessages: (input) => this.#messageDeletion.expire(input),
        messagesExpired: (agentId, threadId) => {
          this.#messageDeletion.publishExpired(agentId, threadId);
          this.#messagePins.messagesDeleted(agentId);
          this.followUps.reconcile();
        },
        channelIds: () => this.channels.store.ids(),
        countChannelMessages: (channelId, before, after) => {
          const { ids, next } = this.channels.expiredMessages(channelId, before, after);
          return { count: ids.length, next };
        },
        expireChannelMessages: (channelId, before, after, allowed) =>
          this.channels.expireMessages(channelId, before, after, allowed),
        runsExpired: () => {
          for (const agentId of agentIds()) this.#emit({ type: "routines-changed", agentId });
          for (const id of this.channels.store.listedIds())
            this.#emit({ type: "channel-routines-changed", channelId: id });
        },
        savedFiles: () => this.#retentionOptions?.savedFiles() ?? new Set(),
        filesDeleted: () => this.#retentionOptions?.filesDeleted(),
      },
    });
  }

  memoryLimitChanged(): void {
    for (const agent of this.listAgents()) this.#conversation.unloadAgentThreads(agent.id);
  }

  createMemory(input: CreateAgentMemoryInput): AgentMemory {
    return this.#memories.create(input);
  }

  updateMemory(input: UpdateAgentMemoryInput): AgentMemory {
    return this.#memories.update(input);
  }

  deleteMemory(input: DeleteAgentMemoryInput): void {
    this.#memories.delete(input);
  }

  clearMemories(agentId: string): void {
    this.#memories.clear(agentId);
  }

  listArchivedMemories(agentId: string): ArchivedAgentMemory[] {
    return this.#memories.listArchived(agentId);
  }

  importArchivedMemories(agentId: string, texts: readonly string[]): void {
    this.#memories.importArchived(agentId, texts);
  }

  archiveMemory(input: AgentMemoryArchiveInput): void {
    this.#memories.archive(input);
  }

  restoreMemory(input: AgentMemoryArchiveInput): void {
    this.#memories.restore(input);
  }

  listTables(): Effect.Effect<SharedTable[], AgentLifecycleFailed> {
    return (
      this.#tables
        ?.listShared()
        .pipe(Effect.mapError((cause) => new AgentLifecycleFailed({ operation: "list tables", cause }))) ??
      Effect.succeed([])
    );
  }

  readonly readTable = Effect.fn("AgentService.readTable")(function* (this: AgentService, input: ReadSharedTableInput) {
    if (!this.#tables)
      return yield* new AgentLifecycleFailed({
        operation: "read table",
        cause: new Error(sourceText("error.backend.sharedDataUnavailable")),
      });
    return yield* this.#tables
      .readPage(input)
      .pipe(Effect.mapError((cause) => new AgentLifecycleFailed({ operation: "read table", cause })));
  }).bind(this);

  readonly deleteTable = Effect.fn("AgentService.deleteTable")(function* (
    this: AgentService,
    input: DeleteSharedTableInput,
  ) {
    if (!this.#tables)
      return yield* new AgentLifecycleFailed({
        operation: "delete table",
        cause: new Error(sourceText("error.backend.sharedDataUnavailable")),
      });
    yield* this.#tables
      .removeAsUser(input.name)
      .pipe(Effect.mapError((cause) => new AgentLifecycleFailed({ operation: "delete table", cause })));
  }).bind(this);

  readonly #forkRoutineRun = (run: Effect.Effect<void>) => {
    if (this.#scope.state._tag === "Closed") return;
    Effect.runFork(startInOwnTurn(run).pipe(Effect.forkIn(this.#scope, { startImmediately: true })));
  };

  armRoutines(): void {
    this.#routineTimer.arm();
  }

  suspendRoutines(): void {
    this.#routineTimer.suspend();
  }

  resumeRoutines(): void {
    this.#routineTimer.resume();
  }

  recheckProvidersAfterWake(): void {
    this.#providers.recheckAfterWake();
  }

  holdRoutines(): void {
    this.#routineTimer.hold();
  }

  releaseRoutines(): void {
    this.#routineTimer.release();
  }

  routineCalendarRows(owners: RoutineCalendarOwner[], range: { from: Date; to: Date } | null) {
    return readRoutineCalendarRows(this.#store.database, owners, range);
  }

  listRoutines(agentId: string): Routine[] {
    return this.#routines.list(agentId);
  }

  listRoutineModels(input: ListRoutineModelsInput): RoutineModelEntry[] {
    return this.#routineModels.list(input);
  }

  setRoutineModel(input: SetRoutineModelInput): RoutineModelChoice | null {
    if (input.model) this.#routineModels.chosenByPerson(input.routineId);
    const model = this.#routineModels.set(input);
    this.#routines.resumeFixed(input.agentId);
    return model;
  }

  mainChatRoutineIds(agentId: string): ReadonlySet<string> {
    return this.#routines.mainChatRoutineIds(agentId);
  }

  createRoutine(input: CreateRoutineInput, options: RoutineMutationOptions = {}): Routine {
    return this.#routines.create(input, options);
  }

  updateRoutine(input: UpdateRoutineInput & { timezone?: string }, options: RoutineMutationOptions = {}): Routine {
    return this.#routines.update(input, options);
  }

  deleteRoutine(
    input: DeleteRoutineInput,
    options: RoutineMutationOptions = {},
  ): Effect.Effect<void, AgentLifecycleFailed> {
    return this.#routines.delete(input, options).pipe(toLifecycleFailed("deleteRoutine"));
  }

  testRoutine(input: TestRoutineInput): Effect.Effect<RoutineRun, AgentLifecycleFailed> {
    return this.#routines.test(input).pipe(toLifecycleFailed("testRoutine"));
  }

  stopRoutineRun(input: {
    agentId: string;
    routineId: string;
    runId: string;
  }): Effect.Effect<void, AgentLifecycleFailed> {
    return this.#routines.stopRun(input).pipe(toLifecycleFailed("stopRoutineRun"));
  }

  enqueueRoutineHandoff(input: {
    run: Pick<RoutineRun, "id" | "routineId" | "routineName" | "scheduledFor">;
    agentId: string;
    text: string;
    sourcePaths?: readonly string[];
    inThread?: boolean;
    idempotencyKey: string;
  }): Effect.Effect<string, AgentLifecycleFailed> {
    return this.#routines.enqueueHandoff(input).pipe(toLifecycleFailed("enqueueRoutineHandoff"));
  }

  routineLaterTurns(deliveryId: string): { turnIds: string[]; waiting: boolean } | null {
    const found = this.#mailbox.routineRunTurns(deliveryId, (turnIds) => this.#turn.selfStartedAfter(turnIds));
    if (!found) return null;
    const openWork = this.#providers.turnsWithOpenWork();
    const turnIds = new Set([...found.turnIds, ...found.earlierTurnIds, ...found.teammateTurnIds]);
    for (const { turnId } of this.#turn.selfStartedAfter(turnIds)) turnIds.add(turnId);
    return {
      turnIds: found.laterTurnIds.toReversed(),
      waiting:
        found.waiting || [...turnIds].some((turnId) => openWork.has(turnId) || this.#turn.selfStartedTurnOpen(turnId)),
    };
  }

  readonly stopHandoff = Effect.fn("AgentService.stopHandoff")(function* (
    this: AgentService,
    agentId: string,
    deliveryId: string,
  ) {
    for (const id of [deliveryId, ...this.#routines.earlierStepDeliveries(deliveryId)])
      yield* this.#stopDelivery(agentId, id);
  }).bind(this);

  readonly #stopDelivery = Effect.fn("AgentService.stopDelivery")(function* (
    this: AgentService,
    agentId: string,
    deliveryId: string,
  ) {
    const ending = yield* Effect.forkDetach(this.#endHandoff(agentId, deliveryId), { startImmediately: true });
    const ended = yield* Effect.interruptible(Fiber.join(ending)).pipe(
      Effect.timeoutOption(STOPPED_HANDOFF_START_WAIT_MS),
    );
    if (Option.isSome(ended)) return;
    yield* Effect.forkDetach(
      Fiber.join(ending).pipe(
        Effect.catch((failure) =>
          Effect.sync(() => logger.warn("A stopped step did not end after its start.", { deliveryId, cause: failure })),
        ),
      ),
    );
  }).bind(this);

  readonly #endHandoff = Effect.fn("AgentService.endHandoff")(function* (
    this: AgentService,
    agentId: string,
    deliveryId: string,
  ) {
    const read = () => this.#mailbox.getDelivery(deliveryId)?.delivery;
    let current = read();
    while (current?.status === "starting" && !current.turnId) {
      const starts = this.#drain.endStarts([deliveryId]);
      if (!starts) break;
      yield* Effect.ignore(starts);
      current = read();
    }
    if (current?.status === "queued") return yield* this.cancelQueuedMessage(agentId, deliveryId);
    if (current?.status !== "starting" && current?.status !== "running") return;
    if (current.turnId) return yield* this.interruptHandoff(agentId, deliveryId, current.turnId);
    return yield* this.cancelQueuedMessage(agentId, deliveryId);
  });

  interruptHandoff(agentId: string, deliveryId: string, turnId: string): Effect.Effect<void, AgentLifecycleFailed> {
    const taskId = this.#mailbox.taskIdForDelivery(deliveryId);
    const threadId = taskId === null ? null : this.#tasks.threadId(taskId);
    return this.interrupt(agentId, turnId, threadId ?? undefined);
  }

  archiveWorkflowStepThreads(workflowId: string): Effect.Effect<void> {
    return Effect.forEach(this.#store.list(), (agent) => this.#archiveRoutineThread(agent.id, workflowId), {
      discard: true,
    });
  }

  #archiveRoutineThread(agentId: string, routineId: string): Effect.Effect<void> {
    const thread = this.#tasks.threadOfRoutine(agentId, routineId);
    if (thread?.closedAt !== null) return Effect.void;
    return this.closeTask({ agentId, taskId: thread.taskId }).pipe(
      Effect.catch((failure) =>
        Effect.sync(() => this.#emitError("routine_thread_archive_failed", failure.cause, agentId)),
      ),
    );
  }

  readonly runRoutineFromAutomation = Effect.fn("AgentService.runRoutineFromAutomation")(function* (
    this: AgentService,
    input: TestRoutineInput & { payload: string; waitId?: string },
  ) {
    yield* lifecycleStep("validate automation run", () => {
      this.#requireAutomationAllowed(input.agentId);
      if (input.payload.length > INPUT_LIMITS.automationPayload) {
        throw new Error(sourceText("error.agent.automationPayloadTooLong", { limit: INPUT_LIMITS.automationPayload }));
      }
    });
    return yield* this.#routines
      .runWithPayload({ ...input, source: "script" })
      .pipe(toLifecycleFailed("run routine from automation"));
  }).bind(this);

  automationRunCommand(input: TestRoutineInput): string {
    this.#requireAutomationAllowed(input.agentId);
    if (!this.#routines.list(input.agentId).some((routine) => routine.id === input.routineId)) {
      throw new Error(sourceText("error.backend.routineGone"));
    }
    return automationRunCommand({
      root: this.#store.automationRoot,
      agentId: input.agentId,
      routineId: input.routineId,
      payload: "",
      platform: process.platform,
    });
  }

  #requireAutomationAllowed(agentId: string): void {
    const agent = this.listAgents().find((candidate) => candidate.id === agentId);
    if (!agent || !agentAutomationAllowed(agent, this.#store.agentDefaults()))
      throw new Error(sourceText("error.agent.automationOff"));
  }

  importRoutineRuns(agentId: string, routineId: string, runs: readonly ImportedRoutineRun[]): string[] {
    return this.#routines.importRuns(agentId, routineId, runs);
  }

  importChannelRoutineRuns(channelId: string, routineId: string, runs: readonly ImportedRoutineRun[]): string[] {
    return this.#channelRoutines.importRuns(channelId, routineId, runs);
  }

  listRoutineRuns(input: ListRoutineRunsInput, withSkipped = false): RoutineRun[] {
    return this.#routines.listRuns(input, withSkipped);
  }

  listChannelMemories(channelId: string): ChannelMemory[] {
    return this.channels.listMemories(channelId);
  }

  createChannelMemory(input: CreateChannelMemoryInput): ChannelMemory {
    return this.channels.createMemory(input);
  }

  updateChannelMemory(input: UpdateChannelMemoryInput): ChannelMemory {
    return this.channels.updateMemory(input);
  }

  deleteChannelMemory(input: DeleteChannelMemoryInput): void {
    this.channels.deleteMemory(input);
  }

  clearChannelMemories(channelId: string): void {
    this.channels.clearMemories(channelId);
  }

  listChannelRoutines(channelId: string): ChannelRoutine[] {
    return this.#channelRoutines.list(channelId);
  }

  createChannelRoutine(input: CreateChannelRoutineInput): ChannelRoutine {
    return this.#channelRoutines.create(input);
  }

  updateChannelRoutine(input: UpdateChannelRoutineInput & { timezone?: string }): ChannelRoutine {
    return this.#channelRoutines.update(input);
  }

  deleteChannelRoutine(input: DeleteChannelRoutineInput): void {
    this.#channelRoutines.delete(input);
  }

  testChannelRoutine(input: TestChannelRoutineInput): Effect.Effect<ChannelRoutineRun, AgentLifecycleFailed> {
    return this.#channelRoutines.test(input).pipe(toLifecycleFailed("testChannelRoutine"));
  }

  listChannelRoutineRuns(input: ListChannelRoutineRunsInput, withSkipped = false): ChannelRoutineRun[] {
    return this.#channelRoutines.listRuns(input, withSkipped);
  }

  listMcpServers(): McpServerConfig[] {
    return this.#mcp.list();
  }

  saveMcpServer(input: SaveMcpServerInput): Effect.Effect<McpServerConfig[], AgentLifecycleFailed> {
    return this.#mcp.save(input).pipe(toLifecycleFailed("saveMcpServer"));
  }

  removeMcpServer(input: RemoveMcpServerInput): Effect.Effect<McpServerConfig[], AgentLifecycleFailed> {
    return this.#mcp.remove(input).pipe(toLifecycleFailed("removeMcpServer"));
  }

  setMcpServerEnabled(input: SetMcpServerEnabledInput): Effect.Effect<McpServerConfig[], AgentLifecycleFailed> {
    return this.#mcp.setEnabled(input).pipe(toLifecycleFailed("setMcpServerEnabled"));
  }

  refreshAllAgentRuntimes(
    timing: RuntimeRefreshTiming,
    affected?: (agentId: string) => boolean,
  ): Effect.Effect<void, AgentLifecycleFailed> {
    return this.#threads.refreshAllAgentRuntimes(timing, affected).pipe(Effect.ensuring(this.#retireMcpServers()));
  }

  refreshAfterToolRuntimeReady(): Effect.Effect<void, AgentLifecycleFailed> {
    return this.#threads.refreshAfterToolRuntimeReady().pipe(Effect.ensuring(this.#restartForRetiredMcpServers()));
  }

  #retireMcpServers(): Effect.Effect<void> {
    return Effect.suspend(() => {
      this.#codexIdleSessions.hastenRetiredApps();
      return this.#restartForRetiredMcpServers();
    });
  }

  #restartForRetiredMcpServers(): Effect.Effect<void> {
    return this.#providers
      .restartForRetiredMcpServers()
      .pipe(
        Effect.catch((failure) =>
          Effect.sync(() =>
            logger.warn("A provider that keeps removed MCP servers did not restart.", toLogValue(failure.cause)),
          ),
        ),
      );
  }

  testMcpServer(
    input: TestMcpServerInput,
    options: TestMcpServerOptions = {},
  ): Effect.Effect<McpTestResult, AgentLifecycleFailed> {
    return this.#mcp.test(input, options).pipe(toLifecycleFailed("testMcpServer"));
  }

  signInMcpServer(
    input: TestMcpServerInput,
    open?: McpSignInOpener,
    deepLinkRedirectUrl?: string,
  ): Effect.Effect<McpTestResult, AgentLifecycleFailed> {
    return this.#mcp.signIn(input, open, deepLinkRedirectUrl).pipe(toLifecycleFailed("signInMcpServer"));
  }

  cancelMcpSignIn(input: CancelMcpSignInInput): void {
    this.#mcp.cancelSignIn(input.url);
  }

  mcpSignInLink(input: CancelMcpSignInInput): string | null {
    return this.#mcp.signInLink(input.url);
  }

  receiveMcpSignInAddress(input: CompleteMcpSignInRelayInput): McpSignInAddressOutcome {
    return this.#mcp.receiveSignInAddress(input.url, input.address);
  }

  signOutMcpServer(input: SignOutMcpServerInput): Effect.Effect<McpSignInState[], AgentLifecycleFailed> {
    return this.#mcp.signOut(input).pipe(toLifecycleFailed("signOutMcpServer"));
  }

  listMcpSignIns(): McpSignInState[] {
    return this.#mcp.signIns();
  }

  mcpSignInApp(input: McpSignInAppInput): McpSignInAppState {
    return this.#mcp.signInApp(input);
  }

  saveMcpSignInApp(input: SaveMcpSignInAppInput): Effect.Effect<McpSignInAppState, AgentLifecycleFailed> {
    return this.#mcp.saveSignInApp(input).pipe(toLifecycleFailed("saveMcpSignInApp"));
  }

  removeMcpSignInApp(input: McpSignInAppInput): Effect.Effect<McpSignInAppState, AgentLifecycleFailed> {
    return this.#mcp.removeSignInApp(input).pipe(toLifecycleFailed("removeMcpSignInApp"));
  }

  enabledMcpServers(agentId?: string | null): McpServerConfig[] {
    const enabled = this.#mcp.enabled();
    if (agentId === undefined) return enabled;
    return this.#mcpServersFor(enabled, agentId);
  }

  #mcpServersFor(configs: readonly McpServerConfig[], agentId: string | null | undefined): McpServerConfig[] {
    const allows = this.#mcpAgentAccess;
    const own = typeof agentId === "string" ? configs.map((config) => this.#agentOwnConfig(config, agentId)) : configs;
    if (agentId === undefined || !allows) return [...own];
    const saved = new Set([...this.#mcp.list().map((server) => server.id), GITHUB_CONNECTOR_MCP_SERVER_ID]);
    return own.filter((config) => !saved.has(config.id) || allows(config.id, agentId));
  }

  #withholdsGitHub(agentId: string): boolean {
    return (
      Boolean(this.#githubConnector?.mcpServer()) &&
      this.#mcpAgentAccess?.(GITHUB_CONNECTOR_MCP_SERVER_ID, agentId) === false
    );
  }

  #agentOwnConfig(config: McpServerConfig, agentId: string): McpServerConfig {
    if (config.id !== COMPUTER_USE_MCP_SERVER_ID) return config;
    return this.#computerUseMcpServer(agentId) ?? config;
  }

  setComputerUseCapability(state: CapabilityState): void {
    this.#providers.setComputerUseCapability(state);
  }

  notifyComputerUseChanged(timing: RuntimeRefreshTiming): Effect.Effect<void, AgentLifecycleFailed> {
    return this.#mcp
      .changed(timing, [COMPUTER_USE_MCP_SERVER_NAME])
      .pipe(Effect.asVoid, toLifecycleFailed("refresh computer use"));
  }

  earliestRunningTurnStartedAt(): number | null {
    return this.#turn.earliestRunningTurnStartedAt();
  }

  readonly notifyGitHubConnectorChanged = Effect.fn("AgentService.notifyGitHubConnectorChanged")(function* (
    this: AgentService,
  ) {
    const marks = this.#threads.threadRuntimeMarks();
    yield* this.#mcp.changed("now", [GITHUB_CONNECTOR_MCP_SERVER_NAME]).pipe(toLifecycleFailed("refresh GitHub tools"));
    this.#threadsWithoutGitHub.clear();
    this.#markThreadsWithoutGitHub(marks);
    yield* this.#providers.reloadAgentEnvironment();
  }).bind(this);

  readonly refreshAfterGitHubAccessChange = Effect.fn("AgentService.refreshAfterGitHubAccessChange")(function* (
    this: AgentService,
    before: McpServerAccess["agents"],
    timing: RuntimeRefreshTiming,
  ) {
    if (!this.#githubConnector?.mcpServer()) return;
    const marks = this.#threads.threadRuntimeMarks(
      (agentId) => before?.includes(agentId) === false && !this.#withholdsGitHub(agentId),
    );
    yield* this.refreshAllAgentRuntimes(
      timing,
      (agentId) => (before === null || before.includes(agentId)) !== !this.#withholdsGitHub(agentId),
    );
    this.#markThreadsWithoutGitHub(marks);
  }).bind(this);

  #markThreadsWithoutGitHub(marks: ReadonlyMap<string, number>): void {
    for (const [threadId, mark] of marks)
      if (this.#threads.threadRuntimeUnchanged(threadId, mark)) this.#threadsWithoutGitHub.set(threadId, mark);
  }

  #threadMissesGitHub(threadId: string): boolean {
    const mark = this.#threadsWithoutGitHub.get(threadId);
    if (mark === undefined) return false;
    if (this.#threads.threadRuntimeUnchanged(threadId, mark)) return true;
    this.#threadsWithoutGitHub.delete(threadId);
    return false;
  }

  notifyAgentsChanged(): void {
    this.#attention.answerGrantedRequests();
    this.#emit({ type: "agents-changed", agents: this.listAgents() });
  }

  skillsChanged(agentId: string, source: SkillInstallSource): Effect.Effect<void, AgentLifecycleFailed> {
    return this.#threads
      .refreshAgentRuntime(agentId, source)
      .pipe(Effect.ensuring(Effect.sync(() => this.#emit({ type: "skills-changed", agentId }))));
  }

  notifyRoutineResultsChanged(agentId: string): void {
    this.#emit({ type: "routines-changed", agentId });
  }

  notifyRoutineFlowsChanged(agentId: string): void {
    this.#emit({ type: "routine-flows-changed", agentId });
    this.#emit({ type: "routines-changed", agentId });
  }

  closeWorkflowStepQuestions(workflowStepId: string): void {
    this.#attention.expireWorkflowStepQuestions(workflowStepId);
  }

  workflowStepCard(workflowStepId: string): WorkflowStepCard | null {
    return this.#attention.workflowStepCard(workflowStepId);
  }

  turnStoppedByPerson(agentId: string, turnId: string): boolean {
    return this.#tasks.reportBriefs(agentId).stoppedTurns.includes(turnId);
  }

  notifyCrmChanged(customerIds: readonly string[] | null = null): void {
    this.#emit(crmChangedEvent(customerIds));
  }

  notifyEmailChanged(): void {
    this.#emit({ type: "email-changed" });
  }

  notifyEmailTemplatesChanged(): void {
    this.#emit({ type: "email-templates-changed" });
  }

  notifyEmailSyncChanged(accounts: EmailSyncStatus[]): void {
    this.#emit({ type: "email-sync-changed", accounts });
  }

  notifyWorkflowsChanged(workflowId: string, agentId?: string): void {
    this.#emit({ type: "workflows-changed", workflowId, ...(agentId === undefined ? {} : { agentId }) });
  }

  notifyVaultChanged(): void {
    this.#emit({ type: "vault-changed" });
  }

  notifyNearWalletChanged(): void {
    this.#emit({ type: "near-wallet-changed" });
  }

  notifyBrowserProfilesChanged(): void {
    this.#emit({ type: "browser-profiles-changed" });
  }

  notifyLibraryFoldersChanged(): void {
    this.#emit({ type: "library-folders-changed" });
  }

  notifyDashboardChanged(cards: number): void {
    this.#emit({ type: "dashboard-changed", cards });
  }

  notifyDashboardPagesChanged(): void {
    this.#emit({ type: "dashboard-pages-changed" });
  }

  notifyCustomWidgetsChanged(): void {
    this.#emit({ type: "custom-widgets-changed" });
  }

  notifyWorkflowFoldersChanged(): void {
    this.#emit({ type: "workflow-folders-changed" });
  }

  notifyWorkflowRunEnded(end: WorkflowRunEnd): void {
    this.emit("workflowRun", end);
  }

  readonly reportWorkflowRun = Effect.fn("AgentService.reportWorkflowRun")(function* (
    this: AgentService,
    { starter, reportKey, report }: StartedWorkflowRunEnd,
  ): Effect.fn.Return<void> {
    const { agentId, taskId, requesterIds } = starter;
    if (!this.#store.has(agentId) || (taskId !== null && this.#tasks.threadId(taskId) === null)) return;
    const queued = yield* this.#mailbox
      .enqueue({
        sender: { kind: "agent", agentId },
        requesterIds,
        ...(taskId === null ? {} : { taskId }),
        recipientAgentIds: [agentId],
        text: report.title,
        replyToMessageId: null,
        expectsReply: false,
        workflowRunReport: report,
        idempotencyKey: reportKey,
      })
      .pipe(
        Effect.as(true),
        Effect.catch((failure) =>
          Effect.sync(() => {
            logger.warn("Could not queue a workflow run report.", { agentId, error: failure.cause });
            return false;
          }),
        ),
      );
    if (!queued) return;
    this.#mailboxSync.emitQueue(agentId);
    this.#drain.scheduleDrain(agentId);
  }).bind(this);

  modelListPending(provider: AgentProvider): boolean {
    const state = this.#providers.status().providers?.find((row) => row.id === provider)?.state;
    if (state === "checking") return this.#providers.currentClient(provider) === null;
    return state !== "available";
  }

  listModels(): AgentModelOption[] {
    return this.#endpoints.available();
  }

  poolModel(provider: AgentProvider, model: string): AgentModelOption | undefined {
    const accountId = this.#poolAccountForModel(provider, model, undefined);
    return accountId === undefined
      ? undefined
      : this.#providers.accountModels(provider, accountId).find((option) => option.id === model);
  }

  #noteListedAfterStart(client: AgentClient | null): void {
    if (client) this.#listedAfterStart.add(client);
  }

  #listPendingAtStart(provider: AgentProvider): boolean {
    const client = this.#providers.currentClient(provider);
    return (
      client !== null &&
      requireProviderDriver(provider).catalog?.partialListAtStart === true &&
      !this.#listedAfterStart.has(client)
    );
  }

  agentModels(agent: { provider: AgentProvider; providerAccountId?: string | undefined }): AgentModelOption[] {
    const models = this.#endpoints.available();
    const own = this.#providers
      .accountModels(agent.provider, agent.providerAccountId)
      .filter((option) => !models.some((model) => model.provider === option.provider && model.id === option.id));
    return own.length ? [...models, ...own] : models;
  }

  #namedAccountModels(provider: AgentProvider, accountId: string): AgentModelOption[] {
    const own = this.#accountListConfirmed(provider, accountId)
      ? this.#providers.listedAccountModels(provider, accountId)
      : null;
    return own?.length ? own : this.#modelsOnAccount(provider, accountId);
  }

  #modelsOnAccount(provider: AgentProvider, accountId: string): AgentModelOption[] {
    const own = this.#providers.accountModels(provider, accountId);
    const effortsRead = own.filter((model) => !model.reasoningEffortsPending);
    const seen = new Set<string>();
    return [...effortsRead, ...this.#endpoints.available(), ...own].filter((model) => {
      const key = `${model.provider}\u0000${model.id}`;
      return !seen.has(key) && seen.add(key);
    });
  }

  notifyProviderSettingsChanged(): void {
    this.#emit({ type: "status", status: this.getStatus() });
    this.#compaction.compactionSizeChanged();
  }

  #requireGenerationSlot(busyText: string): Effect.Effect<void, ProfileGenerationFailed> {
    return Effect.suspend(() => {
      if (this.#stopping)
        return new ProfileGenerationFailed({ cause: new Error(sourceText("error.backend.shuttingDown")) });
      return this.#profileClients.busy() ? new ProfileGenerationFailed({ cause: new Error(busyText) }) : Effect.void;
    });
  }

  readonly generateProfile = Effect.fn("AgentService.generateProfile")(function* (
    this: AgentService,
    input: GenerateAgentProfileInput,
    sections: SidebarSection[],
  ) {
    const agent = input.agentId ? this.listAgents().find((candidate) => candidate.id === input.agentId) : null;
    if (input.agentId && !agent)
      return yield* new ProfileGenerationFailed({ cause: new Error(sourceText("error.agent.gone")) });
    yield* this.#requireGenerationSlot(sourceText("error.agent.profileGenerationBusy"));
    const provider = agent?.provider ?? this.#startingChoice()?.provider ?? this.#providers.preferredProvider();
    yield* this.#providers.ensureProvider(provider);
    const models = agent ? this.agentModels(agent) : this.#endpoints.available();
    const model = agent
      ? models.find((candidate) => candidate.id === agent.model && candidate.provider === provider)
      : (lightModel(provider, models) ?? this.#offeredStartingModel(provider, models));
    if (!model) return yield* new ProfileGenerationFailed({ cause: new Error(sourceText("error.provider.noModel")) });
    yield* this.#requireGenerationSlot(sourceText("error.agent.profileGenerationBusy"));
    const client = this.#providers.createProfileClient(provider, agent?.providerAccountId);
    return yield* this.#profileClients.run(client, (cancelled) =>
      generateProfile(client, withBackgroundEffort(model), input, sections, cancelled),
    );
  }, toLifecycleFailed("generate profile")).bind(this);

  readonly generateSetupAgents = Effect.fn("AgentService.generateSetupAgents")(function* (
    this: AgentService,
    provider: AgentProvider,
    prompts: readonly string[],
    language: string,
  ) {
    yield* this.#requireGenerationSlot(sourceText("error.agent.profileGenerationBusy"));
    const redact = (text: string) => redactText(this.#mcp.redact(text));
    const history = setupAgentHistory(prompts, redact);
    if (history.length < SETUP_AGENT_MIN_PROMPTS) return null;
    yield* this.#providers.ensureProvider(provider);
    yield* this.#providers.listModelsBeforeFirstRefresh(provider);
    const models = this.#endpoints
      .available()
      .filter((option) => option.provider === provider && !this.#endpoints.isEndpointModel(option.id, provider));
    const model =
      setupAgentModel(provider, models) ?? lightModel(provider, models) ?? this.#offeredStartingModel(provider, models);
    if (!model) return yield* new ProfileGenerationFailed({ cause: new Error(sourceText("error.provider.noModel")) });
    yield* this.#requireGenerationSlot(sourceText("error.agent.profileGenerationBusy"));
    const client = this.#providers.createProfileClient(provider);
    return yield* this.#profileClients.run(client, (cancelled) =>
      generateSetupAgents(client, withBackgroundEffort(model), history, language, redact, cancelled),
    );
  }, toLifecycleFailed("generate setup agents")).bind(this);

  readonly askSideQuestion = Effect.fn("AgentService.askSideQuestion")(function* (
    this: AgentService,
    input: AskSideQuestionInput,
  ) {
    const failed = (message: string) => new ProfileGenerationFailed({ cause: new Error(message) });
    const agent = this.listAgents().find((candidate) => candidate.id === input.agentId);
    if (!agent) return yield* failed(sourceText("error.agent.gone"));
    yield* this.#requireGenerationSlot(sourceText("error.agent.sideQuestionBusy"));
    yield* this.#providers.ensureProvider(agent.provider);
    const model = this.agentModels(agent).find(
      (candidate) => candidate.provider === agent.provider && candidate.id === agent.model,
    );
    if (!model) return yield* failed(sourceText("error.provider.noModel"));
    const instructionsFile = yield* promptInstructionsFile(agent.workspacePath, []);
    yield* this.#requireGenerationSlot(sourceText("error.agent.sideQuestionBusy"));
    const taskId = input.taskId;
    if (taskId !== undefined && !this.#tasks.has(agent.id, taskId))
      return yield* failed(sourceText("error.backend.threadNotFound"));
    const taskThreadId = taskId === undefined ? undefined : this.#tasks.require(agent.id, taskId).threadId;
    const threadId = taskThreadId ?? agent.threadId;
    const loaded =
      taskThreadId === undefined
        ? this.#conversation.loadedSnapshot(agent.id)
        : this.#conversation.loadedExecutionSnapshot(taskThreadId);
    const messages =
      loaded?.messages ??
      this.#store.database.readLatestConversation(agent.id, threadId, SIDE_QUESTION_CHAT_MESSAGES).messages;
    const activeTurnId = loaded?.activeTurnId;
    const running = activeTurnId
      ? { turnId: activeTurnId, toolSteps: this.#turn.newestToolSteps(activeTurnId, SIDE_QUESTION_PROGRESS_STEPS) }
      : null;
    const client = this.#providers.createProfileClient(agent.provider, agent.providerAccountId);
    return yield* this.#profileClients
      .run(client, (cancelled) =>
        generateTextWithoutTools(
          client,
          { ...model, defaultReasoningEffort: agent.reasoningEffort },
          sideQuestionPrompt(
            agent,
            messages,
            input,
            instructionsFile,
            this.#sharedInstructions?.(),
            running,
            agentOpenBotMemoryActive(this.#store.get(agent.id) ?? agent)
              ? this.#memories.essentialFirstFor(agent.id)
              : [],
          ),
          cancelled,
        ),
      )
      .pipe(
        Effect.filterOrFail(
          (answer) => answer.trim().length > 0,
          () => failed("The provider ended the side question without an answer."),
        ),
        Effect.tapError((failure) =>
          Effect.sync(() =>
            logger.warn("Could not answer a side question.", { provider: agent.provider, error: failure.cause }),
          ),
        ),
        Effect.mapError((failure) =>
          failed(
            failure instanceof GenerationUsageLimitError
              ? sourceText("error.provider.usageLimitReached")
              : sourceText("error.agent.sideQuestionFailed"),
          ),
        ),
      );
  }, toLifecycleFailed("ask side question")).bind(this);

  readonly #checkFinish = Effect.fn("AgentService.checkFinish")(
    function* (this: AgentService, agentId: string, input: FinishCheckInput) {
      const agent = this.#store.get(agentId);
      if (!agent) return null;
      const file = yield* promptInstructionsFile(agent.workspacePath, []);
      const prompt = finishCheckPrompt({
        ...input,
        ...(file?.text
          ? { agentInstructions: this.#mcp.redactModelText(file.text), agentInstructionsTruncated: file.truncated }
          : {}),
      });
      const answer = yield* this.#backgroundJson(agentId, "finish-check", prompt, () => true);
      if (!answer) return null;
      const result = yield* Schema.decodeUnknownEffect(FinishCheckResult)(answer.json);
      const source = stepSource(result);
      logger.info("A finish check answered.", {
        agentId,
        verdict: result.verdict,
        ...(source === null ? {} : { stepNeedsFrom: source }),
        model: answer.modelId,
      });
      return result;
    },
    Effect.catchCause((cause) =>
      Effect.sync(() => {
        logger.warn("Could not run the finish check of a turn.", { error: Cause.squash(cause) });
        return null;
      }),
    ),
  ).bind(this);

  readonly #checkRoutineRest = Effect.fn("AgentService.checkRoutineRest")(function* (
    this: AgentService,
    agentId: string,
    input: RoutineRestCheckInput,
  ) {
    const answer = yield* this.#backgroundJson(agentId, "finish-check", routineRestCheckPrompt(input), () => true);
    if (!answer) return false;
    const result = yield* Schema.decodeUnknownEffect(RoutineRestCheckResult)(answer.json);
    const doesRest = routineDoesRest(result);
    logger.info("A routine rest check answered.", { agentId, doesRest, model: answer.modelId });
    return doesRest;
  }).bind(this);

  readonly #checkUnclearMessage = Effect.fn("AgentService.checkUnclearMessage")(function* (
    this: AgentService,
    agentId: string,
    input: UnclearMessageCheckInput,
  ) {
    const answer = yield* this.#backgroundJson(agentId, "finish-check", unclearMessageCheckPrompt(input), () => true);
    if (!answer) return null;
    const result = yield* Schema.decodeUnknownEffect(UnclearMessageCheckResult)(answer.json);
    logger.info("A message check answered.", { agentId, hasMistake: result.hasMistake, model: answer.modelId });
    return result;
  }).bind(this);

  readonly #checkRoutineReport = Effect.fn("AgentService.checkRoutineReport")(function* (
    this: AgentService,
    agentId: string,
    input: RoutineReportCheckInput,
  ) {
    const answer = yield* this.#backgroundJson(
      agentId,
      "routine-report-check",
      routineReportCheckPrompt(input),
      () => true,
    );
    if (!answer) return null;
    const result = yield* Schema.decodeUnknownEffect(RoutineReportCheckResult)(answer.json);
    logger.info("A routine report check answered.", { agentId, ...result, model: answer.modelId });
    return result;
  }).bind(this);

  #nameThread(task: AgentThreadRecord, request: string | null): void {
    if (!request) return;
    const naming = this.#threadTitle(task.agentId, task.taskId, request).pipe(
      Effect.timeout(THREAD_TITLE_DEADLINE),
      Effect.catchCause((cause) =>
        Effect.sync(() => {
          logger.warn("Could not name a new thread.", { error: Cause.squash(cause) });
          return null;
        }),
      ),
      Effect.onExit((exit) =>
        Effect.sync(() => this.#tasks.finishNaming(task.taskId, Exit.isSuccess(exit) ? exit.value : null)),
      ),
    );
    Effect.runFork(naming.pipe(Effect.forkIn(this.#scope, { startImmediately: true })));
  }

  readonly #threadTitle = Effect.fn("AgentService.threadTitle")(function* (
    this: AgentService,
    agentId: string,
    taskId: string,
    request: string,
  ) {
    const answer = yield* this.#backgroundJson(agentId, "thread-title", threadTitlePrompt(request), () =>
      this.#tasks.isNaming(taskId),
    );
    if (!answer) return null;
    const result = yield* Schema.decodeUnknownEffect(ThreadTitleResult)(answer.json);
    return cleanThreadTitle(result.title);
  }).bind(this);

  readonly #backgroundJson = Effect.fn("AgentService.backgroundJson")(function* (
    this: AgentService,
    agentId: string,
    kind: "finish-check" | "routine-report-check" | "thread-title",
    prompt: string,
    stillWanted: () => boolean,
  ) {
    const agent = this.listAgents().find((candidate) => candidate.id === agentId);
    if (!agent || this.#stopping) return null;
    yield* this.#providers.ensureProvider(agent.provider);
    const models = this.agentModels(agent);
    const model = kind === "finish-check" ? checkModel(agent, models) : backgroundModel(agent, models);
    if (!model || this.#sharesAgentEndpointCache(agent, model)) return null;
    yield* Effect.sync(() => this.#stopping || this.#profileClients.hasSpare()).pipe(
      Effect.repeat({ until: (ready) => ready, schedule: Schedule.spaced(FINISH_CHECK_ABORT_POLL) }),
    );
    if (this.#stopping || !stillWanted()) return null;
    const client = yield* Effect.try(() =>
      this.#providers.createProfileClient(agent.provider, agent.providerAccountId),
    );
    const answer = yield* this.#profileClients.run(client, (cancelled) =>
      generateTextWithoutTools(
        client,
        withBackgroundEffort(model),
        prompt,
        cancelled,
        sideSessionUsageObserver(kind, this.#store.database.usage, agent.id, agent.provider, model.id),
      ),
    );
    const json = yield* Effect.try(() => extractJsonObject(answer));
    return { json, modelId: model.id };
  }).bind(this);

  #sharesAgentEndpointCache(agent: AgentSummary, model: AgentModelOption): boolean {
    return model.id === agent.model && this.#endpoints.isEndpointModel(model.id, model.provider);
  }

  #sideRequestsShareEndpointCache(agentId: string): boolean {
    const agent = this.listAgents().find((candidate) => candidate.id === agentId);
    const model = agent && checkModel(agent, this.agentModels(agent));
    return agent !== undefined && !!model && this.#sharesAgentEndpointCache(agent, model);
  }

  readonly saveSkillSuggestion = Effect.fn("AgentService.saveSkillSuggestion")(function* (
    this: AgentService,
    input: SaveSkillSuggestionInput,
  ) {
    const agent = this.listAgents().find((candidate) => candidate.id === input.agentId);
    if (!agent || this.#stopping) return { saved: false };
    const saved = yield* this.#memoryReview.saveSuggestion(agent.id, null, input.messageId);
    return { saved };
  }).bind(this);

  readonly #workflowModel = Effect.fn("AgentService.workflowModel")(function* (
    this: AgentService,
    input: WorkflowModelInput,
  ) {
    const starting = this.#startingChoice()?.provider ?? this.#providers.preferredProvider();
    const provider =
      input.provider ??
      (input.model === null
        ? workflowProvider(starting, this.#preference(), this.getStatus().providers ?? [], this.#endpoints.available())
        : starting);
    if (!providerRunsToolless(provider))
      return yield* new ProfileGenerationFailed({
        cause: new Error(sourceText("error.workflow.providerNoSteps", { provider: agentProviderName(provider) })),
      });
    yield* this.#providers.ensureProvider(provider);
    const models = this.#endpoints.available();
    const model =
      (input.model === null
        ? undefined
        : models.find((candidate) => candidate.provider === provider && candidate.id === input.model)) ??
      (input.light === true && input.model === null ? lightModel(provider, models) : null) ??
      this.#offeredStartingModel(provider, models);
    if (!model) return yield* new ProfileGenerationFailed({ cause: new Error(sourceText("error.provider.noModel")) });
    return { provider, model };
  }).bind(this);

  readonly chooseWorkflowModel = Effect.fn("AgentService.chooseWorkflowModel")(function* (
    this: AgentService,
    input: WorkflowModelInput,
  ) {
    if (this.#stopping)
      return yield* new ProfileGenerationFailed({ cause: new Error(sourceText("error.backend.shuttingDown")) });
    const { provider, model } = yield* this.#workflowModel(input);
    return { provider, model: model.id, effort: input.effort ?? model.defaultReasoningEffort };
  }, toLifecycleFailed("choose workflow model")).bind(this);

  readonly generateWorkflowText = Effect.fn("AgentService.generateWorkflowText")(function* (
    this: AgentService,
    input: WorkflowModelInput & {
      prompt: string;
      images: readonly string[];
      outputSchema?: DynamicRecord;
    },
  ) {
    const failed = (message: string) => new ProfileGenerationFailed({ cause: new Error(message) });
    yield* this.#requireGenerationSlot(sourceText("error.workflow.modelBusy"));
    const { provider, model } = yield* this.#workflowModel(input);
    yield* this.#requireGenerationSlot(sourceText("error.workflow.modelBusy"));
    return yield* this.#warmGenerations
      .generate(
        provider,
        { ...model, defaultReasoningEffort: input.effort ?? model.defaultReasoningEffort },
        input.prompt,
        workflowUsageObserver(this.#store.database.usage, provider, model.id),
        input.images,
        input.outputSchema ?? null,
      )
      .pipe(
        Effect.tapError((failure) =>
          Effect.sync(() => logger.warn("Could not answer a workflow step.", { provider, error: failure.cause })),
        ),
        Effect.mapError((failure) =>
          failed(
            failure instanceof GenerationUsageLimitError
              ? sourceText("error.provider.usageLimitReached")
              : workflowGenerationError(failure.cause, provider, (text) => redactText(this.#mcp.redact(text))),
          ),
        ),
      );
  }, toLifecycleFailed("generate workflow text")).bind(this);

  #mediaSignIn(provider: WorkflowCatalogProvider) {
    return this.#mcp.serviceSignIn(MEDIA_SERVICE_HOSTS[provider]);
  }

  #mediaServiceAccounts() {
    const perService = Math.floor(WORKFLOW_MEDIA_SERVICE_ACCOUNT_MAX / WORKFLOW_CATALOG_PROVIDERS.length);
    return WORKFLOW_CATALOG_PROVIDERS.flatMap((provider) =>
      this.#mcp
        .serviceSignIns(MEDIA_SERVICE_HOSTS[provider])
        .slice(0, perService)
        .map((signIn) => ({
          provider,
          signIn,
          account: {
            provider,
            id: signIn.id,
            name: signIn.name?.slice(0, WORKFLOW_MEDIA_SERVICE_ACCOUNT_NAME_MAX) ?? null,
          },
        })),
    );
  }

  #mediaStepSignIn(provider: WorkflowCatalogProvider, account: string | null) {
    const signIn = this.#mcp.serviceSignIn(MEDIA_SERVICE_HOSTS[provider], account);
    return account !== null && !signIn
      ? Effect.fail(
          new ProfileGenerationFailed({
            cause: new Error(sourceText("error.provider.accountNotFound", { provider: MEDIA_SERVICE_NAMES[provider] })),
          }),
        )
      : Effect.succeed(() => this.#mcp.serviceSignIn(MEDIA_SERVICE_HOSTS[provider], account));
  }

  readonly workflowMediaCatalog = Effect.fn("AgentService.workflowMediaCatalog")(function* (
    this: AgentService,
    only?: WorkflowCatalogSource,
  ) {
    if (this.#stopping) return { models: [] } satisfies WorkflowMediaCatalog;
    const credit =
      this.#creditMedia && (only === undefined || only === "openbot")
        ? this.#creditMedia.catalog()
        : Effect.succeed({ models: [], unavailable: [] } satisfies WorkflowMediaCatalog);
    const services =
      only === "openbot"
        ? Effect.succeed({ models: [] } satisfies WorkflowMediaCatalog)
        : this.#mediaCatalog.catalog(only);
    const [listed, credits] = yield* Effect.all([services, credit], { concurrency: "unbounded" });
    return {
      models: [...credits.models, ...listed.models].slice(0, WORKFLOW_MEDIA_CATALOG_MAX),
      ...(credits.unavailable.length > 0
        ? { unavailable: credits.unavailable.slice(0, WORKFLOW_MEDIA_CATALOG_MAX) }
        : {}),
    } satisfies WorkflowMediaCatalog;
  }).bind(this);

  readonly workflowMediaPrice = Effect.fn("AgentService.workflowMediaPrice")(function* (
    this: AgentService,
    request: WorkflowMediaPriceRequest,
  ) {
    if (this.#stopping) return { credits: null } satisfies WorkflowMediaPrice;
    if (workflowCatalogSource(request.model) === "openbot")
      return {
        credits: this.#creditMedia ? yield* this.#creditMedia.price(request) : null,
      } satisfies WorkflowMediaPrice;
    return yield* this.#mediaCatalog.price(request);
  }).bind(this);

  workflowMediaProviders(): WorkflowMediaProviders {
    return {
      ...workflowMediaProvidersOf(this.#mediaServiceAccounts().map(({ account }) => account)),
      openbot: this.#creditMedia?.available() === true,
    };
  }

  readonly workflowMediaCredits = Effect.fn("AgentService.workflowMediaCredits")(function* (
    this: AgentService,
    only?: WorkflowCatalogSource,
  ) {
    if (this.#stopping) return { sunra: null, higgsfield: null, accounts: null } satisfies WorkflowMediaCredits;
    const openbot =
      this.#creditMedia && (only === undefined || only === "openbot") ? yield* this.#creditMedia.credits() : null;
    if (only === "openbot")
      return { sunra: null, higgsfield: null, accounts: null, openbot } satisfies WorkflowMediaCredits;
    const all = this.#mediaServiceAccounts();
    const accounts = only ? all.filter((account) => account.provider === only).slice(0, 1) : all;
    const orNull = <A>(read: Effect.Effect<A, { readonly message: string }>, service: string) =>
      read.pipe(
        Effect.catch((failure) =>
          Effect.sync(() => {
            logger.warn("Could not read the media credits.", { service, error: failure.message });
            return null;
          }),
        ),
      );
    const credits = yield* Effect.all(
      accounts.map(({ provider, signIn }) =>
        orNull(provider === "sunra" ? readSunraCredits(signIn) : readHiggsfieldCredits(signIn), provider),
      ),
      { concurrency: "unbounded" },
    );
    const listed = accounts.map(({ account }, index) => ({ ...account, credits: credits[index] ?? null }));
    return {
      ...workflowMediaCreditsOf(listed),
      accounts: only ? null : listed,
      ...(only ? {} : { openbot }),
    } satisfies WorkflowMediaCredits;
  }).bind(this);

  readonly generateWorkflowMedia = Effect.fn("AgentService.generateWorkflowMedia")(function* (
    this: AgentService,
    input: {
      jobId: string;
      earlierJobIds: readonly string[];
      kind: GeneratedMediaKind;
      provider: WorkflowMediaProvider;
      model: string;
      catalogId: string;
      account: string | null;
      specs: WorkflowMediaSpecs;
      prompt: string;
      images: readonly { role: MediaImageRole; attachmentId: string }[];
      voice: string | null;
    },
  ) {
    const failed = (message: string) => new ProfileGenerationFailed({ cause: new Error(message) });
    const pictures = input.images.filter(
      (image): image is { role: MediaPictureRole; attachmentId: string } => image.role !== "file",
    );
    if (input.provider === "openbot") {
      if (this.#stopping) return yield* failed(sourceText("error.backend.shuttingDown"));
      if (!this.#creditMedia) return yield* failed(sourceText("error.billing.mediaSignInRequired"));
      return yield* this.#creditMedia
        .generate(
          {
            resolveAttachment: (attachmentId) => this.#mailbox.resolveAttachment(attachmentId),
            store: (file) => this.#mailbox.storeGeneratedAttachment(file),
          },
          {
            jobId: input.jobId,
            earlierJobIds: input.earlierJobIds,
            kind: input.kind,
            model: input.catalogId,
            prompt: input.prompt,
            specs: input.specs,
            images: pictures,
          },
        )
        .pipe(
          Effect.tapError((failure) =>
            Effect.sync(() => logger.warn("Could not make workflow media with credits.", { error: failure.message })),
          ),
          Effect.mapError((failure) => failed(failure.message)),
        );
    }
    if (input.provider === "sunra") {
      if (this.#stopping) return yield* failed(sourceText("error.backend.shuttingDown"));
      const signIn = yield* this.#mediaStepSignIn("sunra", input.account);
      const plan = yield* this.#mediaCatalog.sunraPlan(input.catalogId, input.kind);
      return yield* generateSunraMedia(
        {
          signIn,
          resolveAttachment: (attachmentId) => this.#mailbox.resolveAttachment(attachmentId),
          store: (file) => this.#mailbox.storeGeneratedAttachment(file),
        },
        {
          kind: input.kind,
          model: input.model,
          prompt: input.prompt,
          specs: input.specs,
          images: pictures,
          plan,
        },
      ).pipe(
        Effect.tapError((failure) =>
          Effect.sync(() => logger.warn("Could not make workflow media with Sunra.", { error: failure.message })),
        ),
        Effect.mapError((failure) => failed(failure.message)),
      );
    }
    if (input.provider === "higgsfield") {
      if (this.#stopping) return yield* failed(sourceText("error.backend.shuttingDown"));
      const signIn = yield* this.#mediaStepSignIn("higgsfield", input.account);
      const plan = yield* this.#mediaCatalog.higgsfieldPlan(input.catalogId, input.model, input.kind);
      return yield* generateHiggsfieldMedia(
        {
          signIn,
          resolveAttachment: (attachmentId) => this.#mailbox.resolveAttachment(attachmentId),
          store: (file) => this.#mailbox.storeGeneratedAttachment(file),
        },
        {
          kind: input.kind,
          model: input.model,
          prompt: input.prompt,
          specs: input.specs,
          images: input.images,
          plan,
        },
      ).pipe(
        Effect.tapError((failure) =>
          Effect.sync(() => logger.warn("Could not make workflow media with Higgsfield.", { error: failure.message })),
        ),
        Effect.mapError((failure) => failed(failure.message)),
      );
    }
    const provider = input.provider;
    const images: { role: MediaPictureRole; path: string }[] = [];
    for (const image of pictures) {
      const file = yield* this.#mailbox
        .resolveAttachment(image.attachmentId)
        .pipe(Effect.mapError(() => failed(sourceText("error.workflow.mediaInputMissing"))));
      if (!file) return yield* failed(sourceText("error.workflow.mediaInputMissing"));
      if (!file.mimeType.startsWith("image/")) return yield* failed(sourceText("error.workflow.mediaInputNotImage"));
      images.push({ role: image.role, path: file.path });
    }
    const prompt = [input.prompt, mediaInputText(provider, input.kind, images, input.voice)]
      .filter(Boolean)
      .join("\n\n");
    const paths = [...new Set(images.map((image) => image.path))];
    yield* this.#requireGenerationSlot(sourceText("error.workflow.modelBusy"));
    yield* this.#providers.ensureProvider(provider);
    yield* this.#requireGenerationSlot(sourceText("error.workflow.modelBusy"));
    const models = this.#endpoints.available().filter((model) => model.provider === provider);
    const model =
      lightModel(provider, models) ??
      models.find((candidate) => candidate.id === agentProviderDescriptor(provider).defaultModel) ??
      this.#offeredStartingModel(provider, models);
    if (!model) return yield* failed(sourceText("error.provider.noModel"));
    const effort: AgentReasoningEffort = model.supportedReasoningEfforts.includes("low")
      ? "low"
      : model.defaultReasoningEffort;
    const account = input.account;
    if (
      account &&
      !this.getStatus()
        .providers?.find((row) => row.id === provider)
        ?.accounts?.some((row) => row.id === account)
    )
      return yield* failed(sourceText("error.provider.accountNotFound", { provider: agentProviderName(provider) }));
    const client = yield* Effect.try({
      try: () => this.#providers.createMediaClient(provider, account ?? undefined),
      catch: () => failed(sourceText("error.workflow.mediaFailed")),
    });
    const usage = workflowUsageObserver(this.#store.database.usage, provider, model.id);
    const made: { item: ThreadItem | null } = { item: null };
    const observe = (notification: { method: string; params?: unknown }) => {
      usage(notification);
      if (notification.method !== "item/completed") return;
      const record = getRecord(notification.params, "item");
      const type = getString(record, "type");
      if (!record || !type) return;
      const item: ThreadItem = { ...record, type };
      if (generatedMediaKind(item) === input.kind) made.item = item;
    };
    const answer = yield* this.#profileClients
      .run(client, (cancelled) =>
        generateTextWithoutTools(
          client,
          { ...model, defaultReasoningEffort: effort },
          prompt,
          cancelled,
          observe,
          "media",
          paths,
        ),
      )
      .pipe(
        Effect.tapError((failure) =>
          Effect.sync(() => logger.warn("Could not make workflow media.", { provider, error: failure.cause })),
        ),
        Effect.mapError((failure) =>
          failed(
            failure instanceof GenerationUsageLimitError
              ? sourceText("error.provider.usageLimitReached")
              : workflowMediaError(failure.cause, provider),
          ),
        ),
      );
    const item = made.item;
    if (!item) return yield* failed(workflowMediaAnswerError(answer));
    if (imageGenerationUsageLimited(item)) return yield* failed(sourceText("error.provider.usageLimitReached"));
    const failure = imageGenerationFailure(item);
    if (failure) return yield* failed(failure);
    if (item.status === "failed") return yield* failed(workflowMediaAnswerError(answer));
    const savedPath = getString(item, "saved_path");
    const result = input.kind === "image" ? getString(item, "result") : null;
    const clear = this.#clearPictureBackground;
    if (input.specs.transparent && provider === "grok" && clear && (savedPath || result)) {
      const source = savedPath
        ? yield* Effect.tryPromise({ try: () => readFile(savedPath), catch: () => null }).pipe(
            Effect.orElseSucceed(() => null),
          )
        : yield* Effect.try({ try: () => decodeGeneratedImage(result ?? ""), catch: () => null }).pipe(
            Effect.orElseSucceed(() => null),
          );
      const bytes = source
        ? yield* Effect.try({ try: () => clear(source), catch: () => null }).pipe(Effect.orElseSucceed(() => null))
        : null;
      const attachment = bytes
        ? yield* Effect.result(
            this.#mailbox.storeGeneratedAttachment({ bytes, name: "generated-image.png", mimeType: "image/png" }),
          )
        : null;
      if (attachment && Result.isSuccess(attachment)) return attachment.success.id;
      logger.warn("Could not make the background of a Grok image clear.");
    }
    const stored = savedPath
      ? yield* Effect.result(
          this.#mailbox.storeGeneratedAttachment({
            sourcePath: savedPath,
            kind: input.kind,
            name: input.kind === "video" ? generatedVideoName(savedPath, input.prompt) : generatedImageName(savedPath),
          }),
        )
      : null;
    if (stored && Result.isSuccess(stored)) return stored.success.id;
    if (stored) logger.warn("Could not store workflow media.", { provider, error: stored.failure.cause });
    if (!result) return yield* failed(workflowMediaStoreError(stored?.failure.cause));
    const bytes = yield* Effect.try({
      try: () => decodeGeneratedImage(result),
      catch: () => failed(sourceText("error.workflow.mediaFailed")),
    });
    const attachment = yield* this.#mailbox
      .storeGeneratedAttachment({ bytes, name: "generated-image.png", mimeType: "image/png" })
      .pipe(Effect.mapError(() => failed(sourceText("error.workflow.mediaFailed"))));
    return attachment.id;
  }, toLifecycleFailed("generate workflow media")).bind(this);

  saveProfile(
    input: SaveAgentProfileInput,
    sidebar: Pick<SidebarLayoutStore, "getSnapshot" | "withProfileAssignment">,
    sender?: ConversationMessageSender,
  ): Effect.Effect<SaveAgentProfileResult, AgentLifecycleFailed> {
    return this.#profileSave.save(input, sidebar, sender).pipe(toLifecycleFailed("saveProfile"));
  }

  preferredProvider(): AgentProvider {
    return this.#providers.preferredProvider();
  }

  newAgentProvider(input: Pick<CreateAgentInput, "provider" | "model"> = {}): AgentProvider | null {
    return (
      (
        creationModel(input, this.#endpoints.available(), this.#providers.status().providers, (model) =>
          this.#offeredToStart(model),
        ) ?? this.#startingChoice()
      )?.provider ?? null
    );
  }

  #reportsCompactions(agentId: string): boolean {
    const agent = this.#store.get(agentId);
    const mode = agent ? this.#providers.clientForAgent(agent)?.contextCompaction : undefined;
    return mode === "native" || mode === "events" || mode === "handoff";
  }

  #preference(): ProviderPreference {
    return {
      provider: this.#providers.preferredProvider(),
      model: this.#providers.preferredModel(),
      effort: this.#providers.preferredReasoningEffort(),
    };
  }

  readonly createAgent = Effect.fn("AgentService.createAgent")(function* (
    this: AgentService,
    input: CreateAgentInput,
    configure?: (agent: AgentSummary) => Effect.Effect<AgentSummary, AgentLifecycleFailed>,
    profileOperationId?: string,
    sender?: ConversationMessageSender,
    welcome = false,
    agentSetup = false,
    request?: TeammateRequestSender,
  ): Effect.fn.Return<AgentSummary, AgentLifecycleFailed> {
    const create = (key?: string) =>
      this.#createAgent(input, configure, profileOperationId, request ?? sender, welcome, agentSetup, key);
    if (!input.operationId) return yield* create();
    const key = agentCreateKey(sender, input.operationId);
    const oldestRetry = Date.now() - USER_SEND_RETRY_WINDOW_MS;
    this.#mailbox.forgetIdempotencyKeys("agent-create:", new Date(oldestRetry));
    for (const [quietKey, quiet] of this.#quietAgentCreates)
      if (quiet.createdAt < oldestRetry) this.#quietAgentCreates.delete(quietKey);
    const pending = this.#pendingAgentCreates.get(key);
    if (pending) return yield* Deferred.await(pending);
    const createdId =
      this.#quietAgentCreates.get(key)?.agentId ?? this.#mailbox.receiptForKey(key)?.deliveries[0]?.recipientAgentId;
    const created = createdId ? this.#store.get(createdId) : undefined;
    if (created) return created;
    this.#quietAgentCreates.delete(key);
    this.#mailbox.forgetIdempotencyKey(key);
    const start = Deferred.makeUnsafe<AgentSummary, AgentLifecycleFailed>();
    this.#pendingAgentCreates.set(key, start);
    return yield* create(key).pipe(
      Effect.onExit((exit) => Deferred.done(start, exit)),
      Effect.ensuring(Effect.sync(() => this.#pendingAgentCreates.delete(key))),
    );
  }).bind(this);

  readonly #createAgent = Effect.fn("AgentService.createNewAgent")(function* (
    this: AgentService,
    input: CreateAgentInput,
    configure: ((agent: AgentSummary) => Effect.Effect<AgentSummary, AgentLifecycleFailed>) | undefined,
    profileOperationId: string | undefined,
    sender: ConversationMessageSender | TeammateRequestSender | undefined,
    welcome: boolean,
    agentSetup: boolean,
    idempotencyKey: string | undefined,
  ) {
    const initialMessage = yield* lifecycleStep("validate initial message", () => {
      const text = input.initialMessage.trim();
      if (!text) throw new Error(sourceText("error.agent.initialMessageRequired"));
      if (input.initialMessage.length > INPUT_LIMITS.messageText)
        throw new Error(sourceText("error.agent.initialMessageTooLong"));
      return text;
    });
    yield* this.#awaitStartingProvider(input.provider);
    let agent = yield* this.#store.createAgent(input, profileOperationId).pipe(toLifecycleFailed("create agent"));
    const result = yield* Effect.result(
      Effect.gen({ self: this }, function* () {
        yield* this.#prepareAgentWorkspace(agent);
        agent = yield* this.#assignNewAgentModel(agent, input, !input.starter);
        if (configure) agent = yield* configure(agent);
        yield* this.#installNewAgentSkills(agent.id);
        yield* this.#store.ensureThreadId(agent.id).pipe(toLifecycleFailed("create agent"));
        if (input.starter) {
          yield* openStudioStarter(agent.workspacePath, input.starter).pipe(toLifecycleFailed("create agent"));
          if (this.#gameBuild)
            yield* this.#gameBuild
              .build(gameProject(agent))
              .pipe(Effect.mapError((cause) => new AgentLifecycleFailed({ operation: "create agent", cause })));
          yield* this.#store.studioHistory.save(agent.id, "after");
        }
        if (input.quietStart || input.starter) {
          if (idempotencyKey)
            this.#quietAgentCreates.set(idempotencyKey, {
              agentId: agent.id,
              creatorId: sender && !("agentId" in sender) ? sender.id : null,
              createdAt: Date.now(),
            });
          this.#emit({ type: "agents-changed", agents: this.listAgents() });
          return this.#store.get(agent.id) ?? agent;
        }
        yield* this.#sendUserMessage(
          { agentId: agent.id, text: initialMessage, attachmentDraftIds: input.attachmentDraftIds ?? [] },
          sender,
          undefined,
          idempotencyKey,
          welcome,
          agentSetup,
        );
        return this.#store.get(agent.id) ?? agent;
      }).pipe(
        Effect.catchDefect((cause) => Effect.fail(new AgentLifecycleFailed({ operation: "create agent", cause }))),
      ),
    );
    if (Result.isSuccess(result)) return result.success;
    const provider = agent.provider;
    const signedOut =
      result.failure.operation === ENSURE_MESSAGE_PROVIDER && this.#providers.signInRequired(provider)
        ? provider
        : null;
    const failure = providerRefusal(result.failure.cause, signedOut) ?? result.failure.cause;
    const rollback = yield* Effect.result(this.#removal.deleteData(agent, "rollback-creation"));
    this.#emit({ type: "agents-changed", agents: this.listAgents() });
    return yield* new AgentLifecycleFailed({
      operation: "create agent",
      cause: Result.isFailure(rollback)
        ? new AggregateError([failure, rollback.failure.cause], sourceText("error.agent.setupCleanupFailed"))
        : failure,
    });
  }, Effect.uninterruptible).bind(this);

  #assignNewAgentModel(
    agent: AgentSummary,
    input: Omit<CreateAgentInput, "initialMessage">,
    needsModel: boolean,
    startOnRunnableProvider = false,
    keepUnlistedModel = false,
    workspaceProvider: AgentProvider | null = null,
  ) {
    return this.#endpoints
      .runExclusive(() =>
        Effect.gen({ self: this }, function* () {
          if (workspaceProvider) {
            const starting = yield* this.#workspaceStartingChoice(
              (provider) => provider === workspaceProvider || !startsOwnSandbox(provider),
            );
            return yield* this.#landOnStartingChoice(agent, starting);
          }
          const available = this.#endpoints.available();
          const { provider, model, reasoningEffort } = input;
          if (
            keepUnlistedModel &&
            provider &&
            model &&
            !available.some((option) => option.provider === provider && option.id === model)
          )
            return yield* this.#store.updateAgent({
              agentId: agent.id,
              provider,
              model,
              ...(reasoningEffort ? { reasoningEffort } : {}),
            });
          const poolAccount =
            input.provider && input.model && !input.providerAccountId
              ? available.some((model) => model.provider === input.provider && model.id === input.model)
                ? undefined
                : this.#poolAccountForModel(input.provider, input.model, undefined, agent.id)
              : undefined;
          const modelAccount = poolAccount ?? input.providerAccountId;
          const models =
            input.provider && modelAccount !== undefined
              ? this.#modelsOnAccount(input.provider, modelAccount)
              : available;
          const requested = yield* lifecycleStep("select requested model", () =>
            creationModel(input, models, this.#providers.status().providers, (model) =>
              this.#offeredToStart(model, agentProviderAccount({ providerAccountId: input.providerAccountId })),
            ),
          );
          if (requested) {
            yield* lifecycleStep("check provider switch", () => this.#providers.requireProviderOn(requested.provider));
            const account = agentProviderAccount({ providerAccountId: input.providerAccountId ?? poolAccount });
            if (account)
              yield* lifecycleStep("check provider account", () => {
                if (!this.#providers.hasProviderAccount(requested.provider, account))
                  throw new Error(
                    sourceText("error.provider.accountNotFound", { provider: agentProviderName(requested.provider) }),
                  );
              });
            const development = developmentStartingModel({
              enabled: developmentDefaultsApply(this.#preference(), this.#developmentDefaults),
              models: [requested.model],
              providerAvailable: () => true,
            });
            return yield* this.#store
              .updateAgent({
                agentId: agent.id,
                provider: requested.provider,
                model: requested.model.id,
                reasoningEffort:
                  input.reasoningEffort && requested.model.supportedReasoningEfforts.includes(input.reasoningEffort)
                    ? input.reasoningEffort
                    : (development?.model ?? requested.model).defaultReasoningEffort,
                ...(input.fastMode && requested.model.fastServiceTier
                  ? { fastMode: true, ultrafast: !!input.ultrafast && !!requested.model.ultrafastServiceTier }
                  : {}),
                ...(account ? { providerAccountId: account } : {}),
              })
              .pipe(
                Effect.tap((created) =>
                  Effect.sync(() => {
                    if (input.model) this.#usageLimits.chosen(created.id, usageLimitOf(agentModelChoice(created)));
                  }),
                ),
              );
          }
          const starting = startOnRunnableProvider ? this.#runnableStartingChoice() : this.#startingChoice();
          if (starting) return yield* this.#landOnStartingChoice(agent, starting);
          yield* lifecycleStep("check starting model", () => {
            this.#providers.requireProviderOn(agent.provider);
            if (needsModel)
              throw new Error(
                sourceText("error.agent.noStartingModelInSettings", {
                  provider: agentProviderName(this.#preference().provider),
                }),
              );
          });
          return agent;
        }),
      )
      .pipe(toLifecycleFailed("assignNewAgentModel"));
  }

  readonly #releaseLostTasks = Effect.fn("AgentService.releaseLostTasks")(function* (this: AgentService) {
    for (const [taskId, agentId] of this.#tasksToRelease) {
      const agent = this.#store.get(agentId);
      const provider = agent ? this.#laneRunAgent(agent, taskId).provider : "codex";
      const recovering = this.#mailbox
        .unresolvedDeliveries()
        .some(({ delivery }) => delivery.recipientAgentId === agentId && this.#boot.awaitsRecovery(delivery.id));
      if (recovering || this.#providers.startsLate(provider)) continue;
      this.#tasksToRelease.delete(taskId);
      yield* this.#tasks.releaseAfterLostWork(taskId);
    }
  });

  readonly #releaseTasksOfFailedStart = Effect.fn("AgentService.releaseTasksOfFailedStart")(function* (
    this: AgentService,
  ) {
    yield* this.#providers.awaitLateStarts("opencode");
    if (this.#stopping || this.#providers.currentClient("opencode")) return;
    for (const taskId of [...this.#tasksToRelease.keys()]) {
      this.#tasksToRelease.delete(taskId);
      yield* this.#tasks.releaseAfterLostWork(taskId);
    }
  });

  readonly #awaitStartingProvider = Effect.fn("AgentService.awaitStartingProvider")(function* (
    this: AgentService,
    chosen: AgentProvider | undefined,
  ) {
    const anyProvider = !chosen && this.#startingChoice() === null;
    yield* this.#providers.awaitLateStarts(anyProvider ? undefined : (chosen ?? this.#preference().provider));
    if (this.#stopping) yield* Effect.interrupt;
  });

  #startingModels(): AgentModelOption[] {
    return this.#endpoints
      .available()
      .filter((model) => this.#hiddenModels?.(model.provider)?.has(model.id) !== true && this.#offeredToStart(model));
  }

  #offeredStartingModel(
    provider: AgentProvider,
    models: AgentModelOption[],
    accountId: string | null = null,
  ): AgentModelOption | null {
    const offered = models.filter((model) => this.#offeredToStart(model, accountId));
    return startingModel(provider, offered, this.#preference()) ?? startingModel(provider, models, this.#preference());
  }

  #offeredToStart(model: AgentModelOption, accountId: string | null = null): boolean {
    return !this.#usageLimits.offersNoMore({ provider: model.provider, accountId, model: model.id });
  }

  #startingChoice(): ModelChoice | null {
    return startingChoice(this.#startingModels(), this.#preference(), {
      developmentDefaults: this.#developmentDefaults,
      providerAvailable: (provider) => this.#providerAvailable(provider),
    });
  }

  readonly #workspaceProvider = Effect.fn("AgentService.workspaceProvider")(function* (this: AgentService) {
    const refused = new Set<AgentProvider>();
    while (true) {
      const { provider } = yield* this.#workspaceStartingChoice((candidate) => !refused.has(candidate));
      if (!startsOwnSandbox(provider) || (yield* this.#startsWorkspaceSandbox(provider))) return provider;
      refused.add(provider);
    }
  });

  #startsWorkspaceSandbox(provider: AgentProvider): Effect.Effect<boolean> {
    return this.#providers.ensureProvider(provider).pipe(
      Effect.andThen(() => this.#providers.currentClient(provider)?.startsWorkspaceSandbox?.() ?? Effect.succeed(true)),
      Effect.orElseSucceed(() => false),
    );
  }

  #workspaceStartingChoice(accepts: (provider: AgentProvider) => boolean) {
    return lifecycleStep("select workspace model", () => {
      const ready = new Set(
        this.getStatus()
          .providers?.filter(
            (row) =>
              !row.off &&
              (row.state === "available" ||
                (row.state === "checking" && this.#providers.currentClient(row.id) !== null)) &&
              !workspaceOnlyUnavailable(row.id) &&
              accepts(row.id),
          )
          .map((row) => row.id),
      );
      const choice = startingChoice(
        this.#startingModels().filter((model) => ready.has(model.provider)),
        this.#preference(),
        { developmentDefaults: this.#developmentDefaults, providerAvailable: (provider) => ready.has(provider) },
      );
      if (choice) return choice;
      throw new WorkspaceModelUnavailable();
    });
  }

  #runnableStartingChoice(): ModelChoice | null {
    return runnableStartingChoice(this.#startingModels(), this.#preference(), this.getStatus().providers ?? [], {
      developmentDefaults: this.#developmentDefaults,
      providerAvailable: (provider) => this.#providerAvailable(provider),
    });
  }

  readonly #landOnStartingChoice = Effect.fn("AgentService.landOnStartingChoice")(function* (
    this: AgentService,
    agent: AgentSummary,
    starting: ModelChoice,
  ) {
    const reasoningEffort = startingEffort(starting, this.#preference());
    if (
      starting.provider === agent.provider &&
      starting.model.id === agent.model &&
      reasoningEffort === agent.reasoningEffort
    )
      return agent;
    return yield* this.#store
      .updateAgent({
        agentId: agent.id,
        provider: starting.provider,
        model: starting.model.id,
        reasoningEffort,
      })
      .pipe(toLifecycleFailed("set starting model"));
  });

  readonly createAgentProfile = Effect.fn("AgentService.createAgentProfile")(function* (
    this: AgentService,
    input: Omit<CreateAgentInput, "initialMessage"> & {
      title?: string;
      startOnRunnableProvider?: boolean;
      keepUnlistedModel?: boolean;
      workspaceOnly?: boolean;
      newAgentSkills?: boolean;
    },
  ) {
    yield* this.#awaitStartingProvider(input.provider);
    const workspaceProvider = input.workspaceOnly ? yield* this.#workspaceProvider() : null;
    let agent = yield* this.#store.createAgent(input).pipe(toLifecycleFailed("create agent profile"));
    const result = yield* Effect.result(
      Effect.gen({ self: this }, function* () {
        yield* this.#prepareAgentWorkspace(agent).pipe(toLifecycleFailed("prepare agent workspace"));
        agent = yield* this.#assignNewAgentModel(
          agent,
          input,
          false,
          input.startOnRunnableProvider,
          input.keepUnlistedModel,
          workspaceProvider,
        );
        if (input.title)
          agent = yield* this.#store
            .updateAgent({ agentId: agent.id, title: input.title })
            .pipe(toLifecycleFailed("set profile title"));
        if (input.newAgentSkills) yield* this.#installNewAgentSkills(agent.id);
        this.#emit({ type: "agents-changed", agents: this.listAgents() });
        return agent;
      }).pipe(
        Effect.catchDefect((cause) =>
          Effect.fail(new AgentLifecycleFailed({ operation: "create agent profile", cause })),
        ),
      ),
    );
    if (Result.isSuccess(result)) return result.success;
    yield* this.#removal.deleteData(agent, "rollback-creation").pipe(toLifecycleFailed("rollback agent profile"));
    return yield* result.failure;
  }, Effect.uninterruptible).bind(this);

  committedAgentDuplication(operationId: string, sourceAgentId: string): DuplicateAgentResult | null {
    return this.#store.committedAgentDuplication(operationId, sourceAgentId);
  }

  duplicateAgent(
    sourceAgentId: string,
    operationId: string = randomUUID(),
  ): Effect.Effect<AgentSummary, AgentLifecycleFailed> {
    return this.#duplication.duplicate(sourceAgentId, operationId).pipe(toLifecycleFailed("duplicateAgent"));
  }

  commitAgentDuplication(
    agentId: string,
    layout: SidebarLayoutSnapshot,
  ): Effect.Effect<DuplicateAgentResult, AgentLifecycleFailed> {
    return this.#duplication.commit(agentId, layout).pipe(toLifecycleFailed("commitAgentDuplication"));
  }

  listHiddenAgents(): HiddenAgentsSnapshot {
    return {
      agents: this.listAgents()
        .flatMap((agent) => (agent.hiddenAt === undefined ? [] : [{ agentId: agent.id, hiddenAt: agent.hiddenAt }]))
        .sort(
          (left, right) => left.hiddenAt.localeCompare(right.hiddenAt) || left.agentId.localeCompare(right.agentId),
        ),
    };
  }

  readonly setAgentHidden = Effect.fn("AgentService.setAgentHidden")(function* (
    this: AgentService,
    input: SetAgentHiddenInput,
  ) {
    const changed = yield* lifecycleStep("set agent hidden", () => {
      if (!this.listAgents().some((agent) => agent.id === input.agentId)) {
        throw new Error(sourceText("error.agent.unknown", { id: input.agentId }));
      }
      if (this.#store.isHidden(input.agentId) === input.hidden) return false;
      this.#store.setHidden(input.agentId, input.hidden ? new Date().toISOString() : null);
      return true;
    });
    const snapshot = this.listHiddenAgents();
    if (!changed) return snapshot;
    this.#emit({ type: "hidden-agents-changed", agents: snapshot.agents });
    this.#emit({ type: "agents-changed", agents: this.listAgents() });
    return snapshot;
  }).bind(this);

  setMarketplaceSource(agentId: string, source: NonNullable<AgentSummary["marketplaceSource"]>): AgentSummary {
    const agent = this.#store.setMarketplaceSource(agentId, source);
    this.#emit({ type: "agents-changed", agents: this.listAgents() });
    return agent;
  }

  readAgentSessionSettings(agentId: string): Effect.Effect<AgentSessionSettings, AgentLifecycleFailed> {
    return this.#sessionSettings.read(agentId).pipe(toLifecycleFailed("read session settings"));
  }

  setAgentSessionSetting(
    input: SetAgentSessionSettingInput,
  ): Effect.Effect<AgentSessionSettings, AgentLifecycleFailed> {
    return this.#sessionSettings.set(input).pipe(toLifecycleFailed("set session setting"));
  }

  resetAgentSessionSetting(
    input: ResetAgentSessionSettingInput,
  ): Effect.Effect<AgentSessionSettings, AgentLifecycleFailed> {
    return this.#sessionSettings.reset(input).pipe(toLifecycleFailed("reset session setting"));
  }

  updateAgent(
    input: AgentUpdate,
    initiatingAgentId?: string,
    queueWhileBusy = true,
  ): Effect.Effect<AgentSummary, AgentLifecycleFailed> {
    return this.#endpoints
      .runExclusive(() => {
        const before = this.#store.get(input.agentId);
        return this.#applyAgentUpdate(
          this.#withAccountModel(input),
          initiatingAgentId,
          null,
          queueWhileBusy,
          null,
          input.model !== undefined && !input.leaveUsageLimit,
        ).pipe(
          Effect.tap((agent) =>
            Effect.sync(() => this.#modelChosen(before, agent, input.model !== undefined && !input.leaveUsageLimit)),
          ),
        );
      })
      .pipe(toLifecycleFailed("updateAgent"));
  }

  #modelChosen(before: AgentSummary | undefined, after: AgentSummary, confirmed: boolean): void {
    if (!before) return;
    const chosen = (agent: AgentSummary): AgentModelChoice => agent.pendingRuntime ?? agentModelChoice(agent);
    const changed = !sameAgentModelChoice(chosen(before), chosen(after));
    if (changed) this.#usageLimits.chosen(after.id, usageLimitOf(chosen(after)));
    if (changed || confirmed) this.#lowUsage.chosen(after, chosen(after));
    if (changed) this.#drain.scheduleDrain(after.id);
  }

  #forgetFailureOfLeftModel(left: AgentModelChoice | undefined, agent: AgentSummary): void {
    const current = agentModelChoice(agent);
    if (left && !sameAgentModelChoice(left, current))
      this.#turn.movedOffLimitedModel(agent.id, usageLimitOf(left), usageLimitOf(current));
  }

  #accountPin(
    input: AgentUpdate,
    move: ModelMove | null,
    initiatingAgentId: string | undefined,
    next: AgentModelChoice | undefined,
  ): string | null | undefined {
    if (move !== null || input.leaveUsageLimit) return undefined;
    if (initiatingAgentId === undefined)
      return input.provider !== undefined || input.model !== undefined || input.providerAccountId !== undefined
        ? null
        : undefined;
    if (input.providerAccountId === undefined) return undefined;
    if (!next || !this.#pooled(next)) return null;
    if (next.providerAccountId) return next.providerAccountId;
    return input.providerAccountId === DEFAULT_PROVIDER_ACCOUNT_ID ? DEFAULT_PROVIDER_ACCOUNT_ID : null;
  }

  #withAccountModel(input: AgentUpdate): AgentUpdate {
    if (input.providerAccountId === undefined || input.model !== undefined || input.provider !== undefined)
      return input;
    const agent = this.#store.get(input.agentId);
    const model = agent ? this.#modelForAccount(agent, input.providerAccountId ?? undefined) : null;
    return model ? { ...input, ...model } : input;
  }

  #modelForAccount(
    choice: AgentModelChoice & { reasoningEffort: AgentReasoningEffort },
    accountId: string | undefined,
  ): { model: AgentModelId; reasoningEffort: AgentReasoningEffort } | null {
    const lists = (models: AgentModelOption[]) =>
      models.some((model) => model.provider === choice.provider && model.id === choice.model);
    const models = this.agentModels({ provider: choice.provider, providerAccountId: accountId });
    if (lists(models) || !lists(this.#providers.accountModels(choice.provider, choice.providerAccountId))) return null;
    const model = this.#offeredStartingModel(
      choice.provider,
      models,
      agentProviderAccount({ providerAccountId: accountId }),
    );
    if (!model) return null;
    return {
      model: model.id,
      reasoningEffort: model.supportedReasoningEfforts.includes(choice.reasoningEffort)
        ? choice.reasoningEffort
        : model.defaultReasoningEffort,
    };
  }

  #applyFieldsNow(
    input: AgentUpdate,
    initiatingAgentId: string | undefined,
  ): Effect.Effect<AgentSummary, AgentLifecycleFailed> {
    return this.#applyAgentUpdate(withoutRuntimeFields(input), initiatingAgentId).pipe(
      toLifecycleFailed("updateAgent"),
    );
  }

  readonly #settleStaleTaskTurns = Effect.fn("AgentService.settleStaleTaskTurns")(function* (
    this: AgentService,
    agentId: string,
  ) {
    const stale = yield* lifecycleStep("find stale task turns", () =>
      this.#conversation.workingTaskSnapshots(agentId).flatMap(({ activeTurnId: turnId, threadId }) => {
        if (!turnId || !threadId) return [];
        if (this.#turn.turnStartedAt(turnId) !== null || this.#turn.isCompleting(turnId)) return [];
        if (this.#mailbox.findDeliveriesByTurn(agentId, turnId).length > 0) return [];
        const taskId = this.#tasks.taskForThread(threadId) ?? undefined;
        if (this.#mailbox.startingDeliveriesForAgent(agentId, taskId).length > 0) return [];
        return [{ turnId, threadId }];
      }),
    );
    for (const { turnId, threadId } of stale) {
      logger.warn("A task turn that no provider runs held the agent. It ends as interrupted.", { agentId, turnId });
      yield* this.#turn.settleOrphanedTurn(agentId, threadId, turnId, "interrupted");
    }
  });

  #settleStaleTaskTurnsOnce(agentId: string): void {
    if (this.#settlingStaleTaskTurns.has(agentId)) return;
    this.#settlingStaleTaskTurns.add(agentId);
    Effect.runFork(
      this.#settleStaleTaskTurns(agentId).pipe(
        Effect.catch((failure) => Effect.sync(() => this.#emitError("stale_task_settlement_failed", failure, agentId))),
        Effect.ensuring(Effect.sync(() => this.#settlingStaleTaskTurns.delete(agentId))),
        Effect.forkIn(this.#scope, { startImmediately: true }),
      ),
    );
  }

  #turnRunsNowhere(agentId: string, turnId: string, channelLaneId?: string): boolean {
    return (
      this.#turn.hasEnded(turnId) &&
      this.#closedTurnRunsNowhere(agentId, turnId, channelLaneId) &&
      this.#mailbox.findDeliveriesByTurn(agentId, turnId).length === 0
    );
  }

  #unsavedTurnEndRunsNowhere(agentId: string, turnId: string): boolean {
    return (
      (this.#unsavedTurnEnds.has(turnId) || this.#turn.hasEnded(turnId)) && this.#closedTurnRunsNowhere(agentId, turnId)
    );
  }

  #closedTurnRunsNowhere(agentId: string, turnId: string, channelLaneId?: string): boolean {
    return (
      !this.#stopping &&
      this.#turn.turnStartedAt(turnId) === null &&
      !this.#turn.isCompleting(turnId) &&
      this.#mailbox.startingDeliveriesForAgent(agentId, channelLaneId).length === 0 &&
      this.#turn.workingCodexChildren(agentId, turnId).length === 0
    );
  }

  #unsavedTurnEndRecovery(agentId: string) {
    const queued = this.#mailbox.laneQueuedIds(agentId, null).join("\n");
    const turnIds = this.#mailbox
      .laneRunningTurnIds(agentId, null)
      .filter(
        (turnId) => this.#unsavedTurnEnds.get(turnId) !== queued && this.#unsavedTurnEndRunsNowhere(agentId, turnId),
      );
    if (turnIds.length === 0) return null;
    return Effect.forEach(turnIds, (turnId) => this.#settleUnsavedTurnEnd(agentId, turnId, queued), { discard: true });
  }

  readonly #settleUnsavedTurnEnd = Effect.fn("AgentService.settleUnsavedTurnEnd")(function* (
    this: AgentService,
    agentId: string,
    turnId: string,
    queued: string,
  ) {
    const deliveries = this.#mailbox.findDeliveriesByTurn(agentId, turnId);
    if (deliveries.length === 0 || !this.#unsavedTurnEndRunsNowhere(agentId, turnId)) return;
    const firstDelivery = deliveries[0]?.delivery.id;
    const threadId =
      this.#conversation.snapshotWithTurn(agentId, turnId)?.threadId ??
      (firstDelivery ? this.#deliveryThreadId(firstDelivery) : null);
    logger.warn("A chat turn ended, but its messages were not saved as done. It ends as interrupted.", {
      agentId,
      turnId,
    });
    this.#unsavedTurnEnds.delete(turnId);
    yield* this.#turn.settleOrphanedTurn(agentId, threadId, turnId, "interrupted");
    if (this.#mailbox.findDeliveriesByTurn(agentId, turnId).length > 0) this.#unsavedTurnEnds.set(turnId, queued);
  });

  #mayRecoverOrphanedDeliveries(lane: DeliveryLane): boolean {
    if (this.#stopping || !this.#boot.hasUnfinishedRecovery(lane)) return false;
    const agent = this.#store.list().find((candidate) => candidate.id === lane.agentId);
    return agent !== undefined && this.#providers.clientFor(agent.provider) !== null;
  }

  readonly #settleLostDeliveries = Effect.fn("AgentService.settleLostDeliveries")(function* (
    this: AgentService,
    agentId: string,
  ) {
    const reportFailure = (failure: { readonly cause: unknown }) =>
      Effect.sync(() => this.#emitError("delivery_reconcile_failed", failure.cause, agentId));
    yield* this.#boot.reconcileUnresolvedDeliveries().pipe(Effect.catch(reportFailure));
    yield* this.channels.settleAgentDeliveries(agentId).pipe(Effect.catch(reportFailure));
  });

  readonly #settleChannelsOfLostProvider = Effect.fn("AgentService.settleChannelsOfLostProvider")(function* (
    this: AgentService,
    provider: AgentProvider,
  ) {
    for (const agent of this.#store.list())
      if (agent.provider === provider && !this.#providers.runsOnOwnProcess(agent))
        yield* this.channels.settleAgentDeliveries(agent.id);
  });

  readonly #recoverOrphanedDeliveries = Effect.fn("AgentService.recoverOrphanedDeliveries")(function* (
    this: AgentService,
    lane: DeliveryLane,
  ) {
    if (this.#mayRecoverOrphanedDeliveries(lane)) yield* this.#recoverLane(lane);
  });

  readonly #recoverLane = Effect.fn("AgentService.recoverLane")(function* (this: AgentService, lane: DeliveryLane) {
    const { agentId, laneId } = lane;
    logger.warn("A message that no provider runs held the agent's queue. OpenBot settles it again.", {
      agentId,
      ...(laneId === null ? {} : { lane: laneId }),
    });
    const reportFailure = (failure: { readonly cause: unknown }) =>
      Effect.sync(() => this.#emitError("delivery_reconcile_failed", failure.cause, agentId));
    yield* this.#boot.reconcileUnresolvedDeliveries({ lane }).pipe(Effect.catch(reportFailure));
    if (this.#boot.hasUnfinishedRecovery(lane)) return;
    if (laneId !== null) yield* this.channels.settleAgentDeliveries(agentId).pipe(Effect.catch(reportFailure));
    this.#drain.scheduleDrain(agentId);
  });

  #retryRecovery(lane: DeliveryLane): void {
    const key = `${lane.agentId}\u0000${lane.laneId ?? ""}`;
    if (this.#recoveryRetries.has(key) || this.#scope.state._tag === "Closed") return;
    this.#recoveryRetries.add(key);
    const retry = Effect.gen({ self: this }, function* () {
      let waitMs = TURN_END_FIRST_RETRY_MS;
      while (true) {
        yield* Effect.sleep(waitMs);
        if (this.#stopping || !this.#boot.hasUnfinishedRecovery(lane)) return;
        yield* this.#recoverLane(lane);
        waitMs = Math.min(waitMs * 2, TURN_END_LONGEST_RETRY_MS);
      }
    });
    Effect.runFork(
      retry.pipe(
        Effect.ensuring(Effect.sync(() => this.#recoveryRetries.delete(key))),
        Effect.forkIn(this.#scope, { startImmediately: true }),
      ),
    );
  }

  readonly #settleStaleTurn = Effect.fn("AgentService.settleStaleTurn")(function* (
    this: AgentService,
    agentId: string,
    threadId: string,
    turnId: string,
    channelLaneId: string | undefined,
  ) {
    if (!this.#turnRunsNowhere(agentId, turnId, channelLaneId)) return;
    logger.warn("A chat turn that no provider runs held the agent's queue. It ends as interrupted.", {
      agentId,
      threadId,
      turnId,
    });
    yield* this.#turn.settleOrphanedTurn(agentId, threadId, turnId, "interrupted");
  });

  readonly #applyAgentUpdate = Effect.fn("AgentService.updateAgent")(function* (
    this: AgentService,
    input: AgentUpdate,
    initiatingAgentId?: string,
    move: ModelMove | null = null,
    queueWhileBusy = false,
    returnWhenListed: AgentUsageLimitReturn | null = null,
    modelChosen = false,
    continuesStartedWork = false,
  ) {
    const returning = move === "return" || move === "trial-return" || move === "reserve-return";
    const lowUsage = move === "low-usage";
    const failingOver = move === "provider-error";
    const steppingUp = isHigherBackupMove(move);
    const idleRefusal = (previous: AgentSummary) => {
      const hasPendingWork = this.#deliveryBlocksProviderChange(input.agentId, move);
      const activeTurn =
        this.#conversation.anyWorkingSnapshot(input.agentId)?.activeTurnId ??
        (previous.threadId ? this.#store.database.readActiveTurnId(input.agentId, previous.threadId) : null);
      if (this.#conversation.workingTaskSnapshots(input.agentId).length > 0)
        return sourceText("error.agent.waitForTasksBeforeProviderChange");
      if (hasPendingWork || activeTurn) return sourceText("error.agent.waitBeforeProviderChange");
      return null;
    };
    const requireIdle = (previous: AgentSummary) => {
      const refusal = idleRefusal(previous);
      if (refusal !== null) throw new AgentSettingsRefused(refusal);
    };
    if (input.provider !== undefined || input.model !== undefined || input.providerAccountId !== undefined)
      yield* this.#settleStaleTaskTurns(input.agentId);
    const { previous, requestedModel, requestedProvider, previousAccount, requestedAccount, poolAccount } =
      yield* lifecycleStep("validate agent update", () => {
        this.#conversation.requireKnownAgent(input.agentId);
        const previous = this.#store.get(input.agentId);
        const modelProvider = input.provider ?? previous?.provider;
        const accountModel = (accountId: string | undefined) =>
          modelProvider
            ? this.#providers.accountModels(modelProvider, accountId).find((model) => model.id === input.model)
            : undefined;
        const listedModel = input.model
          ? (this.#endpoints
              .available()
              .find((model) => model.id === input.model && (!modelProvider || model.provider === modelProvider)) ??
            accountModel(
              input.providerAccountId !== undefined
                ? (input.providerAccountId ?? undefined)
                : previous?.providerAccountId,
            ))
          : undefined;
        const poolAccount =
          input.model && !listedModel && !input.providerAccountId && modelProvider
            ? this.#poolAccountForModel(
                modelProvider,
                input.model,
                input.providerAccountId === undefined && previous && previous.provider === modelProvider
                  ? previous.providerAccountId
                  : undefined,
                input.agentId,
              )
            : undefined;
        const requestedModel = listedModel ?? (poolAccount === undefined ? undefined : accountModel(poolAccount));
        if (input.model && !requestedModel) {
          throw modelUnavailableError(
            input.model,
            modelProvider,
            this.#endpoints.available(),
            this.#providers.status().providers ?? [],
          );
        }
        const requestedProvider = input.provider ?? requestedModel?.provider ?? previous?.provider;
        if (input.provider && requestedModel && requestedModel.provider !== input.provider) {
          throw new AgentSettingsRefused(sourceText("error.agent.modelProviderMismatch"));
        }
        const confinedProvider = requestedProvider ?? previous?.provider;
        const providerMove =
          (move === null || move === "next-turn" || move === "pool") &&
          previous !== undefined &&
          confinedProvider !== previous.provider;
        if (
          (input.access ?? (providerMove ? previous?.access : undefined)) === "workspace" &&
          confinedProvider !== undefined &&
          workspaceOnlyUnavailable(confinedProvider)
        ) {
          throw new AgentSettingsRefused(workspaceOnlyRefusedText(previous?.provider ?? confinedProvider));
        }
        const queuedProvider =
          input.provider === undefined && input.model === undefined ? previous?.pendingRuntime?.provider : undefined;
        if (input.access === "workspace" && queuedProvider !== undefined && workspaceOnlyUnavailable(queuedProvider)) {
          throw new AgentSettingsRefused(workspaceOnlyRefusedText(previous?.provider ?? queuedProvider));
        }
        if (requestedProvider && previous && requestedProvider !== previous.provider) {
          if (!input.model || !input.provider) {
            throw new Error("Changing provider requires an atomic provider and model selection.");
          }
          if (!queueWhileBusy) requireIdle(previous);
        }
        const previousAccount = previous ? agentProviderAccount(previous) : null;
        const requestedAccount =
          input.providerAccountId !== undefined || poolAccount !== undefined
            ? agentProviderAccount({ providerAccountId: input.providerAccountId ?? poolAccount })
            : previous && requestedProvider !== previous.provider
              ? null
              : previousAccount;
        if (
          requestedAccount &&
          input.providerAccountId !== undefined &&
          (!requestedProvider || !this.#providers.hasProviderAccount(requestedProvider, requestedAccount))
        )
          throw new AgentSettingsRefused(
            sourceText("error.provider.accountNotFound", {
              provider: requestedProvider ? agentProviderName(requestedProvider) : "",
            }),
          );
        if (previous && requestedAccount !== previousAccount && !queueWhileBusy) requireIdle(previous);
        return { previous, requestedModel, requestedProvider, previousAccount, requestedAccount, poolAccount };
      });
    const nextChoice: AgentModelChoice | undefined =
      previous && requestedProvider
        ? {
            provider: requestedProvider,
            model: requestedModel?.id ?? previous.model,
            ...(requestedAccount ? { providerAccountId: requestedAccount } : {}),
          }
        : undefined;
    const accountChanged = Boolean(previous && requestedAccount !== previousAccount);
    const providerChanged = previous && nextChoice ? requiresHandover(previous, nextChoice, accountChanged) : false;
    const runtimeFields = [input.provider, input.model, input.reasoningEffort, input.providerAccountId].some(
      (value) => value !== undefined,
    );
    const queueable = queueWhileBusy && previous !== undefined;
    const runtimeOnly = Object.keys(input).every((key) => RUNTIME_UPDATE_KEYS.has(key));
    const providerBound = Object.keys(input).some((key) => PROVIDER_BOUND_UPDATE_KEYS.has(key));
    const keepsUserChoice =
      modelChosen &&
      initiatingAgentId === undefined &&
      previous &&
      !previous.pendingRuntime &&
      nextChoice &&
      sameAgentModelChoice(agentModelChoice(previous), nextChoice);
    const pinnedAccountId = keepsUserChoice
      ? undefined
      : poolAccount !== undefined && move === null
        ? null
        : this.#accountPin(input, move, initiatingAgentId, nextChoice);
    const pin = pinnedAccountId === undefined ? {} : { pinnedAccountId };
    const queue = (pendingRuntime: AgentPendingRuntime, pinUpdate: typeof pin = pin) =>
      this.#store.updateAgent({ agentId: input.agentId, pendingRuntime, ...pinUpdate }, initiatingAgentId).pipe(
        Effect.tap(() =>
          Effect.sync(() => {
            this.#emit({ type: "agents-changed", agents: this.listAgents() });
            this.#drain.scheduleDrain(input.agentId);
          }),
        ),
      );
    const effortOwner =
      previous?.pendingRuntime ?? (previous ? { provider: previous.provider, model: previous.model } : null);
    const queuedEffort = (effort: AgentReasoningEffort, model = requestedModel) => {
      if (!model) return effort;
      const ownModel = model.provider === effortOwner?.provider && model.id === effortOwner.model;
      const kept = ownModel ? keepsReasoningEffort(model, effort) : model.supportedReasoningEfforts.includes(effort);
      return kept ? effort : model.defaultReasoningEffort;
    };
    const queuesWhenBusy = queueable && !providerBound && runtimeFields && providerChanged;
    const applyOtherFields: Effect.Effect<void, AgentLifecycleFailed> = runtimeOnly
      ? Effect.void
      : this.#applyFieldsNow(input, initiatingAgentId).pipe(Effect.asVoid);
    const queueChoice = (choice: AgentModelChoice, current: AgentSummary) =>
      applyOtherFields.pipe(
        Effect.andThen(() => {
          if (input.leaveUsageLimit) this.#queuedLimitLeaves.add(input.agentId);
          return queue({
            ...choice,
            reasoningEffort: queuedEffort(
              input.reasoningEffort ?? current.pendingRuntime?.reasoningEffort ?? current.reasoningEffort,
            ),
            ...(input.leaveUsageLimit ? { leaveUsageLimit: true } : {}),
          });
        }),
      );
    const mayStartLater = queueable && modelChosen;
    const queued = previous?.pendingRuntime;
    if (
      queueable &&
      !input.leaveUsageLimit &&
      previous &&
      queued &&
      runtimeFields &&
      input.providerAccountId === undefined &&
      (input.provider === undefined || input.provider === queued.provider) &&
      (!requestedModel || requestedModel.provider === queued.provider) &&
      (!providerBound || queued.provider === previous.provider)
    ) {
      const queuedModels = this.agentModels(queued);
      const listedOnQueuedAccount = queuedModels.find(
        (model) => model.provider === queued.provider && model.id === (requestedModel?.id ?? queued.model),
      );
      const poolServesModel = !queued.providerAccountId && this.#pooled(queued) && poolAccount !== undefined;
      const queuedModel = listedOnQueuedAccount ?? (poolServesModel ? requestedModel : undefined);
      if (requestedModel && !queuedModel)
        yield* lifecycleStep("validate agent update", () => {
          throw modelUnavailableError(
            requestedModel.id,
            queued.provider,
            queuedModels,
            this.#providers.status().providers ?? [],
          );
        });
      if (input.provider || input.model) yield* this.#prepareQueuedProvider(queued.provider, true, mayStartLater);
      yield* applyOtherFields;
      return yield* queue(
        {
          ...queued,
          ...(requestedModel ? { model: requestedModel.id, leaveUsageLimit: undefined } : {}),
          reasoningEffort: queuedEffort(input.reasoningEffort ?? queued.reasoningEffort, queuedModel),
        },
        queuedModel === listedOnQueuedAccount ? {} : pin,
      );
    }
    const waitsForUserMove = queuesWhenBusy && previous ? yield* this.#modelMoveWaits(previous.id, "next-turn") : false;
    if (queuesWhenBusy && previous && nextChoice && (idleRefusal(previous) || waitsForUserMove)) {
      yield* this.#prepareQueuedProvider(nextChoice.provider, Boolean(input.provider || input.model), mayStartLater);
      return yield* queueChoice(nextChoice, previous);
    }
    const wasHeld = !this.#usageLimits.mayDrain(input.agentId);
    const captures: Array<readonly [ProviderSession, string]> = [];
    if (providerChanged && nextChoice && previous) {
      yield* this.#ensureSwitchProvider(nextChoice.provider, mayStartLater);
      const sessions = yield* lifecycleStep("read provider sessions", () =>
        this.#handedOverThreads(previous).flatMap((threadId) => this.#store.database.listProviderSessions(threadId)),
      );
      for (const session of sessions.filter((one) => one.state === "active")) {
        const steps = yield* this.#threads.readWorkSteps(session);
        if (steps !== null) captures.push([session, steps]);
      }
      if (queuesWhenBusy && idleRefusal(previous)) return yield* queueChoice(nextChoice, previous);
      yield* lifecycleStep("validate agent update", () => requireIdle(previous));
    }
    if (requestedProvider && (input.provider || input.model))
      yield* lifecycleStep("check provider switch", () => this.#providers.requireProviderOn(requestedProvider));
    const previousChoice = previous ? agentModelChoice(previous) : undefined;
    const moved = previousChoice && nextChoice && !sameAgentModelChoice(previousChoice, nextChoice);
    const leaving = Boolean(
      moved && input.leaveUsageLimit && (wasHeld || failingOver || lowUsage || move === "next-turn"),
    );
    const unlicensed =
      failingOver && previousChoice !== undefined && this.#usageLimits.isUnlicensed(usageLimitOf(previousChoice));
    const accountDisabled =
      failingOver && previousChoice !== undefined && this.#usageLimits.isAccountDisabled(usageLimitOf(previousChoice));
    const leavesBackupWait = !failingOver && this.#usageLimits.waitsForBackup(input.agentId);
    const spentBalance =
      previousChoice !== undefined &&
      ((failingOver && this.#usageLimits.isSpent(usageLimitOf(previousChoice))) ||
        (leavesBackupWait && this.#usageLimits.isSavedKeySpent(usageLimitOf(previousChoice))));
    const noAnswer =
      failingOver &&
      previousChoice !== undefined &&
      this.#usageLimits.endedWithNoAnswer(usageLimitOf(previousChoice), input.agentId);
    const providerErrorSwitch =
      failingOver &&
      (spentBalance ||
        unlicensed ||
        !(
          previousChoice !== undefined &&
          this.#usageLimits.isUsageLimitFailure(usageLimitOf(previousChoice), input.agentId)
        ));
    const keptReturn =
      previous?.usageLimitReturn &&
      !this.#returnIsGone(previous.usageLimitReturn, input.agentId) &&
      !this.#usageLimits.isAccountDisabled(usageLimitOf(previous.usageLimitReturn))
        ? previous.usageLimitReturn
        : undefined;
    const returnTo =
      leaving && previous && previousChoice
        ? (keptReturn ??
          (spentBalance || unlicensed
            ? null
            : {
                ...previousChoice,
                reasoningEffort: previous.reasoningEffort,
                ...(providerErrorSwitch ? { cause: "provider-error" as const } : {}),
                ...(leavesBackupWait ? { cause: BACKUP_WAIT_RETURN_CAUSE } : {}),
                ...(lowUsage ? { cause: LOW_USAGE_RETURN_CAUSE } : {}),
                ...(previous.fastMode ? { fastMode: true } : {}),
                ...(previous.fastMode && previous.ultrafast ? { ultrafast: true } : {}),
              }))
        : move === "pool" || steppingUp
          ? previous?.usageLimitReturn
          : returnWhenListed
            ? (previous?.usageLimitReturn ?? returnWhenListed)
            : undefined;
    const usageLimitReturn =
      returning || (returnTo && nextChoice && sameAgentModelChoice(returnTo, nextChoice))
        ? null
        : returnTo !== undefined || moved || input.leaveUsageLimit
          ? returnTo
          : modelChosen && previous?.usageLimitReturn
            ? null
            : this.#returnWithChosenSettings(previous, input);
    const agent = yield* this.#store.updateAgent(
      {
        ...input,
        ...(requestedModel && !input.provider ? { provider: requestedModel.provider } : {}),
        ...(previous && (accountChanged || input.providerAccountId !== undefined)
          ? { providerAccountId: requestedAccount }
          : {}),
        ...(usageLimitReturn !== undefined ? { usageLimitReturn } : {}),
        ...(runtimeFields && (queueWhileBusy || providerChanged) ? { pendingRuntime: null } : {}),
        ...pin,
      },
      initiatingAgentId,
    );
    if (previous && !sameAgentBrowserProfile(agentBrowserProfile(previous), agentBrowserProfile(agent)))
      yield* this.#removal.closeBrowserTabs(agent, "settings");
    this.#forgetFailureOfLeftModel(previousChoice, agent);
    if (moved && (leaving || returning || steppingUp))
      this.#appendModelSwitchMarker(
        agent,
        leaving
          ? providerErrorSwitch || leavesBackupWait
            ? "provider-error"
            : lowUsage
              ? "low-usage"
              : "usage-limit"
          : isHigherBackupMove(move)
            ? HIGHER_BACKUP_NOTES[move]
            : move === "reserve-return"
              ? "no-backup-ready"
              : returnsAfterProviderError(previous?.usageLimitReturn?.cause)
                ? "provider-error-ended"
                : previous?.usageLimitReturn?.cause === MODEL_REMOVED_RETURN_CAUSE
                  ? "model-listed-again"
                  : previous?.usageLimitReturn?.cause === LOW_USAGE_RETURN_CAUSE
                    ? "low-usage-ended"
                    : move === "trial-return"
                      ? "usage-limit-trial"
                      : "usage-limit-ended",
        previousChoice,
        !leaving
          ? null
          : spentBalance
            ? "spent"
            : accountDisabled
              ? "account-disabled"
              : unlicensed
                ? "unlicensed"
                : noAnswer
                  ? "no-answer"
                  : null,
        leaving && (failingOver || leavesBackupWait),
        leaving && continuesStartedWork,
      );
    const profileChanged = standingProfileChanged(previous, agent, this.#store.agentDefaults());
    const activeSession = this.#store.activeProviderSession(agent.id);
    if (providerChanged || previous?.model !== agent.model || previous?.reasoningEffort !== agent.reasoningEffort)
      this.#compaction.dropPreparedCompactions(agent.id);
    if (previous && previous.compactChatsAt !== agent.compactChatsAt) this.#compaction.compactionSizeChanged();
    if (previousChoice && !sameAgentModelChoice(previousChoice, agentModelChoice(agent)))
      this.#routines.resumeFixed(agent.id);
    if (previous && providerChanged) {
      const leftOut = move === "pool" && this.#onLeftOutAccount(previous);
      const ended = this.#handedOverThreads(previous).flatMap((threadId) => this.#threads.deactivateSessions(threadId));
      for (const [session, steps] of captures) yield* this.#threads.saveWorkSteps(session, steps);
      yield* this.#moveBackgroundWork(agent.id, ended, leftOut ? "accountLeftOut" : "agentMoved");
      yield* this.#threads.endSessions(ended);
      yield* this.#providers.releaseAgentProcess(previous);
    } else if (input.model || input.reasoningEffort) {
      if (activeSession && !this.#conversation.workingSnapshot(agent.id)?.activeTurnId)
        this.#store.database.updateProviderSessionConfig(
          activeSession.id,
          activeSession.threadId,
          agent.model,
          agent.reasoningEffort,
        );
      yield* this.#changeModelOfOpenSessions(agent, this.#handedOverThreads(agent));
    }
    if (previous?.pendingRuntime && !agent.pendingRuntime) this.#drain.scheduleDrain(agent.id);
    if (profileChanged) this.#conversation.unloadAgentThreads(agent.id);
    if (previous && agentComputerUseEnabled(previous) && !agentComputerUseEnabled(agent))
      yield* this.#stopComputerUse(agent.id).pipe(Effect.forkIn(this.#scope));
    if (previous && workspaceAccessEnforced(previous) && !workspaceAccessEnforced(agent))
      this.#attention.answerGrantedRequests();
    this.#announceProfile(agent, previous);
    if (
      providerChanged ||
      (previous &&
        agentTaskLimit(previous, this.#defaultTaskLimit()) !== agentTaskLimit(agent, this.#defaultTaskLimit()))
    ) {
      this.#tasks.changed(agent.id);
      this.#drain.scheduleDrain(agent.id);
    }
    const isHeld = !this.#usageLimits.mayDrain(agent.id);
    const heldAccessChanged =
      isHeld && previous !== undefined && workspaceAccessEnforced(previous) !== workspaceAccessEnforced(agent);
    if (providerChanged || wasHeld !== isHeld || heldAccessChanged) this.#emitRuntimeSnapshot();
    if (wasHeld && !isHeld) {
      this.#drain.scheduleDrain(agent.id);
      yield* this.channels
        .wake()
        .pipe(
          Effect.catch((failure) =>
            Effect.sync(() => this.#emitError("usage_limit_release_failed", failure.cause, agent.id)),
          ),
        );
    } else if (!wasHeld && isHeld) {
      yield* this.#settleHeldQueues([agent.id]).pipe(
        Effect.catch((failure) =>
          Effect.sync(() => this.#emitError("usage_limit_hold_failed", failure.cause, agent.id)),
        ),
        Effect.forkIn(this.#scope),
      );
    } else if (providerChanged && !isHeld) {
      this.#drain.scheduleDrain(agent.id);
    } else if (input.backupModels !== undefined && (isHeld || this.#drain.waitsForMissingSignIn(agent.id))) {
      this.#drain.scheduleDrain(agent.id);
      this.#emitRuntimeSnapshot();
    }
    return agent;
  }, Effect.uninterruptible);

  #usageLimitMove(
    agentId: string,
    returnOnly = false,
  ): { input: UpdateAgentInput; move: ModelMove | null; continuesStartedWork?: boolean } | null {
    const agent = this.#store.get(agentId);
    if (!agent) return null;
    const offline = this.#waitsForConnection(agentModelChoice(agent), agentId);
    const pooled =
      returnOnly ||
      offline ||
      this.#runsTurn(agentId) ||
      this.#mailbox.hasStartedDelivery(agentId) ||
      !(this.#hasWaitingWork(agentId) || this.#leavesOutAccountWithWork(agent))
        ? null
        : (this.#poolMove(agent) ?? this.#builderAccountMove(agent));
    if (pooled)
      return {
        input: {
          agentId,
          provider: pooled.provider,
          model: pooled.model,
          providerAccountId: pooled.providerAccountId ?? null,
        },
        move: "pool",
      };
    if (!agent.usageLimitReturn && !agent.backupModels) return null;
    if (this.#runsTurn(agentId) || this.#mailbox.hasStartedDelivery(agentId)) return null;
    this.#lowUsage.refresh(agent);
    const move = (choice: AgentBackupModelChoice, reasoningEffort = agent.reasoningEffort) =>
      this.#moveInput(agentId, choice, reasoningEffort);
    const returnTo = agent.usageLimitReturn && this.#returnTarget(agent.usageLimitReturn, agentId);
    const usageLeft = returnTo ? this.#lowUsage.left(agent, returnTo) : "enough";
    const keepsReserve =
      (usageLeft === "low" || usageLeft === "reading") &&
      (this.#usageLimitReady(agentModelChoice(agent), agentId) ||
        (!returnOnly && this.#readyBackup(agent) !== undefined));
    const check =
      returnTo && !keepsReserve && this.#usageLimitReady(returnTo, agentId)
        ? this.#returnCheck(returnTo, usageLeft)
        : "wait";
    if (returnTo && check !== "wait")
      return {
        input: {
          ...move(returnTo, returnTo.reasoningEffort),
          ...(returnTo.fastMode ? { fastMode: true } : {}),
          ...(returnTo.fastMode && returnTo.ultrafast ? { ultrafast: true } : {}),
        },
        move:
          returnTo.cause === LOW_USAGE_RETURN_CAUSE && usageLeft === "low"
            ? "reserve-return"
            : check === "trial"
              ? "trial-return"
              : "return",
      };
    if (returnOnly) return null;
    const limited = !this.#usageLimits.mayDrain(agentId);
    if (limited && this.#usageLimits.mayTry(agentId) && this.#modelChoiceReady(agentModelChoice(agent))) return null;
    const signedOut = this.#drain.waitsForMissingSignIn(agentId);
    if (offline && !this.#offlineBackup(agent)) return null;
    const failed = !limited && (signedOut || offline || this.#usageLimits.passesOver(agentId));
    if (!this.#hasWaitingWork(agentId)) return null;
    if (!limited && !failed) return this.#lowUsageMove(agent) ?? this.#higherBackupMove(agent);
    const next = this.#usageLimitBackup(agentId, !signedOut && this.#queuedContinuation(agentId));
    return next
      ? {
          input: { ...move(next, backupEffort(agent, next)), leaveUsageLimit: true },
          move: failed ? "provider-error" : null,
          continuesStartedWork: agent.backupModels?.automatic === false,
        }
      : null;
  }

  #returnIsGone(returnTo: AgentUsageLimitReturn, agentId: string): boolean {
    return (
      (returnTo.cause === MODEL_REMOVED_RETURN_CAUSE && !this.#modelChoiceReady(returnTo)) ||
      this.#usageLimits.isRemoved(usageLimitOf(this.#returnTarget(returnTo, agentId)), agentId)
    );
  }

  #returnCheck(returnTo: AgentUsageLimitReturn, usageLeft: UsageLeft): ReturnCheck {
    return returnTo.cause === MODEL_REMOVED_RETURN_CAUSE ||
      returnTo.cause === "provider-error" ||
      (returnTo.cause === LOW_USAGE_RETURN_CAUSE && usageLeft !== "unknown")
      ? "confirmed"
      : this.#usageLimits.returnCheck(usageLimitOf(returnTo));
  }

  #lowReturn(agent: AgentSummary): AgentUsageLimitReturn | undefined {
    const returnTo = agent.usageLimitReturn;
    if (!returnTo || returnTo.cause === LOW_USAGE_RETURN_CAUSE) return returnTo;
    const usageLeft = this.#lowUsage.left(agent, returnTo);
    return usageLeft === "low" || usageLeft === "reading" ? returnTo : undefined;
  }

  #lowUsageMove(agent: AgentSummary): { input: UpdateAgentInput; move: ModelMove } | null {
    if (agent.usageLimitReturn || !this.#lowUsage.leaves(agent, agentModelChoice(agent))) return null;
    const next = this.#readyBackup(agent, false, agentModelChoice(agent));
    return next
      ? {
          input: { ...this.#moveInput(agent.id, next, backupEffort(agent, next)), leaveUsageLimit: true },
          move: "low-usage",
        }
      : null;
  }

  #usageAccounts(agent: AgentSummary, choice: AgentModelChoice): AgentModelChoice[] {
    const members = this.#pooled(choice) ? this.#readyPoolMembers(choice.provider, choice.model, agent.id) : [];
    const accounts = members.map(({ accountId }) => ({
      provider: choice.provider,
      model: choice.model,
      providerAccountId: accountId,
    }));
    return accounts.length === 0 || this.#keepsPinnedAccount(agent, choice) ? [...accounts, choice] : accounts;
  }

  #sharesUsageAccounts(left: AgentModelChoice, right: AgentModelChoice): boolean {
    return (
      sameAgentModelChoice(left, right) ||
      (left.provider === right.provider && left.model === right.model && this.#pooled(left) && this.#pooled(right))
    );
  }

  #higherBackupMove(agent: AgentSummary): { input: UpdateAgentInput; move: ModelMove } | null {
    if (!agent.usageLimitReturn || !agent.backupModels?.automatic) return null;
    const { order } = agent.backupModels;
    const lowModel = this.#lowReturn(agent);
    const current = agentModelChoice(agent);
    const position = order.findIndex((choice) => this.#sharesUsageAccounts(choice, current));
    for (const choice of order.slice(0, Math.max(0, position))) {
      if (lowModel && this.#sharesUsageAccounts(choice, lowModel)) continue;
      if (workspaceAccessEnforced(agent) && workspaceOnlyUnavailable(choice.provider)) continue;
      const reasoningEffort = backupEffort(agent, choice);
      for (const target of this.#higherBackupTargets({ ...choice, reasoningEffort }, agent.id)) {
        if (!this.#usageLimitReady(target, agent.id)) continue;
        if (this.#turn.knownOffline(agent.id) && !mayWorkOffline(this.#credentials, target)) continue;
        const check = this.#usageLimits.higherBackupCheck(agent.id, usageLimitOf(target));
        if (check === "wait") continue;
        return {
          input: this.#moveInput(agent.id, { ...target, reasoningEffort: choice.reasoningEffort }, reasoningEffort),
          move: HIGHER_BACKUP_MOVES[check],
        };
      }
    }
    return null;
  }

  #higherBackupTargets(choice: AgentUsageLimitReturn, agentId: string): AgentModelChoice[] {
    const { provider, model } = choice;
    const preferred = this.#returnTarget(choice, agentId);
    if (!this.#pooled(choice)) return [preferred];
    const members = this.#readyPoolMembers(provider, model, agentId).map(({ accountId }) => ({
      provider,
      model,
      ...(accountId === DEFAULT_PROVIDER_ACCOUNT_ID ? {} : { providerAccountId: accountId }),
    }));
    return [preferred, ...members];
  }

  #returnWithChosenSettings(
    agent: AgentSummary | undefined,
    { reasoningEffort: effort, fastMode, ultrafast }: Pick<AgentUpdate, "reasoningEffort" | "fastMode" | "ultrafast">,
  ): AgentUsageLimitReturn | undefined {
    const returnTo = agent?.usageLimitReturn;
    if (!returnTo) return undefined;
    const withEffort = this.#returnWithChosenEffort(returnTo, agent.reasoningEffort, effort);
    if (fastMode === undefined) return withEffort;
    const { fastMode: _savedFastMode, ultrafast: _savedUltrafast, ...choice } = withEffort ?? returnTo;
    return {
      ...choice,
      ...(fastMode ? { fastMode: true } : {}),
      ...(fastMode && ultrafast ? { ultrafast: true } : {}),
    };
  }

  #returnWithChosenEffort(
    returnTo: AgentUsageLimitReturn,
    currentEffort: AgentReasoningEffort,
    effort: AgentReasoningEffort | undefined,
  ): AgentUsageLimitReturn | undefined {
    if (effort === undefined || effort === currentEffort) return undefined;
    const model = this.agentModels(returnTo).find(
      (option) => option.provider === returnTo.provider && option.id === returnTo.model,
    );
    if (model && !keepsReasoningEffort(model, effort)) return undefined;
    return { ...returnTo, reasoningEffort: effort };
  }

  #returnTarget(returnTo: AgentUsageLimitReturn, agentId: string, openOnly = true): AgentUsageLimitReturn {
    if (this.#usageLimitReady(returnTo, agentId) || !this.#pooled(returnTo)) return returnTo;
    this.#readUsageWhenStale(returnTo.provider);
    const pick = this.#poolPick(returnTo.provider, returnTo.model, null, openOnly, null, agentId);
    if (pick === null) return returnTo;
    const { providerAccountId: _savedAccount, ...choice } = returnTo;
    return pick === DEFAULT_PROVIDER_ACCOUNT_ID ? choice : { ...choice, providerAccountId: pick };
  }

  #hasWaitingWork(agentId: string): boolean {
    return (
      Boolean(this.#mailbox.nextQueued(agentId)) ||
      [...this.#mailbox.queuedTaskIds(agentId), ...this.#mailbox.sideLanes(agentId, true)].some((laneId) =>
        this.#mailbox.nextQueued(agentId, laneId),
      ) ||
      this.channels.ownsWaitingWork(agentId)
    );
  }

  #waitsOnAccount(agent: AgentSummary, { provider, accountId }: UsageLimitKey): boolean {
    const run = runAccountOf(agent);
    return run.provider === provider && run.accountId === accountId && this.#hasWaitingWork(agent.id);
  }

  #poolMove(agent: AgentSummary): AgentModelChoice | null {
    const choice = agentModelChoice(agent);
    if (!this.#movesInPool(agent)) return null;
    this.#readUsageWhenStale(choice.provider);
    const current = choice.providerAccountId ?? DEFAULT_PROVIDER_ACCOUNT_ID;
    const pick = this.#poolPick(choice.provider, choice.model, current, false, agent.id);
    if (
      pick !== null &&
      this.#providers.poolStrategy(choice.provider) === "fillFirst" &&
      this.#readyPoolMembers(choice.provider, choice.model, agent.id).length ===
        this.#readyPoolMembers(choice.provider, choice.model, null).length
    )
      this.#providers.setPoolInUse(choice.provider, pick);
    if (pick === null || pick === current) return null;
    return {
      provider: choice.provider,
      model: choice.model,
      ...(pick === DEFAULT_PROVIDER_ACCOUNT_ID ? {} : { providerAccountId: pick }),
    };
  }

  #builderAccountMove(agent: AgentSummary): AgentModelChoice | null {
    const current = agentModelChoice(agent);
    const { provider, model } = current;
    if (
      !isWorkflowBuilderAgentId(agent.id) ||
      agent.pendingRuntime ||
      !poolsProviderAccounts(provider) ||
      this.#providers.accountPool(provider) !== null ||
      this.#builderKeepsAccount(current)
    )
      return null;
    const ready = this.#providers
      .readyPlanAccounts(provider)
      .filter((accountId) =>
        (accountId === DEFAULT_PROVIDER_ACCOUNT_ID
          ? this.#endpoints.available()
          : this.#providers.accountModels(provider, accountId)
        ).some((option) => option.provider === provider && option.id === model),
      )
      .map(
        (accountId): AgentModelChoice => ({
          provider,
          model,
          ...(accountId === DEFAULT_PROVIDER_ACCOUNT_ID ? {} : { providerAccountId: accountId }),
        }),
      )
      .filter((choice) => this.#usageLimitReady(choice, agent.id));
    const first = ready.find((choice) => !choice.providerAccountId);
    if (first) return current.providerAccountId ? first : null;
    if (ready.some((choice) => sameAgentModelChoice(choice, current))) return null;
    if (ready[0]) return ready[0];
    return this.#addedAccount(current)?.state === "signed-out" && this.#providers.ownSignedOut(provider)
      ? { provider, model }
      : null;
  }

  #addedAccount({ provider, providerAccountId }: AgentModelChoice) {
    if (!providerAccountId) return undefined;
    return this.getStatus()
      .providers?.find((row) => row.id === provider)
      ?.accounts?.find((account) => account.id === providerAccountId);
  }

  #builderKeepsAccount(choice: AgentModelChoice): boolean {
    const { provider, providerAccountId } = choice;
    if (!providerAccountId) return !this.#providers.ownSignedOut(provider);
    if (provider === "claude" && providerAccountId === CLAUDE_API_KEY_ACCOUNT_ID) return true;
    const account = this.#addedAccount(choice);
    return account?.usesApiKey === true || account?.state === "checking" || account?.state === "connecting";
  }

  #builderClaudeKeyText(agent: AgentSummary): string | null {
    return isWorkflowBuilderAgentId(agent.id) &&
      agentModelChoice(agent).provider === "claude" &&
      this.#providers.readyPlanAccounts("claude").length === 0 &&
      this.#providers.accountReady("claude", CLAUDE_API_KEY_ACCOUNT_ID)
      ? sourceText("error.provider.workflowChatClaudeKey")
      : null;
  }

  #modelMoveWaits(agentId: string, move: ModelMove): Effect.Effect<boolean> {
    const agent = this.#store.get(agentId);
    if (!agent || !this.#usageLimits.mayDrain(agentId) || !this.#usageLimitReady(agentModelChoice(agent), agentId))
      return Effect.succeed(false);
    if ((move === "pool" || move === "next-turn") && this.#leavesOutAccountWithWork(agent))
      return Effect.succeed(false);
    return this.#threads.runsBackgroundWorkIn(
      move === "next-turn" ? this.#threadsWithShownWork(agent) : this.#handedOverThreads(agent),
    );
  }

  #threadsWithShownWork(agent: AgentSummary): string[] {
    const shown = new Set([
      agent.threadId,
      ...this.#tasks.openTaskIds(agent.id).map((taskId) => this.#tasks.threadId(taskId)),
    ]);
    return this.#handedOverThreads(agent).filter((threadId) => shown.has(threadId));
  }

  #onLeftOutAccount(agent: AgentSummary): boolean {
    const { provider, providerAccountId } = agentModelChoice(agent);
    const leftOut = this.#providers.accountPool(provider)?.leftOut ?? [];
    return leftOut.includes(providerAccountId ?? DEFAULT_PROVIDER_ACCOUNT_ID) && this.#movesInPool(agent);
  }

  #leavesOutAccountWithWork(agent: AgentSummary): boolean {
    return (
      this.#onLeftOutAccount(agent) &&
      this.#handedOverThreads(agent)
        .flatMap((threadId) => this.#store.database.listProviderSessions(threadId))
        .some((session) => session.state === "active" && this.#unfinishedWork(session, "accountLeftOut").length > 0)
    );
  }

  #unfinishedWork({ externalSessionId }: ProviderSession, cause: BackgroundMoveCause): UnfinishedBackgroundWork[] {
    const client = this.#conversation.openClientFor(externalSessionId);
    return client?.unfinishedBackgroundWork?.(externalSessionId, cause) ?? [];
  }

  readonly #moveBackgroundWork = Effect.fn("AgentService.moveBackgroundWork")(function* (
    this: AgentService,
    agentId: string,
    sessions: readonly ProviderSession[],
    cause: BackgroundMoveCause,
  ) {
    for (const session of sessions) {
      const work = this.#unfinishedWork(session, cause);
      const taskId = this.#tasks.taskForThread(session.threadId);
      if (work.length === 0 || (taskId && this.#tasks.threadId(taskId) === null)) continue;
      const continues = yield* this.#turn.moveBackgroundWork(agentId, session.externalSessionId, work).pipe(
        Effect.catch((failure) =>
          Effect.sync(() => {
            logger.warn("An agent moved, but its stopped background work could not continue.", {
              agentId,
              error: failure.cause,
            });
            return false;
          }),
        ),
      );
      if (taskId && !continues) this.#tasks.backgroundWorkStopped(taskId);
    }
  });

  #handedOverThreads(agent: AgentSummary): string[] {
    return [
      ...(agent.threadId ? [agent.threadId] : []),
      ...this.#tasks.threadIdsForAgent(agent.id).filter((threadId) => {
        const lane = this.#laneOfThread(threadId);
        return !lane?.models.runsOwnModel(agent, lane.key);
      }),
      ...this.channels.store.contextThreadsForAgent(agent.id),
    ];
  }

  readonly #changeModelOfOpenSessions = Effect.fn("AgentService.changeModelOfOpenSessions")(function* (
    this: AgentService,
    agent: AgentSummary,
    threadIds: readonly string[],
  ) {
    for (const threadId of threadIds) {
      const lane = this.#laneOfThread(threadId);
      const run = lane ? lane.models.runAgent(agent, lane.key) : agent;
      const session = this.#store.database.activeProviderSession(threadId, run.provider);
      if (!session) continue;
      const client = this.#conversation.openClientFor(session.externalSessionId);
      if (!client?.changeModelForNextTurn || client !== this.#providers.clientForAgent(run)) continue;
      yield* client
        .changeModelForNextTurn(session.externalSessionId, run.model, run.reasoningEffort)
        .pipe(Effect.forkIn(this.#scope));
    }
  });

  #holdUnavailableLead(lead: AgentSummary, reason: string): void {
    logger.info("Routing cannot use the lead's model, so the lead moves to its backup model.", {
      provider: lead.provider,
      model: lead.model,
      reason: this.#mcp.redact(reason),
    });
    this.#usageLimits.failed(
      lead.id,
      lead.model,
      null,
      false,
      false,
      false,
      reason,
      false,
      false,
      runAccountOf(lead),
      "provider_unavailable",
    );
  }

  #mayFailOver(agentId: string): boolean {
    return (
      this.#usageLimitBackup(agentId) !== undefined || this.#poolBackup(agentId) || this.#returnsToReserve(agentId)
    );
  }

  #laneOfTask(taskId: string | null): ModelLane | null {
    return this.#modelLane(taskId === null ? null : this.#tasks.record(taskId));
  }

  #laneOfThread(threadId: string): ModelLane | null {
    return this.#modelLane(this.#tasks.recordOfThread(threadId));
  }

  #modelLane(task: AgentThreadRecord | null): ModelLane | null {
    if (!task) return null;
    return task.routineId === null
      ? { models: this.#threadModels, key: task.threadId, threadId: task.threadId }
      : { models: this.#routineModels, key: task.routineId, threadId: task.threadId };
  }

  #laneRunAgent(agent: AgentSummary, taskId: string | null): AgentSummary {
    const unsavedModel = taskId === null ? null : this.#tasks.unsavedThreadModel(taskId);
    if (unsavedModel) return this.#threadModels.runAgentOn(agent, unsavedModel, taskId);
    const lane = this.#laneOfTask(taskId);
    return lane ? lane.models.runAgent(agent, lane.key) : agent;
  }

  #runsLanesOn(agentId: string, provider: AgentProvider): boolean {
    return (
      this.#routineModels.agentIdsOn(provider).has(agentId) || this.#threadModels.agentIdsOn(provider).has(agentId)
    );
  }

  #threadAgent(agent: AgentSummary, threadId: string | null | undefined): AgentSummary {
    if (!threadId) return agent;
    const lane =
      this.#laneOfThread(threadId) ?? this.#laneOfThread(this.#conversation.publicThreadId(agent.id, threadId));
    return lane ? lane.models.lastRunAgent(agent, lane.key, threadId) : agent;
  }

  #routineRunAccount(agent: AgentSummary, choice: AgentModelChoice): AgentModelChoice {
    const target = this.#returnTarget({ ...choice, reasoningEffort: agent.reasoningEffort }, agent.id, false);
    return {
      provider: target.provider,
      model: target.model,
      ...(target.providerAccountId === undefined ? {} : { providerAccountId: target.providerAccountId }),
    };
  }

  #routineAtLimit(agentId: string, routineId: string): boolean | null {
    const agent = this.#store.get(agentId);
    const run = agent && this.#routineModels.runAgent(agent, routineId);
    return !run || run === agent ? null : this.#usageLimits.atLimit(usageLimitOf(agentModelChoice(run)));
  }

  #routineRunsOn(agentId: string, routineId: string): RoutineRunsOn | null {
    const agent = this.#store.get(agentId);
    if (!agent) return null;
    const run = this.#routineModels.runAgent(agent, routineId);
    const choice = agentModelChoice(run);
    const { provider, model, providerAccountId } = choice;
    return {
      ...runAccountOf(run),
      choice: JSON.stringify([provider, providerAccountId ?? null, model]),
      limitEndsAt: this.#usageLimits.reachedLimit(usageLimitOf(choice), agentId)?.endsAt ?? null,
    };
  }

  #hasSignIn(provider: AgentProvider, accountId: string | null): boolean {
    if (accountId !== null) return this.#providers.hasProviderAccount(provider, accountId);
    return (
      this.#providers.status().providers?.some(({ id, state }) => id === provider && state === "available") === true
    );
  }

  #turnFailsOver(agentId: string, turnId: string | null): boolean | null {
    const agent = this.#store.get(agentId);
    const lane = turnId === null ? null : this.#laneOfTask(this.#drain.taskForTurn(agentId, turnId));
    return agent && lane ? lane.models.turnFailsOver(agent, lane.key) : null;
  }

  #usesProvider(agent: AgentSummary, provider: AgentProvider): boolean {
    return agent.provider === provider || this.#runsLanesOn(agent.id, provider);
  }

  #runsTurnOn(agent: AgentSummary, provider: AgentProvider): boolean {
    return (agent.provider === provider && this.#runsTurn(agent.id)) || this.#drain.runsTurnOn(agent.id, provider);
  }

  #startsTurnOn(agent: AgentSummary, provider: AgentProvider): boolean {
    return (
      this.#drain.startingAgentIds(provider).includes(agent.id) ||
      (agent.provider === provider && this.#mailbox.startingDeliveriesForAgent(agent.id).length > 0)
    );
  }

  #returnsToReserve(agentId: string): boolean {
    const agent = this.#store.get(agentId);
    const lowReturn = agent && this.#lowReturn(agent);
    if (!lowReturn) return false;
    const returnTo = this.#returnTarget(lowReturn, agentId);
    return (
      this.#usageLimitReady(returnTo, agentId) &&
      this.#returnCheck(returnTo, this.#lowUsage.left(agent, returnTo)) !== "wait"
    );
  }

  #runsOnBackup(agentId: string, turnModel: string | null): boolean {
    const agent = this.#store.get(agentId);
    if (!agent?.usageLimitReturn || !agent.backupModels || (turnModel !== null && turnModel !== agent.model))
      return false;
    const current = agentModelChoice(agent);
    return agent.backupModels.order.some((choice) => sameAgentModelChoice(choice, current));
  }

  #automaticBackupReady(agentId: string): boolean {
    const agent = this.#store.get(agentId);
    const next =
      this.#usageLimitBackup(agentId) ?? (this.#returnsToReserve(agentId) ? agent?.usageLimitReturn : undefined);
    if (!agent || !next) return false;
    const current = agentModelChoice(agent);
    return next.provider !== current.provider || next.model !== current.model;
  }

  #backupReadyAt(agentId: string): number | null {
    const agent = this.#store.get(agentId);
    if (!agent?.backupModels?.automatic || this.#mayFailOver(agentId)) return null;
    const current = agentModelChoice(agent);
    const returnTo = agent.usageLimitReturn;
    return this.#usageLimits.backupWaitEnd(
      (returnTo ? [...agent.backupModels.order, returnTo] : agent.backupModels.order)
        .filter(
          (choice) =>
            !sameAgentModelChoice(choice, current) &&
            this.#modelChoiceReady(choice) &&
            !(workspaceAccessEnforced(agent) && workspaceOnlyUnavailable(choice.provider)),
        )
        .map(usageLimitOf),
      agentId,
    );
  }

  #waitsForHeldBackup(agentId: string): boolean {
    const agent = this.#store.get(agentId);
    if (!agent?.backupModels?.automatic) return false;
    const current = agentModelChoice(agent);
    const lowModel = this.#lowReturn(agent);
    return agent.backupModels.order.some(
      (choice) =>
        !sameAgentModelChoice(choice, current) &&
        !(lowModel && this.#sharesUsageAccounts(choice, lowModel)) &&
        this.#modelChoiceReady(choice) &&
        !(workspaceAccessEnforced(agent) && workspaceOnlyUnavailable(choice.provider)) &&
        this.#usageLimits.isHeldBriefly(usageLimitOf(choice), agentId),
    );
  }

  #blockedBackups(agentId: string, turnId: string | null): BlockedBackups | null {
    const agent = this.#store.get(agentId);
    if (!agent?.backupModels?.automatic || (this.#turnFailsOver(agentId, turnId) ?? this.#mayFailOver(agentId)))
      return null;
    const current = this.#turnChoice(agent, turnId);
    const backups = agent.backupModels.order.filter((choice) => !sameAgentModelChoice(choice, current));
    const workspaceOnly = (choice: AgentModelChoice) =>
      workspaceAccessEnforced(agent) && workspaceOnlyUnavailable(choice.provider);
    const spent = (choice: AgentModelChoice) => this.#usageLimitHolds(choice, agentId);
    const open = backups.filter((choice) => !workspaceOnly(choice) && !spent(choice));
    if (open.some((choice) => this.#providers.startPausedAfterFailures(choice.provider))) return "provider-paused";
    if (backups.length === 0) return null;
    if (open.length === 0) return backups.some(workspaceOnly) ? "workspace-only" : "at-limit";
    if (open.some((choice) => this.#modelChoiceReady(choice))) return null;
    const waits = open.map((choice) => this.#backupWaitsFor(choice));
    return waits.find((wait) => wait === "starting") ?? waits.find((wait) => wait === "sign-in") ?? "unavailable";
  }

  #turnChoice(agent: AgentSummary, turnId: string | null): AgentModelChoice {
    const lane = turnId === null ? null : this.#laneOfTask(this.#drain.taskForTurn(agent.id, turnId));
    const own = lane?.models.lastRanOwnModel(agent, lane.key) ? lane.models.lastRunModel(agent, lane.key) : null;
    return own ?? agentModelChoice(agent);
  }

  #backupWaitsFor(choice: AgentModelChoice): "starting" | "sign-in" | null {
    const row = this.getStatus().providers?.find(({ id }) => id === choice.provider);
    if (!row || row.off) return null;
    const account = this.#addedAccount(choice)?.state;
    if (row.state === "not-started" || row.state === "checking" || row.connectionState === "connecting")
      return "starting";
    if (account === "checking" || account === "connecting") return "starting";
    return row.state === "sign-in-required" ||
      account === "signed-out" ||
      (!choice.providerAccountId && this.#providers.ownSignedOut(choice.provider))
      ? "sign-in"
      : null;
  }

  #retryBlockedBackups(agentId: string, turnId: string | null): BlockedBackups | null {
    const blocked = this.#blockedBackups(agentId, turnId);
    if (blocked === "provider-paused") this.#startPausedBackups([agentId]);
    return blocked;
  }

  #startPausedBackupsForNewWork(agentId: string, workIds: readonly string[]): void {
    if (this.#usageLimits.mayDrain(agentId) || !this.#waitsAtLimit(agentId)) {
      this.#pausedBackupRequests.delete(agentId);
      return;
    }
    const known = this.#pausedBackupRequests.get(agentId) ?? new Set();
    if (workIds.every((id) => known.has(id))) return;
    this.#pausedBackupRequests.set(agentId, new Set([...known, ...workIds]));
    this.#startPausedBackups([agentId]);
  }

  #startPausedBackups(agentIds: readonly string[]): void {
    for (const agentId of agentIds) {
      const agent = this.#store.get(agentId);
      if (!agent?.backupModels || (!agent.backupModels.automatic && !this.#queuedContinuation(agentId))) continue;
      const current = agentModelChoice(agent);
      for (const choice of agent.backupModels.order) {
        const provider = choice.provider;
        if (
          sameAgentModelChoice(choice, current) ||
          this.#startingPausedBackups.has(provider) ||
          !this.#providers.startPausedAfterFailures(provider) ||
          this.#usageLimitHolds(choice, agentId) ||
          (workspaceAccessEnforced(agent) && workspaceOnlyUnavailable(provider))
        )
          continue;
        this.#startingPausedBackups.add(provider);
        logger.info("No backup model of an agent is ready, so OpenBot starts its paused backup provider again.", {
          agentId,
          provider,
        });
        Effect.runFork(
          this.#providers.ensureProvider(provider).pipe(
            Effect.ignore,
            Effect.ensuring(
              Effect.sync(() => {
                this.#startingPausedBackups.delete(provider);
                this.#retryHeldMoves();
              }),
            ),
            Effect.forkIn(this.#scope, { startImmediately: true }),
          ),
        );
      }
    }
  }

  #waitsForLimit(agentId: string): boolean {
    return !this.#mayFailOver(agentId);
  }

  #waitsAtLimit(agentId: string): boolean {
    return (
      !this.#usageLimitBackup(agentId, this.#queuedContinuation(agentId)) &&
      !this.#poolBackup(agentId) &&
      !this.#returnsToReserve(agentId)
    );
  }

  #poolBackup(agentId: string): boolean {
    const agent = this.#store.get(agentId);
    if (agent && this.#builderAccountMove(agent)) return true;
    if (!agent || !this.#movesInPool(agent)) return false;
    const choice = agentModelChoice(agent);
    const current = choice.providerAccountId ?? DEFAULT_PROVIDER_ACCOUNT_ID;
    const pick = this.#poolPick(choice.provider, choice.model, current, false, agentId);
    return pick !== null && pick !== current;
  }

  #movesInPool(agent: AgentSummary): boolean {
    return this.#pooled(agentModelChoice(agent)) && !this.#keepsPinnedAccount(agent);
  }

  #keepsPinnedAccount(agent: AgentSummary, choice = agentModelChoice(agent)): boolean {
    return (
      agent.pinnedAccountId === (choice.providerAccountId ?? DEFAULT_PROVIDER_ACCOUNT_ID) &&
      this.#usageLimitReady(choice, agent.id)
    );
  }

  #pooled(choice: AgentModelChoice): boolean {
    return this.#providers.poolsAccount(choice.provider, choice.providerAccountId);
  }

  #poolPick(
    provider: AgentProvider,
    model: string | null,
    current: string | null,
    openOnly = false,
    movingAgentId: string | null = null,
    forAgentId = movingAgentId,
  ): string | null {
    const members = this.#readyPoolMembers(provider, model, forAgentId);
    const nowSeconds = Date.now() / 1000;
    if (this.#providers.poolStrategy(provider) === "fillFirst")
      return pickPoolAccount(members, current, nowSeconds, openOnly);
    const agentsOn = new Map<string, number>();
    for (const agent of this.#store.list()) {
      const choice = agentModelChoice(agent);
      if (agent.id === movingAgentId || choice.provider !== provider) continue;
      const accountId = choice.providerAccountId ?? DEFAULT_PROVIDER_ACCOUNT_ID;
      agentsOn.set(accountId, (agentsOn.get(accountId) ?? 0) + 1);
    }
    return pickSpreadPoolAccount(members, current, nowSeconds, (accountId) => agentsOn.get(accountId) ?? 0, openOnly);
  }

  #poolAccountForModel(
    provider: AgentProvider,
    model: string,
    current: string | undefined,
    movingAgentId: string | null = null,
  ): string | undefined {
    const choice = { provider, model, ...(current ? { providerAccountId: current } : {}) };
    if (!this.#pooled(choice)) return undefined;
    const ready = this.#poolPick(provider, model, current ?? DEFAULT_PROVIDER_ACCOUNT_ID, false, movingAgentId);
    if (ready !== null) return ready;
    return this.#providers
      .poolMembers(provider, model)
      .find((member) => this.#providers.accountModels(provider, member.accountId).some((option) => option.id === model))
      ?.accountId;
  }

  #readyPoolMembers(provider: AgentProvider, model: string | null, agentId: string | null) {
    const members = this.#providers.poolMembers(provider, model ?? "");
    if (model === null) return members;
    const choice = (accountId: string): AgentModelChoice => ({
      provider,
      model,
      ...(accountId === DEFAULT_PROVIDER_ACCOUNT_ID ? {} : { providerAccountId: accountId }),
    });
    const ready = members.filter((member) => this.#usageLimitReady(choice(member.accountId), agentId));
    return ready.length > 0
      ? ready
      : members.filter((member) => this.#heldBackupTrial(choice(member.accountId), agentId));
  }

  #poolSignInText(agent: AgentSummary): string | null {
    const { provider, model } = agentModelChoice(agent);
    const pool = this.#pooled(agentModelChoice(agent)) ? this.#providers.accountPool(provider) : null;
    if (!pool || this.#readyPoolMembers(provider, model, agent.id).length > 0) return null;
    const accounts = this.getStatus().providers?.find((row) => row.id === provider)?.accounts ?? [];
    const others = accounts.filter(
      ({ id, usesApiKey }) => id !== DEFAULT_PROVIDER_ACCOUNT_ID && id !== CLAUDE_API_KEY_ACCOUNT_ID && !usesApiKey,
    );
    const limitEnds: number[] = [];
    const blocks = others.map(({ id }): PoolAccountBlock => {
      if (pool.leftOut.includes(id)) return "left-out";
      if (!this.#providers.accountReady(provider, id)) return "other";
      const reached = this.#usageLimits.reachedLimit(
        usageLimitOf({ provider, model, providerAccountId: id }),
        agent.id,
      );
      if (!reached) return "other";
      if (reached.endsAt !== null && reached.endsAt > Date.now()) limitEnds.push(reached.endsAt);
      return "usage-limit";
    });
    return poolSignInText({
      provider,
      label: accounts.find((account) => account.id === DEFAULT_PROVIDER_ACCOUNT_ID)?.label ?? null,
      blocks,
      limitEndsAt: limitEnds.length > 0 ? Math.min(...limitEnds) : null,
    });
  }

  #poolHasOtherAccount(agentId: string): boolean {
    const agent = this.#store.get(agentId);
    if (!agent) return false;
    const choice = agentModelChoice(agent);
    if (!this.#pooled(choice)) return false;
    const current = choice.providerAccountId ?? DEFAULT_PROVIDER_ACCOUNT_ID;
    return this.#readyPoolMembers(choice.provider, choice.model, agentId).some(
      (member) => member.accountId !== current,
    );
  }

  #poolMovesOffAccount(agentId: string): boolean {
    const agent = this.#store.get(agentId);
    return agent !== undefined && this.#movesInPool(agent) && this.#poolHasOtherAccount(agentId);
  }

  #agentsWithPoolRoom(): string[] {
    const nowSeconds = Date.now() / 1000;
    const known = new Map<string, AgentModelChoice[]>();
    const choicesWithRoom = (provider: AgentProvider, model: string) => {
      const key = `${provider}\n${model}`;
      const choices =
        known.get(key) ??
        this.#providers
          .poolMembers(provider, model)
          .filter((member) => hasRoom(member, nowSeconds))
          .map(
            ({ accountId }): AgentModelChoice => ({
              provider,
              model,
              ...(accountId === DEFAULT_PROVIDER_ACCOUNT_ID ? {} : { providerAccountId: accountId }),
            }),
          )
          .filter((choice) => this.#modelChoiceReady(choice));
      known.set(key, choices);
      return choices;
    };
    return this.listAgents()
      .filter((agent) => {
        const current = agentModelChoice(agent);
        if (!this.#pooled(current)) return false;
        const choices = choicesWithRoom(current.provider, current.model);
        if (choices.length === 0) return false;
        return this.#keepsPinnedAccount(agent)
          ? choices.some((choice) => sameAgentModelChoice(choice, current))
          : choices.some((choice) => !this.#usageLimitHolds(choice, agent.id));
      })
      .map((agent) => agent.id);
  }

  #announcePoolRoom(): void {
    if (this.#stopping || this.#agentsWithPoolRoom().join() === this.#announcedPoolRoom) return;
    this.#emitRuntimeSnapshot();
  }

  #refreshPoolInUse(provider: AgentProvider): void {
    const pool = this.#providers.accountPool(provider);
    if (!pool) return;
    const model = this.#store.list().find((agent) => agentModelChoice(agent).provider === provider)?.model ?? null;
    const current = this.#providers.poolStrategy(provider) === "fillFirst" ? pool.inUse : null;
    this.#providers.setPoolInUse(provider, this.#poolPick(provider, model, current));
  }

  #readUsageWhenStale(provider: AgentProvider): void {
    const now = Date.now();
    if (this.#poolReading.has(provider) || now - (this.#poolReads.get(provider) ?? 0) < POOL_READ_INTERVAL_MS) return;
    this.#poolReads.set(provider, now);
    this.#poolReading.add(provider);
    Effect.runFork(
      this.#providers.readPoolUsage(provider).pipe(
        Effect.ensuring(
          Effect.sync(() => {
            this.#poolReading.delete(provider);
            this.#refreshPoolInUse(provider);
            this.#announcePoolRoom();
            for (const agent of this.#store.list())
              if (
                (agentModelChoice(agent).provider === provider || agent.usageLimitReturn?.provider === provider) &&
                this.#hasWaitingWork(agent.id)
              )
                this.#drain.scheduleDrain(agent.id);
          }),
        ),
        Effect.forkIn(this.#scope, { startImmediately: true }),
      ),
    );
  }

  #channelHeld(agentId: string): boolean {
    return !this.#usageLimits.mayDrain(agentId) && !this.#usageLimits.mayTry(agentId);
  }

  #moveInput(agentId: string, choice: AgentBackupModelChoice, reasoningEffort: AgentReasoningEffort): UpdateAgentInput {
    const model = this.agentModels(choice).find(
      (option) => option.provider === choice.provider && option.id === choice.model,
    );
    const choiceHasEffort = choice.reasoningEffort === reasoningEffort;
    const keepsEffort =
      !model ||
      (choiceHasEffort
        ? keepsReasoningEffort(model, reasoningEffort)
        : model.supportedReasoningEfforts.includes(reasoningEffort));
    return {
      agentId,
      provider: choice.provider,
      model: choice.model,
      providerAccountId: choice.providerAccountId ?? null,
      reasoningEffort: keepsEffort ? reasoningEffort : model.defaultReasoningEffort,
    };
  }

  #usageLimitBackup(agentId: string, startedWork = false): AgentBackupModelChoice | undefined {
    const agent = this.#store.get(agentId);
    if (!agent?.backupModels || (!agent.backupModels.automatic && !startedWork)) return undefined;
    return this.#readyBackup(agent, true);
  }

  #readyBackup(
    agent: AgentSummary,
    heldTrial = false,
    lowModel: AgentModelChoice | null = this.#lowReturn(agent) ?? null,
  ): AgentBackupModelChoice | undefined {
    const current = agentModelChoice(agent);
    return this.#backupOrder(agent).find(
      (choice) =>
        !sameAgentModelChoice(choice, current) &&
        !(lowModel && this.#sharesUsageAccounts(choice, lowModel)) &&
        (this.#usageLimitReady(choice, agent.id) || (heldTrial && this.#heldBackupTrial(choice, agent.id))) &&
        !(workspaceAccessEnforced(agent) && workspaceOnlyUnavailable(choice.provider)),
    );
  }

  #backupOrder(agent: AgentSummary): readonly AgentBackupModelChoice[] {
    const order = agent.backupModels?.order ?? [];
    if (!this.#turn.knownOffline(agent.id)) return order;
    const worksOffline = (choice: AgentModelChoice) => mayWorkOffline(this.#credentials, choice);
    return [...order.filter(worksOffline), ...order.filter((choice) => !worksOffline(choice))];
  }

  #offlineBackup(agent: AgentSummary): AgentBackupModelChoice | undefined {
    if (!agent.backupModels?.automatic) return undefined;
    return agent.backupModels.order.find(
      (choice) =>
        mayWorkOffline(this.#credentials, choice) &&
        this.#usageLimitReady(choice, agent.id) &&
        !(workspaceAccessEnforced(agent) && workspaceOnlyUnavailable(choice.provider)),
    );
  }

  #offlineBackupReady(agentId: string): boolean {
    const agent = this.#store.get(agentId);
    return agent !== undefined && this.#offlineBackup(agent) !== undefined;
  }

  #waitsForConnection(choice: AgentModelChoice, agentId: string | null): boolean {
    if (agentId === null) return false;
    const { provider, model } = choice;
    const accounts = this.#pooled(choice)
      ? this.#providers.poolMembers(provider, model).map(({ accountId }) => ({
          provider,
          accountId: accountId === DEFAULT_PROVIDER_ACCOUNT_ID ? null : accountId,
        }))
      : [];
    return [runAccountOf(choice), ...accounts].some((run) => this.#turn.waitsForConnection(agentId, model, run));
  }

  readonly #computerOffline = Effect.fn("AgentService.computerOffline")(function* (
    this: AgentService,
    provider: AgentProvider,
  ) {
    const variables = isProviderEnvironmentProvider(provider)
      ? (this.#credentials.providerEnvironment?.(provider) ?? {})
      : {};
    if (provider !== "claude") return yield* this.#connection.offline(variables);
    const folder = variables.CLAUDE_CONFIG_DIR ?? claudeUserConfigDirectory();
    const { env } = yield* readClaudeSettingsFile(join(folder, "settings.json"));
    const ownVariables = isDynamicRecord(env)
      ? Object.fromEntries(Object.entries(env).flatMap(([name, value]) => (isString(value) ? [[name, value]] : [])))
      : {};
    return yield* this.#connection.offline({ ...ownVariables, ...variables });
  });

  #readyBackupOrLowModel(agent: AgentSummary): AgentBackupModelChoice | undefined {
    return this.#readyBackup(agent) ?? this.#readyBackup(agent, false, null);
  }

  #heldBackupTrial(choice: AgentModelChoice, agentId: string | null): boolean {
    return this.#modelChoiceReady(choice) && this.#usageLimits.mayTrial(usageLimitOf(choice), agentId);
  }

  #mayContinueStoppedWork(agentId: string): boolean {
    const returnTo = this.#store.get(agentId)?.usageLimitReturn;
    return (
      Boolean(returnTo && this.#usageLimitReady(this.#returnTarget(returnTo, agentId), agentId)) ||
      this.#usageLimitBackup(agentId, true) !== undefined ||
      this.#poolBackup(agentId)
    );
  }

  readonly #confirmStartupModels = Effect.fn("AgentService.confirmStartupModels")(function* (
    this: AgentService,
    provider: AgentProvider,
  ) {
    const source = this.#providers.currentClient(provider);
    yield* Effect.sleep(PARTIAL_LIST_RECHECK_MS);
    const refreshed = yield* this.#providers.refreshModels();
    if (!refreshed.has(provider)) return false;
    if (source !== this.#providers.currentClient(provider)) return false;
    this.#noteListedAfterStart(source);
    return true;
  });

  #ensureSwitchProvider(provider: AgentProvider, mayStartLater: boolean): Effect.Effect<void, ProviderOperationFailed> {
    if (mayStartLater && this.#providers.wakesAfterIdleStop(provider))
      return this.#providers.ensureProvider(provider).pipe(Effect.ignore, Effect.forkDetach, Effect.asVoid);
    return this.#providers.ensureProvider(provider).pipe(
      Effect.mapError((failure) => {
        const refusal = providerRefusal(failure.cause, this.#providers.signInRequired(provider) ? provider : null);
        return refusal ? new ProviderOperationFailed({ cause: refusal }) : failure;
      }),
    );
  }

  readonly #prepareQueuedProvider = Effect.fn("AgentService.prepareQueuedProvider")(function* (
    this: AgentService,
    provider: AgentProvider,
    checkEnabled: boolean,
    mayStartLater: boolean,
  ) {
    yield* this.#ensureSwitchProvider(provider, mayStartLater);
    if (checkEnabled) yield* lifecycleStep("check provider switch", () => this.#providers.requireProviderOn(provider));
  });

  #releaseUnlistedModels(provider: AgentProvider): Effect.Effect<void> {
    return this.#usageLimits.releaseUnlisted(provider, ({ accountId, model }) => {
      if (accountId !== null && !this.#accountListConfirmed(provider, accountId)) return false;
      const listed = this.agentModels({ provider, providerAccountId: accountId ?? undefined }).filter(
        (option) => option.provider === provider,
      );
      return listed.length > 0 && !listed.some((option) => option.id === model);
    });
  }

  #accountListConfirmed(provider: AgentProvider, accountId: string): boolean {
    return (
      requireProviderDriver(provider).catalog?.partialListAtStart !== true ||
      this.#providers.agentListedAccountModels(accountId)
    );
  }

  #returnToListedModels(provider: AgentProvider): void {
    for (const agent of this.#store.list()) {
      const returnTo = agent.usageLimitReturn;
      if (
        returnTo?.cause === MODEL_REMOVED_RETURN_CAUSE &&
        returnTo.provider === provider &&
        this.#usageLimitReady(this.#returnTarget(returnTo, agent.id), agent.id)
      )
        this.#drain.scheduleDrain(agent.id);
    }
  }

  #retryHeldMoves(): void {
    for (const agent of this.#store.list())
      if (
        (!this.#usageLimits.mayDrain(agent.id) && this.#hasWaitingWork(agent.id) && !this.#waitsAtLimit(agent.id)) ||
        this.#drain.waitsForMissingSignIn(agent.id)
      )
        this.#drain.scheduleDrain(agent.id);
    this.#refreshHeldAgents();
  }

  #refreshHeldAgents(): void {
    if (this.#usageLimits.limitedAgents().length > 0) this.#emitRuntimeSnapshot();
  }

  #queuedContinuation(agentId: string): boolean {
    return [null, ...this.#mailbox.queuedTaskIds(agentId), ...this.#mailbox.sideLanes(agentId, true)].some(
      (taskId) => this.#mailbox.nextQueued(agentId, taskId)?.resumeAfterUsageLimit !== undefined,
    );
  }

  #usageLimitReady(choice: AgentModelChoice, agentId: string | null): boolean {
    return (
      this.#modelChoiceReady(choice) &&
      !this.#usageLimitHolds(choice, agentId) &&
      !this.#waitsForConnection(choice, agentId)
    );
  }

  #usageLimitHolds(choice: AgentModelChoice, agentId: string | null): boolean {
    const limit = usageLimitOf(choice);
    return this.#usageLimits.isLimited(limit) || this.#usageLimits.isFailed(limit, agentId);
  }

  #modelChoiceReady(choice: AgentModelChoice): boolean {
    return (
      this.#providers.accountReady(choice.provider, choice.providerAccountId ?? DEFAULT_PROVIDER_ACCOUNT_ID) &&
      this.agentModels(choice).some((model) => model.provider === choice.provider && model.id === choice.model)
    );
  }

  #offeredAccount(choice: AgentModelChoice): string | undefined {
    if (this.#modelChoiceReady(choice)) return choice.providerAccountId ?? DEFAULT_PROVIDER_ACCOUNT_ID;
    if (!this.#pooled(choice)) return undefined;
    const { provider, model } = choice;
    return (
      this.#poolPick(provider, model, null) ??
      this.#providers
        .poolMembers(provider, model)
        .find(({ accountId }) => this.#modelChoiceReady({ provider, model, providerAccountId: accountId }))?.accountId
    );
  }

  studioHistory(input: StudioHistoryInput, access = { canRestore: true }) {
    const { agentId } = input;
    return this.#store.studioHistory.history(input, {
      ...access,
      busy: () => this.#studioBusy(agentId),
    });
  }

  studioShare(input: StudioShareInput): Effect.Effect<StudioShareResult, { readonly cause: unknown }> {
    const agent = this.#store.get(input.agentId);
    if (!agent || !isStudioProject(agent) || !this.#studioShare) return Effect.succeed({ kind: "unavailable" });
    if (input.kind === "share" && this.#studioBusy(agent.id))
      return Effect.succeed({ kind: "refused", problem: "busy" });
    return this.#studioShare.request(input, agent);
  }

  studioApp(
    input: StudioAppInput,
    sender?: ConversationMessageSender,
  ): Effect.Effect<StudioAppResult, { readonly cause: unknown }> {
    const agent = this.#store.get(input.agentId);
    if (!agent || !isStudioProject(agent)) return Effect.succeed({ kind: "unavailable" });
    if (input.kind === "remix") return this.#studioRemix(agent.id, input.allow);
    if (input.kind === "copy") return this.#copyIntoStudioProject(agent, input.url, sender);
    const answer = this.#store.studioAppData.request(input);
    const opensAnswers = input.kind === "overview" || (input.kind === "answers" && input.from === 0);
    if (!this.#studioShare || !(opensAnswers || input.kind === "clear-answers")) return answer;
    return this.#studioShare.collectAnswers(agent.id).pipe(
      Effect.forkIn(this.#scope),
      Effect.flatMap(Fiber.join),
      Effect.timeoutOrElse({ duration: ANSWERS_WAIT_MS, orElse: () => Effect.succeed(false) }),
      Effect.flatMap((reached) =>
        !reached && input.kind === "clear-answers"
          ? Effect.succeed<StudioAppResult>({ kind: "unavailable" })
          : answer.pipe(Effect.map((result) => (result.kind === "answers" ? { ...result, stale: !reached } : result))),
      ),
    );
  }

  #studioRemix(agentId: string, allow: boolean | null): Effect.Effect<StudioAppResult, { readonly cause: unknown }> {
    const share = this.#studioShare;
    if (!share) return Effect.succeed({ kind: "unavailable" });
    const change = allow === null ? Effect.void : share.allowRemix(agentId, allow);
    return change.pipe(Effect.map(() => ({ kind: "remix", allowed: share.allowsRemix(agentId) })));
  }

  #copyIntoStudioProject(
    agent: AgentSummary,
    url: string,
    sender: ConversationMessageSender | undefined,
  ): Effect.Effect<StudioAppResult, { readonly cause: unknown }> {
    return Effect.suspend(() => {
      if (this.#copyingStudioApps.has(agent.id)) return Effect.succeed({ kind: "not-copied", problem: "failed" });
      this.#copyingStudioApps.add(agent.id);
      return this.#copyStudioApp(agent, url, sender).pipe(
        Effect.ensuring(Effect.sync(() => this.#copyingStudioApps.delete(agent.id))),
      );
    });
  }

  #madeStudioProject(agentId: string, sender: ConversationMessageSender | undefined): boolean {
    if (!sender) return true;
    return [...this.#quietAgentCreates.values()].some(
      (created) => created.agentId === agentId && created.creatorId === sender.id,
    );
  }

  readonly #copyStudioApp = Effect.fn("AgentService.copyStudioApp")(function* (
    this: AgentService,
    agent: AgentSummary,
    url: string,
    sender: ConversationMessageSender | undefined,
  ): Effect.fn.Return<StudioAppResult, { readonly cause: unknown }> {
    if (!this.#studioShare) return { kind: "unavailable" };
    if (this.#studioBusy(agent.id)) return { kind: "not-copied", problem: "failed" };
    const copied = yield* this.#studioShare.copy(url, agent, { godot: !!this.#gameBuild?.godot });
    if (copied.kind === "not-copied") {
      if (this.#madeStudioProject(agent.id, sender) && (yield* this.#isUnusedStudioProject(agent)))
        yield* this.#deleteAgentAndPlaces(agent.id).pipe(Effect.ignore);
      return copied;
    }
    const finish = this.#finishGame(agent);
    if (this.#gameBuild?.ready(gameProject(agent)) === false)
      Effect.runFork(finish.pipe(Effect.ignore, Effect.forkIn(this.#scope)));
    else yield* finish;
    return copied;
  });

  #isUnusedStudioProject({ id, workspacePath }: AgentSummary): Effect.Effect<boolean> {
    return Effect.suspend(() =>
      this.#mailbox.hasConversationActivity(id) ||
      this.#routines.listFor(id).length ||
      this.#memories.listFor(id).length
        ? Effect.succeed(false)
        : Effect.promise(() => holdsOnlyInstalledSkills(workspacePath).catch(() => false)),
    );
  }

  copiedStudioApp(agentId: string): boolean {
    return !!this.#studioShare?.isCopied(agentId);
  }

  readonly finishStudioGame = Effect.fn("AgentService.finishStudioGame")(function* (
    this: AgentService,
    agentId: string,
  ) {
    const agent = this.#store.get(agentId);
    if (agent && isStudioProject(agent) && !this.#studioBusy(agentId)) yield* this.#finishGame(agent);
  }).bind(this);

  readonly #finishGame = Effect.fn("AgentService.finishGame")(function* (
    this: AgentService,
    agent: AgentSummary,
    messageId?: string,
  ) {
    if (this.#turn.runsSubagents(agent.id)) return;
    const host = this.#gameBuild;
    const project = gameProject(agent);
    if (host && !host.ready(project)) {
      yield* host.prepare(project);
      if (this.#studioBusy(agent.id)) return;
    }
    const build = host?.ready(project)
      ? host.build(project).pipe(Effect.timeout(GAME_BUILD_LIMIT), Effect.ignore)
      : Effect.void;
    yield* this.#store.studioHistory.save(agent.id, "after", messageId, build);
  });

  #studioBusy(agentId: string): boolean {
    return (
      this.#stopping ||
      this.#removal.deleting().has(agentId) ||
      this.#runtimeHandoverBusy(agentId) ||
      this.#turn.runsSubagents(agentId) ||
      this.#attention.hasAttentionFor(agentId)
    );
  }

  #runtimeHandoverBusy(agentId: string): boolean {
    const threadId = this.#store.get(agentId)?.threadId;
    if (this.#runsTurn(agentId) || this.#mailbox.hasStartedDelivery(agentId)) return true;
    if (this.#conversation.workingTaskSnapshots(agentId).length) return true;
    return Boolean(threadId && this.#store.database.readActiveTurnId(agentId, threadId) !== null);
  }

  #pendingRuntimeDue(agentId: string): boolean {
    if (!this.#store.get(agentId)?.pendingRuntime) return false;
    if (this.#queuedLimitLeaveEnded(agentId)) return true;
    return !this.#runtimeHandoverBusy(agentId) && !this.#queuedModelWaits(agentId);
  }

  #queuedLimitLeaveEnded(agentId: string): boolean {
    return (
      this.#store.get(agentId)?.pendingRuntime?.leaveUsageLimit === true &&
      this.#queuedLimitLeaves.has(agentId) &&
      this.#usageLimits.mayDrain(agentId)
    );
  }

  #queuedModelWaits(agentId: string): boolean {
    const pending = this.#store.get(agentId)?.pendingRuntime;
    if (!pending || !this.#queuedCustomAgentUnlisted(pending)) {
      this.#queuedModelDeadlines.delete(agentId);
      return false;
    }
    const choice = [pending.provider, pending.model, pending.providerAccountId ?? ""].join("\n");
    const wait = this.#queuedModelDeadlines.get(agentId);
    if (wait?.choice === choice) return !wait.expired;
    const started = { choice, expired: false };
    this.#queuedModelDeadlines.set(agentId, started);
    Effect.runFork(
      Effect.sleep(ACP_SESSION_PROCESS_START_TIMEOUT_MS).pipe(
        Effect.andThen(
          Effect.sync(() => {
            if (this.#queuedModelDeadlines.get(agentId) !== started) return;
            started.expired = true;
            this.#drain.scheduleDrain(agentId);
          }),
        ),
        Effect.forkIn(this.#scope, { startImmediately: true }),
      ),
    );
    return true;
  }

  #queuedCustomAgentUnlisted(pending: AgentPendingRuntime): boolean {
    const customAgentId = pending.provider === "acp" ? customAgentIdOfModel(pending.model) : null;
    if (customAgentId === null || !this.#savedCustomAgents().some((agent) => agent.id === customAgentId)) return false;
    const status = this.#providers.status().providers?.find((row) => row.id === pending.provider);
    if (!status || status.off === true || (status.state !== "available" && status.state !== "checking")) return false;
    return !this.agentModels(pending).some(
      (model) => model.provider === pending.provider && customAgentIdOfModel(model.id) === customAgentId,
    );
  }

  #startPendingRuntime(agentId: string): boolean {
    if (!this.#pendingRuntimeDue(agentId)) return false;
    Effect.runFork(
      this.#followPendingRuntime(agentId).pipe(
        Effect.andThen((moved) =>
          Effect.sync(() => this.#drain.scheduleDrain(agentId, moved || !this.#pendingRuntimeDue(agentId))),
        ),
        Effect.forkIn(this.#scope, { startImmediately: true }),
      ),
    );
    return true;
  }

  readonly #followPendingRuntime = Effect.fn("AgentService.followPendingRuntime")(function* (
    this: AgentService,
    agentId: string,
  ) {
    const change = this.#endpoints.runExclusive(() =>
      Effect.gen({ self: this }, function* () {
        const queued = this.#store.get(agentId)?.pendingRuntime;
        if (!queued || this.#removal.deleting().has(agentId)) return false;
        if (this.#queuedLimitLeaveEnded(agentId)) {
          yield* this.#store.updateAgent({ agentId, pendingRuntime: null });
          this.#emit({ type: "agents-changed", agents: this.listAgents() });
          return true;
        }
        if (this.#runtimeHandoverBusy(agentId) || this.#queuedModelWaits(agentId)) return false;
        if (yield* this.#modelMoveWaits(agentId, "next-turn")) return false;
        this.#queuedModelDeadlines.delete(agentId);
        const { provider, model, reasoningEffort, providerAccountId, leaveUsageLimit = false } = queued;
        const update = {
          agentId,
          provider,
          model,
          reasoningEffort,
          providerAccountId: providerAccountId ?? null,
          ...(leaveUsageLimit ? { leaveUsageLimit } : {}),
        };
        yield* this.#applyAgentUpdate(update, undefined, "next-turn", false, null, !leaveUsageLimit);
        this.#drain.forgetStartRetries(agentId);
        return true;
      }),
    );
    const result = yield* Effect.result(change);
    if (Result.isSuccess(result)) return result.success;
    this.#emitError(
      "pending_runtime_switch_failed",
      result.failure instanceof AgentLifecycleFailed ? result.failure.cause : result.failure,
      agentId,
    );
    if (this.#runtimeHandoverBusy(agentId)) return false;
    const agent = this.#store.get(agentId);
    const stalePin =
      agent?.pinnedAccountId !== undefined &&
      agent.pinnedAccountId !== (agent.providerAccountId ?? DEFAULT_PROVIDER_ACCOUNT_ID);
    const cleared = yield* Effect.exit(
      this.#store.updateAgent({
        agentId,
        pendingRuntime: null,
        ...(stalePin ? { pinnedAccountId: null } : {}),
      }),
    );
    if (Exit.isSuccess(cleared)) this.#emit({ type: "agents-changed", agents: this.listAgents() });
    return false;
  });

  readonly #followProviderModel = Effect.fn("AgentService.followProviderModel")(function* (
    this: AgentService,
    agentId: string,
    from: string,
    to: string,
  ) {
    yield* this.#endpoints
      .runExclusive(() =>
        Effect.gen({ self: this }, function* () {
          const agent = this.#store.get(agentId);
          if (!agent || agent.model !== from || agent.pendingRuntime || this.#removal.deleting().has(agentId)) return;
          yield* this.#applyAgentUpdate({ agentId, model: to });
          logger.info("The agent follows the model that its provider uses.", { agentId, from, to });
        }),
      )
      .pipe(
        Effect.catch((failure) =>
          Effect.sync(() => {
            const cause = "cause" in failure ? failure.cause : failure;
            logger.warn("The agent could not follow the model that its provider uses.", {
              agentId,
              from,
              to,
              reason: cause instanceof Error ? cause.message : String(cause),
            });
          }),
        ),
      );
  });

  readonly #followUsageLimit = Effect.fn("AgentService.followUsageLimit")(function* (
    this: AgentService,
    agentId: string,
    returnOnly: boolean,
  ) {
    return yield* this.#endpoints
      .runExclusive(() =>
        Effect.gen({ self: this }, function* () {
          const move = this.#removal.deleting().has(agentId) ? null : this.#usageLimitMove(agentId, returnOnly);
          if (!move) return false;
          if (
            (move.move === "pool" ||
              move.move === "low-usage" ||
              move.move === "return" ||
              move.move === "trial-return" ||
              isHigherBackupMove(move.move)) &&
            (yield* this.#modelMoveWaits(agentId, move.move))
          ) {
            logger.info("A model move waits: the agent's Claude session still runs background work.", {
              agentId,
              move: move.move,
            });
            return false;
          }
          const moved = yield* this.#applyAgentUpdate(
            move.input,
            undefined,
            move.move,
            false,
            null,
            false,
            move.continuesStartedWork === true,
          );
          this.#usageLimits.trialStarted(agentId, usageLimitOf(agentModelChoice(moved)));
          this.#usageLimits.moved(agentId, usageLimitOf(agentModelChoice(moved)), isHigherBackupMove(move.move));
          if (move.move === "pool" && move.input.provider) this.#refreshPoolInUse(move.input.provider);
          return true;
        }),
      )
      .pipe(
        Effect.catch((failure) =>
          Effect.sync(() => {
            this.#emitError("usage_limit_switch_failed", failure, agentId);
            return false;
          }),
        ),
      );
  });

  #appendCallMessage(
    agentId: string,
    segment: string,
    transcript: boolean,
    speaker?: string,
    replyToMessageId?: string,
  ) {
    const id = randomUUID();
    const text = redactText(this.#mcp.redact(segment)).trim();
    const name = speaker ? redactText(this.#mcp.redact(speaker)).trim() : "";
    this.#appendSystemMessage(
      agentId,
      {
        id,
        author: "system",
        source: "system",
        itemType: name ? "call-transcript-speaker" : transcript ? "call-transcript" : "call-status",
        ...(replyToMessageId ? { replyToMessageId } : {}),
        text: name ? `${name}\n${text}` : text,
        createdAt: new Date().toISOString(),
        status: "completed",
      },
      transcript ? "thread.call-transcript" : "thread.call-status",
    );
    return id;
  }

  #appendCallRequest(agentId: string, text: string, sender?: ConversationMessageSender) {
    const id = randomUUID();
    this.#appendSystemMessage(
      agentId,
      {
        id,
        author: "user",
        source: "user",
        ...(sender ? { senderMember: structuredClone(sender) } : {}),
        text: redactText(this.#mcp.redact(text)),
        createdAt: new Date().toISOString(),
        status: "completed",
      },
      "thread.call-request",
    );
    return id;
  }

  appendCallTranscript(agentId: string, text: string) {
    return lifecycleStep("append call transcript", () => {
      this.#appendCallMessage(agentId, text, true);
    });
  }

  #appendSystemMessage(agentId: string, message: ConversationMessage, eventType: string): void {
    const database = this.#store.database;
    this.#conversation.withConversationTransaction(agentId, ({ threadId, snapshot }) => {
      snapshot.messages.push(message);
      sortConversationMessages(snapshot.messages);
      snapshot.revision = database.appendConversationMessage({
        agentId,
        threadId,
        activeTurnId: snapshot.activeTurnId,
        message,
        eventType,
      });
      return { result: undefined, snapshot };
    });
  }

  #appendSideThreadSystemMessage(
    agentId: string,
    threadId: string,
    message: ConversationMessage,
    eventType: string,
  ): void {
    const database = this.#store.database;
    this.#conversation.withThreadTransaction(agentId, threadId, ({ threadId: transactionThreadId, snapshot }) => {
      snapshot.messages.push(message);
      sortConversationMessages(snapshot.messages);
      snapshot.revision = database.persistConversationChanges({
        agentId,
        threadId: transactionThreadId,
        activeTurnId: snapshot.activeTurnId,
        changedMessages: [message],
        eventType,
      });
      return { result: undefined, snapshot };
    });
  }

  #noteThreadModelMove(agent: AgentSummary, threadId: string, run: AgentSummary, messageId: string | undefined): void {
    try {
      const move = this.#threadModels.move(agent, threadId, run);
      if (!move) return;
      const joined = agentModelChoice(run);
      const left = move.left ?? undefined;
      const { reason, held } = this.#threadMoveReason(agent.id, move, joined);
      const { note } = this.#describeModelSwitch(agent, joined, reason, left, held, !move.returnsAfter);
      const row = modelSwitchRow(reason, note(true), this.#modelSwitchTurn(messageId));
      this.#appendSideThreadSystemMessage(agent.id, threadId, row, "thread.model-switched");
    } catch (error) {
      this.#emitError("model_switch_marker_failed", error, agent.id);
    }
  }

  #threadMoveReason(
    agentId: string,
    { left, returnsAfter }: ThreadModelMove,
    joined: AgentModelChoice,
  ): { reason: ModelSwitchNote; held: ModelSwitchHold | null } {
    const limit = usageLimitOf(returnsAfter ? joined : (left ?? joined));
    if (returnsAfter === "provider-error") return { reason: "provider-error-ended", held: null };
    if (returnsAfter)
      return {
        reason: this.#usageLimits.limitEndProven(limit) ? "usage-limit-ended" : "usage-limit-trial",
        held: null,
      };
    const held = this.#usageLimits.isSpent(limit)
      ? "spent"
      : this.#usageLimits.isAccountDisabled(limit)
        ? "account-disabled"
        : this.#usageLimits.isUnlicensed(limit)
          ? "unlicensed"
          : this.#usageLimits.endedWithNoAnswer(limit, agentId)
            ? "no-answer"
            : null;
    return { reason: !held && this.#usageLimits.reachedLimit(limit, agentId) ? "usage-limit" : "provider-error", held };
  }

  #modelSwitchTurn(messageId: string | undefined): string | undefined {
    const context = messageId === undefined ? null : this.#mailbox.getDelivery(messageId);
    return context && !context.resumeAfterUsageLimit && !context.planContinuation ? context.delivery.id : undefined;
  }

  #describeModelSwitch(
    agent: AgentSummary,
    joined: AgentModelChoice,
    reason: ModelSwitchNote,
    left: AgentModelChoice | undefined,
    held: ModelSwitchHold | null,
    showsError: boolean,
    continuedStartedWork = false,
  ) {
    const accountOnly = left !== undefined && left.provider === joined.provider && left.model === joined.model;
    const providerChanged = left !== undefined && left.provider !== joined.provider;
    const name = (choice: AgentModelChoice, email: boolean) => {
      const model =
        this.agentModels(choice).find((option) => option.provider === choice.provider && option.id === choice.model)
          ?.name ?? choice.model;
      if (providerChanged) return `${agentProviderName(choice.provider)} · ${model}`;
      if (!accountOnly) return model;
      const id = choice.providerAccountId ?? DEFAULT_PROVIDER_ACCOUNT_ID;
      const account = this.getStatus()
        .providers?.find((status) => status.id === choice.provider)
        ?.accounts?.find((candidate) => candidate.id === id);
      const accountName = account?.label || (email ? account?.email : null);
      return accountName ? `${accountName} · ${model}` : model;
    };
    const failure =
      showsError && left
        ? (this.#usageLimits.failureReason(usageLimitOf(left), agent.id) ?? this.#missingSignInText(left.provider))
        : null;
    const failureReason = failure ? redactText(this.#mcp.redact(failure)).trim() : "";
    const cause = left ? modelSwitchCause(failureReason, agentProviderName(left.provider)) : null;
    const note = (email: boolean) => {
      const model = name(joined, email);
      if (held === "spent" && left)
        return sourceText(
          this.#usageLimits.isSavedKeySpent(usageLimitOf(left))
            ? "status.agent.modelSwitchedForSpentKey"
            : "status.agent.modelSwitchedForSpentBalance",
          { previous: name(left, email), model },
        );
      if (held === "account-disabled")
        return sourceText("status.agent.modelSwitchedForDisabledAccount", {
          model,
          link: geminiAppealLink(failureReason),
        });
      if (held === "unlicensed" && left)
        return sourceText("status.agent.modelSwitchedForNoLicense", { previous: name(left, email), model });
      if (held === "no-answer" && left)
        return sourceText("status.agent.modelSwitchedForNoAnswer", { previous: name(left, email), model });
      if (reason === "model-removed")
        return sourceText("status.agent.modelSwitchedForRemovedModel", {
          previous: name(left ?? joined, email),
          model,
        });
      if (reason === "usage-limit" && continuedStartedWork)
        return sourceText("status.agent.modelSwitchedForLimitStartedWork", { model });
      if (reason === "low-usage")
        return sourceText("status.agent.modelSwitchedForLowUsage", {
          previous: name(left ?? joined, email),
          percent: agent.backupModels?.switchAtPercentLeft ?? 0,
          model,
        });
      if (reason === "provider-error" && cause)
        return sourceText("status.agent.modelSwitchedForErrorReason", { model, reason: cause });
      return sourceText(MODEL_SWITCH_TEXT[reason], { model });
    };
    return { note, name, failureReason };
  }

  #appendModelSwitchMarker(
    agent: AgentSummary,
    reason: ModelSwitchNote,
    left: AgentModelChoice | undefined,
    held: ModelSwitchHold | null,
    showsError: boolean,
    continuedStartedWork = false,
  ): void {
    const joined = agentModelChoice(agent);
    const { note, name, failureReason } = this.#describeModelSwitch(
      agent,
      joined,
      reason,
      left,
      held,
      showsError,
      continuedStartedWork,
    );
    const itemType = MODEL_SWITCH_ITEM_TYPES[MODEL_SWITCH_NOTE_REASONS[reason]];
    try {
      this.channels.noteModelSwitch(agent.id, note(false), itemType);
    } catch (error) {
      this.#emitError("model_switch_marker_failed", error, agent.id);
    }
    const next = this.#mailbox.nextQueued(agent.id);
    const turnId = next && !next.resumeAfterUsageLimit && !next.planContinuation ? next.delivery.id : undefined;
    try {
      this.#appendSystemMessage(agent.id, modelSwitchRow(reason, note(true), turnId), "thread.model-switched");
    } catch (error) {
      this.#emitError("model_switch_marker_failed", error, agent.id);
    }
    const stoppedTasks =
      reason === "usage-limit" || reason === "provider-error"
        ? this.#turn.takeStoppedTaskThreads(
            agent.id,
            (deliveryId) => this.#mailbox.getDelivery(deliveryId)?.delivery.status === "queued",
          )
        : [];
    for (const threadId of stoppedTasks) {
      if (this.#threadModels.runsOwnModel(agent, threadId)) continue;
      try {
        this.#appendSideThreadSystemMessage(
          agent.id,
          threadId,
          modelSwitchRow(reason, note(true)),
          "thread.model-switched",
        );
      } catch (error) {
        this.#emitError("model_switch_marker_failed", error, agent.id);
      }
    }
    const returnsToLeft =
      left !== undefined &&
      agent.usageLimitReturn?.cause === "provider-error" &&
      sameAgentModelChoice(agent.usageLimitReturn, left);
    const returnsInMinutes = returnsToLeft ? this.#usageLimits.fixedReturnMinutes(usageLimitOf(left), agent.id) : null;
    if (failureReason)
      this.#emit({
        type: "model-switch-error",
        agentId: agent.id,
        model: name(joined, false).slice(0, MODEL_SWITCH_ERROR_MODEL_LIMIT),
        reason: failureReason.slice(0, MODEL_SWITCH_ERROR_REASON_LIMIT),
        ...(returnsInMinutes === null ? {} : { returnsInMinutes }),
      });
  }

  readonly setAvatar = Effect.fn("AgentService.setAvatar")(function* (
    this: AgentService,
    agentId: string,
    image: AvatarImageInput | null,
  ) {
    const agent = yield* this.#store.setAvatar(agentId, image).pipe(toLifecycleFailed("set avatar"));
    this.#emit({ type: "agents-changed", agents: this.listAgents() });
    return agent;
  }).bind(this);

  #mainChatBusy(agent: AgentSummary, queuedRuns: readonly string[] = []): boolean {
    const activeTurn =
      this.#conversation.workingSnapshot(agent.id)?.activeTurnId ??
      (agent.threadId ? this.#store.database.readActiveTurnId(agent.id, agent.threadId) : null);
    return (
      Boolean(activeTurn) ||
      this.#mailbox.hasUnfinishedDeliveryOutsideTasks(agent.id, this.#tasks.oneTurnAtATime(agent.id), queuedRuns) ||
      this.#threads.mainContextBusy(agent)
    );
  }

  readonly clearAgentContext = Effect.fn("AgentService.clearAgentContext")(function* (
    this: AgentService,
    agentId: string,
    queuedRuns: readonly string[] = [],
  ) {
    yield* this.#drain.endPlanContinuation(agentId, null);
    const threadId = yield* lifecycleStep("clear agent context", () => {
      const agent = this.#conversation.requireKnownAgent(agentId);
      if (this.#mainChatBusy(agent, queuedRuns)) {
        throw new ContextResetBusyError(sourceText("error.agent.stopBeforeClearContext"));
      }
      const database = this.#store.database;
      const threadId = this.#conversation.withConversationTransaction(agentId, ({ threadId, snapshot }) => {
        const last = snapshot.messages.at(-1);
        if (!last || isContextResetMarker(last)) return { result: threadId, snapshot };
        const message: ConversationMessage = {
          id: `context-reset-${randomUUID()}`,
          author: "system",
          source: "system",
          text: sourceText("status.agent.contextCleared"),
          createdAt: new Date().toISOString(),
          status: "completed",
          itemType: CONTEXT_RESET_ITEM_TYPE,
        };
        snapshot.messages.push(message);
        sortConversationMessages(snapshot.messages);
        snapshot.revision = database.appendConversationMessage({
          agentId,
          threadId,
          activeTurnId: snapshot.activeTurnId,
          message,
          eventType: "thread.context-cleared",
        });
        return { result: threadId, snapshot };
      });
      return threadId;
    });
    this.#attention.endHealthReads(agentId, threadId);
    yield* this.#threads.endThreadContext(threadId);
    this.#turn.forgetImageLimit(agentId, threadId);
    yield* this.#memoryReview.chatCleared(agentId);
  }, Effect.uninterruptible).bind(this);

  noteStoppedProgram(agentId: string, program: StoppedProgram): void {
    this.#turn.stoppedPrograms.add(agentId, { ...program, name: this.#mcp.redact(program.name) });
  }

  readonly deleteAgentHistory = Effect.fn("AgentService.deleteAgentHistory")(function* (
    this: AgentService,
    agentId: string,
    providerHistory: ProviderHistoryChoice = "delete",
  ) {
    const busy = () => new ContextResetBusyError(sourceText("error.agent.waitBeforeDeleteHistory"));
    const mainChatBusy = (agent: AgentSummary) => {
      const working = this.#conversation.workingSnapshot(agentId);
      return (
        Boolean(
          working?.activeTurnId && !(working.threadId && this.messaging.inMessagingLane(agentId, working.threadId)),
        ) ||
        this.#mailbox.hasUnfinishedDeliveryOutsideTasks(agentId, this.#tasks.oneTurnAtATime(agentId), [], false) ||
        this.#threads.mainContextBusy(agent)
      );
    };
    const target = yield* lifecycleStep("delete agent history", () => {
      const agent = this.#conversation.requireKnownAgent(agentId);
      if (mainChatBusy(agent)) throw busy();
      return agent.threadId
        ? { threadId: agent.threadId, messageIds: this.#store.database.threadMessageIds(agent.threadId) }
        : null;
    });
    if (!target) return;
    this.#attention.endHealthReads(agentId, target.threadId);
    yield* this.#drain.endPlanContinuation(agentId, null);
    const mailbox = yield* this.#mailbox
      .deleteShownMessages(agentId, target.messageIds)
      .pipe(
        Effect.catchTag("StoredStateFailure", ({ cause }) =>
          Effect.fail(new AgentLifecycleFailed({ operation: "delete agent history", cause })),
        ),
      );
    if (mailbox === "busy")
      return yield* new AgentLifecycleFailed({ operation: "delete agent history", cause: busy() });
    const sessions = yield* lifecycleStep("delete agent history", () =>
      this.#conversation.withConversationTransaction(agentId, ({ threadId, snapshot }) => {
        const agent = this.#conversation.requireKnownAgent(agentId);
        if (threadId !== target.threadId || snapshot.activeTurnId || mainChatBusy(agent)) throw busy();
        const revision = this.#store.database.deleteThreadHistory({ agentId, threadId });
        this.#conversation.forgetDeletedHistory(threadId);
        snapshot.messages = [];
        snapshot.revision = revision;
        return { result: this.#store.database.listProviderSessions(threadId), snapshot };
      }),
    );
    this.#turn.fileHistory.forgetThread(target.threadId);
    yield* this.#store
      .clearPreview(agentId)
      .pipe(
        Effect.catchTag("StoredStateFailure", ({ cause }) =>
          Effect.fail(new AgentLifecycleFailed({ operation: "delete agent history", cause })),
        ),
      );
    this.#emit({ type: "agents-changed", agents: this.listAgents() });
    this.#messagePins.messagesDeleted(agentId);
    this.followUps.reconcile();
    yield* this.#threads.endThreadContext(target.threadId);
    yield* lifecycleStep("delete agent history", () => this.#store.database.closeDeletedProviderSessions(sessions));
    yield* this.#deleteHistorySessionFiles(sessions);
    yield* this.#memoryReview.chatCleared(agentId);
    if (providerHistory === "delete") yield* this.#removal.deleteChatHistory([{ agentId, sessions }]);
  }, Effect.uninterruptible).bind(this);

  readonly #deleteHistorySessionFiles = Effect.fn("AgentService.deleteHistorySessionFiles")(function* (
    this: AgentService,
    sessions: readonly ProviderSession[],
  ) {
    for (const session of sessions)
      yield* this.#threads.deleteProviderSessionFiles(session.externalSessionId, session.id).pipe(
        Effect.catch((failure) =>
          Effect.sync(() =>
            logger.warn("Could not delete the provider files of a deleted chat history.", {
              provider: session.provider,
              error: failure.cause,
            }),
          ),
        ),
      );
  });

  readonly compactAgentContext = Effect.fn("AgentService.compactAgentContext")(function* (
    this: AgentService,
    agentId: string,
  ) {
    yield* lifecycleStep("compact agent context", () => this.#mainChatSessionToCompact(agentId));
    yield* this.#startStoppedClientToCompact(this.#store.get(agentId));
    const externalThreadId = yield* lifecycleStep("compact agent context", () => {
      const externalSessionId = this.#mainChatSessionToCompact(agentId);
      if (!this.#compaction.reserve(agentId, externalSessionId, true))
        throw new ContextCompactRefusedError(sourceText("error.agent.compactContextUnavailable"));
      return externalSessionId;
    });
    yield* this.#compaction.request(agentId, externalThreadId);
  }, Effect.uninterruptible).bind(this);

  #mainChatSessionToCompact(agentId: string): string {
    const agent = this.#conversation.requireKnownAgent(agentId);
    const activeTurn =
      this.#conversation.workingSnapshot(agentId)?.activeTurnId ??
      (agent.threadId ? this.#store.database.readActiveTurnId(agentId, agent.threadId) : null);
    if (
      activeTurn ||
      this.#mailbox.hasUnfinishedDeliveryOutsideTasks(agentId, this.#tasks.oneTurnAtATime(agentId)) ||
      this.#threads.mainContextBusy(agent)
    )
      throw new ContextCompactRefusedError(sourceText("error.agent.waitBeforeCompactContext"));
    const session = agent.threadId ? this.#store.database.activeProviderSession(agent.threadId, agent.provider) : null;
    if (!session) throw new ContextCompactRefusedError(sourceText("error.agent.compactContextUnavailable"));
    return session.externalSessionId;
  }

  readonly compactTaskContext = Effect.fn("AgentService.compactTaskContext")(function* (
    this: AgentService,
    input: AgentTaskInput,
  ) {
    const { threadId } = yield* lifecycleStep("compact task context", () => this.#taskSessionToCompact(input));
    yield* this.#startStoppedClientToCompact(this.#agentOnThread(input.agentId, threadId));
    const externalThreadId = yield* lifecycleStep("compact task context", () => {
      const { agentId, threadId, externalSessionId } = this.#taskSessionToCompact(input);
      this.#conversation.bindThread(externalSessionId, agentId, threadId);
      if (!this.#compaction.reserve(agentId, externalSessionId, true))
        throw new ContextCompactRefusedError(sourceText("error.agent.compactContextUnavailable"));
      return externalSessionId;
    });
    yield* this.#compaction.request(input.agentId, externalThreadId);
  }, Effect.uninterruptible).bind(this);

  #taskSessionToCompact(input: AgentTaskInput): { agentId: string; threadId: string; externalSessionId: string } {
    const knownAgent = this.#conversation.requireKnownAgent(input.agentId);
    const task = this.#tasks.requireOpen(input.agentId, input.taskId);
    const agent = this.#threadAgent(knownAgent, task.threadId);
    const session = this.#store.database.activeProviderSession(task.threadId, agent.provider);
    if (
      this.#conversation.loadedExecutionSnapshot(task.threadId)?.activeTurnId ||
      this.#store.database.readActiveTurnId(agent.id, task.threadId) ||
      this.#mailbox.taskBusy(agent.id, task.taskId) ||
      (session && this.#compaction.heldThreads(agent.id).includes(session.externalSessionId))
    )
      throw new ContextCompactRefusedError(sourceText("error.agent.waitBeforeCompactContext"));
    if (!session) throw new ContextCompactRefusedError(sourceText("error.agent.compactContextUnavailable"));
    return { agentId: agent.id, threadId: task.threadId, externalSessionId: session.externalSessionId };
  }

  readonly #startStoppedClientToCompact = Effect.fn("AgentService.startStoppedClientToCompact")(function* (
    this: AgentService,
    agent: AgentSummary | undefined,
  ) {
    if (
      this.#stopping ||
      !agent ||
      !this.#mayCompactOnRequest(agent) ||
      this.#providers.agentClientRunning(agent) ||
      !this.#providers.agentClientCurrent(agent)
    )
      return;
    yield* this.#providers.ensureAgentClient(agent).pipe(
      Effect.asVoid,
      Effect.catch((failure) =>
        Effect.sync(() =>
          logger.warn("The provider did not start to compact the context.", {
            agentId: agent.id,
            error: failure.cause,
          }),
        ),
      ),
    );
  }).bind(this);

  readonly #compactBeforeCacheExpiry = Effect.fn("AgentService.compactBeforeCacheExpiry")(function* (
    this: AgentService,
    agentId: string,
    externalThreadId: string,
  ) {
    const agent = this.#agentOnSession(agentId, externalThreadId);
    if (!agent) return;
    if (!this.#providers.agentClientRunning(agent) && this.#providers.agentClientCurrent(agent)) {
      if (!this.#mayCompactBeforeCacheExpiry(agentId, externalThreadId)) return;
      const started = yield* this.#providers.ensureAgentClient(agent).pipe(
        Effect.as(true),
        Effect.catch((failure) =>
          Effect.sync(() => {
            logger.warn("The provider did not start to compact before the prompt cache expires.", {
              agentId,
              error: failure.cause,
            });
            return false;
          }),
        ),
      );
      if (!started) return;
    }
    if (yield* this.#holdsBackgroundWork(externalThreadId)) return;
    const reserved = yield* lifecycleStep("compact before cache expiry", () =>
      this.#reserveCacheExpiryCompaction(agentId, externalThreadId),
    ).pipe(
      Effect.catch((failure) =>
        Effect.sync(() => {
          logger.warn("The compaction before the prompt cache expires did not start.", { error: failure.cause });
          return false;
        }),
      ),
    );
    if (reserved) yield* this.#compaction.request(agentId, externalThreadId);
  }, Effect.uninterruptible).bind(this);

  readonly #holdsBackgroundWork = Effect.fn("AgentService.holdsBackgroundWork")(function* (
    this: AgentService,
    externalThreadId: string,
  ) {
    const client = this.#conversation.openClientFor(externalThreadId);
    if (!client?.holdsBackgroundWork) return false;
    const background = yield* Effect.result(client.holdsBackgroundWork(externalThreadId));
    return Result.isFailure(background) || background.success;
  }).bind(this);

  #threadOpenOnOtherClient(externalThreadId: string, client: AgentClient): boolean {
    const open = this.#conversation.openClientFor(externalThreadId);
    return open !== undefined && open !== client && open.running;
  }

  #agentOnThread(agentId: string, threadId: string): AgentSummary | undefined {
    const agent = this.#store.get(agentId);
    return agent && this.#threadAgent(agent, threadId);
  }

  #agentOnSession(agentId: string, externalThreadId: string): AgentSummary | undefined {
    return this.#agentOnThread(agentId, this.#conversation.publicThreadId(agentId, externalThreadId));
  }

  #reserveCacheExpiryCompaction(agentId: string, externalThreadId: string): boolean {
    const agent = this.#agentOnSession(agentId, externalThreadId);
    if (
      !agent ||
      !this.#providers.agentClientRunning(agent) ||
      !this.#providers.clientForAgent(agent) ||
      !this.#mayCompactBeforeCacheExpiry(agentId, externalThreadId)
    )
      return false;
    return this.#compaction.reserve(agentId, externalThreadId, true, null, "cacheExpiry");
  }

  #mayCompactBeforeCacheExpiry(agentId: string, externalThreadId: string): boolean {
    const agent = this.#agentOnSession(agentId, externalThreadId);
    if (!agent) return false;
    const client = this.#providers.clientForAgent(agent);
    if (
      (client?.contextCompaction ?? this.#compactionMode(agent)) === "handoff" ||
      (client !== null && this.#threadOpenOnOtherClient(externalThreadId, client))
    )
      return false;
    const threadId = this.#conversation.publicThreadId(agentId, externalThreadId);
    if (this.#store.database.activeProviderSession(threadId, agent.provider)?.externalSessionId !== externalThreadId)
      return false;
    const taskId = this.#tasks.taskForThread(threadId);
    const main = threadId === agent.threadId;
    const task = taskId !== null && !this.#tasks.isRoutineThreadId(threadId);
    const channel = this.channels.store.channelForThread(threadId) !== null;
    if (!main && !task && !channel) return false;
    return !(
      !this.#usageLimits.mayDrain(agentId) ||
      this.#mailbox.hasUnfinishedDelivery(agentId) ||
      this.#compaction.heldThreads(agentId).length > 0 ||
      this.#conversation.loadedExecutionSnapshot(threadId)?.activeTurnId ||
      this.#conversation.workingSnapshot(agentId)?.activeTurnId ||
      this.#store.database.readActiveTurnId(agentId, threadId) ||
      (main && this.#threads.mainContextBusy(agent)) ||
      (task && taskId !== null && this.#mailbox.taskBusy(agentId, taskId))
    );
  }

  readonly clearChannelContext = Effect.fn("AgentService.clearChannelContext")(function* (
    this: AgentService,
    channelId: string,
    person: { id: string; name: string },
  ) {
    yield* this.channels.clearContext(channelId, person, {
      busy: (contexts) => {
        const agents = new Map(this.#store.list().map((agent) => [agent.id, agent]));
        return contexts.some(({ agentId, threadId }) => this.#channelSessionBusy(agents.get(agentId), threadId));
      },
      end: (threadIds) =>
        Effect.forEach(threadIds, (threadId) => this.#threads.endThreadContext(threadId), { discard: true }),
    });
  }, Effect.uninterruptible).bind(this);

  readonly deleteChannelHistory = Effect.fn("AgentService.deleteChannelHistory")(function* (
    this: AgentService,
    channelId: string,
    providerHistory: ProviderHistoryChoice = "delete",
  ) {
    const deleted: DeletedChat[] = [];
    yield* this.channels.deleteHistory(channelId, {
      busy: (contexts) => {
        const agents = new Map(this.#store.list().map((agent) => [agent.id, agent]));
        return contexts.some(({ agentId, threadId }) => this.#channelSessionBusy(agents.get(agentId), threadId));
      },
      forget: (contexts) =>
        Effect.forEach(
          contexts,
          ({ agentId, threadId }) =>
            Effect.gen({ self: this }, function* () {
              const sessions = yield* channelSync(() => this.#deleteChannelThreadHistory(agentId, threadId));
              deleted.push({ agentId, sessions });
              this.#turn.fileHistory.forgetThread(threadId);
              yield* this.#threads.endThreadContext(threadId);
              yield* channelSync(() => this.#store.database.closeDeletedProviderSessions(sessions));
              yield* this.#deleteHistorySessionFiles(sessions);
            }),
          { discard: true },
        ),
    });
    if (providerHistory === "delete") yield* this.#removal.deleteChatHistory(deleted);
  }, Effect.uninterruptible).bind(this);

  #deleteChannelThreadHistory(agentId: string, threadId: string): ProviderSession[] {
    const revision = this.#store.database.deleteThreadHistory({ agentId, threadId });
    this.#conversation.forgetDeletedHistory(threadId);
    const loaded = this.#conversation.executionSnapshot(threadId);
    if (loaded) {
      const snapshot = { ...loaded, messages: [], revision };
      this.#conversation.setSnapshot(agentId, snapshot);
      this.#conversation.publishConversation(snapshot);
    }
    return this.#store.database.listProviderSessions(threadId);
  }

  #channelSessionBusy(agent: AgentSummary | undefined, threadId: string): boolean {
    if (!agent) return false;
    if (
      this.#conversation.loadedExecutionSnapshot(threadId)?.activeTurnId ||
      this.#store.database.readActiveTurnId(agent.id, threadId)
    )
      return true;
    return this.#sessionHeld(agent, threadId);
  }

  #sessionHeld(agent: AgentSummary, threadId: string): boolean {
    const session = this.#store.database.activeProviderSession(threadId, agent.provider);
    return session !== null && this.#compaction.heldThreads(agent.id).includes(session.externalSessionId);
  }

  #compactingChatThreads(): Array<{ id: string; threadId: string }> {
    const heldAgentIds = this.#compaction.heldAgentIds();
    if (heldAgentIds.size === 0) return [];
    return [...this.channels.store.executionThreads(), ...this.messaging.store.executionThreads()].filter(
      ({ id, threadId }) => {
        const agent = heldAgentIds.has(id) ? this.#store.get(id) : undefined;
        return agent !== undefined && this.#sessionHeld(agent, threadId);
      },
    );
  }

  readonly compactChannelContext = Effect.fn("AgentService.compactChannelContext")(function* (
    this: AgentService,
    channelId: string,
  ) {
    const contexts = yield* this.channels.compactTargets(channelId);
    const { candidates: found } = yield* lifecycleStep("find channel compact members", () =>
      this.#channelCompactCandidates(channelId, contexts),
    );
    yield* Effect.forEach(
      new Set(found.map(({ agentId }) => agentId)),
      (agentId) => this.#startStoppedClientToCompact(this.#store.get(agentId)),
      { discard: true },
    );
    const sessions = yield* lifecycleStep("compact channel context", () => {
      const { agents, candidates } = this.#channelCompactCandidates(channelId, contexts);
      for (const { agentId, threadId, externalSessionId } of candidates)
        this.#conversation.bindThread(externalSessionId, agentId, threadId);
      const reserved = candidates.filter(({ agentId, externalSessionId }) =>
        this.#compaction.reserve(agentId, externalSessionId, true),
      );
      if (!reserved.length) throw new ContextCompactRefusedError(this.#channelCompactRefusal(candidates, agents));
      return reserved;
    });
    const starts = yield* Effect.forEach(
      sessions,
      ({ agentId, externalSessionId }) =>
        this.#compaction.request(agentId, externalSessionId).pipe(Effect.map((start) => ({ agentId, start }))),
      { concurrency: "unbounded" },
    );
    if (!starts.some(({ start }) => start === "started"))
      return yield* lifecycleStep("refuse channel compaction", () => {
        throw new ContextCompactRefusedError(channelCompactStartRefusal(starts.map(({ start }) => start)));
      });
    for (const { agentId, start } of starts)
      if (start === "providerUnavailable" || start === "sessionUnavailable")
        this.#emitError(
          "context_compaction_failed",
          sourceText("error.backend.channelMemberCompactNotStarted"),
          agentId,
        );
  }, Effect.uninterruptible).bind(this);

  #channelCompactCandidates(
    channelId: string,
    contexts: ReadonlyArray<{ agentId: string; threadId: string }>,
  ): {
    agents: Map<string, AgentSummary>;
    candidates: Array<{ agentId: string; threadId: string; externalSessionId: string }>;
  } {
    const agents = new Map(this.#store.list().map((agent) => [agent.id, agent]));
    const candidates = contexts.flatMap(({ agentId, threadId }) => {
      const agent = agents.get(agentId);
      const session = agent ? this.#store.database.activeProviderSession(threadId, agent.provider) : null;
      return agent && session ? [{ agentId, threadId, externalSessionId: session.externalSessionId }] : [];
    });
    if (
      this.channels.compactionBlocked(channelId) ||
      candidates.some(({ agentId, threadId }) => this.#channelSessionBusy(agents.get(agentId), threadId))
    )
      throw new ContextCompactRefusedError(sourceText("error.backend.channelWaitBeforeCompact"));
    return { agents, candidates };
  }

  #channelCompactRefusal(
    candidates: ReadonlyArray<{ agentId: string }>,
    agents: ReadonlyMap<string, AgentSummary>,
  ): string {
    if (!candidates.length) return sourceText("error.backend.channelCompactNoSession");
    const onRequest = candidates
      .map(({ agentId }) => agents.get(agentId))
      .filter((agent): agent is AgentSummary => agent !== undefined && this.#mayCompactOnRequest(agent));
    if (!onRequest.length) return sourceText("error.backend.channelCompactNotSupported");
    return sourceText(
      onRequest.some((agent) => !this.#providers.agentClientRunning(agent))
        ? "error.backend.channelCompactProviderUnavailable"
        : "error.backend.channelCompactUnavailable",
    );
  }

  channelCompactAvailable(channelId: string): boolean {
    const members = new Set(this.channels.store.get(channelId).members.map((member) => member.agentId));
    return this.#store.list().some((agent) => members.has(agent.id) && this.#mayCompactOnRequest(agent));
  }

  #mayCompactOnRequest(agent: AgentSummary): boolean {
    const mode = this.#compactionMode(agent);
    return mode === undefined || compactsOnRequest(mode);
  }

  #compactionMode(agent: AgentSummary): AgentClient["contextCompaction"] {
    return this.#providers.lastCompactionMode(agent) ?? fixedContextCompaction(agent.provider);
  }

  #startRequestedNewChat(agentId: string, queuedRuns: readonly string[] = []): Effect.Effect<NewChatStart> {
    if (!this.#requestedNewChats.has(agentId)) return Effect.succeed("failed");
    const agent = this.#store.get(agentId);
    const run = this.#routineRunOfNewChat(agentId);
    if (!agent || !agentNewChatAllowed(agent, this.#store.agentDefaults()) || run === "stopped") {
      this.#requestedNewChats.delete(agentId);
      return Effect.succeed("failed");
    }
    if (run === "open") return Effect.succeed("waiting");
    const startNewChat = this.clearAgentContext(agentId, queuedRuns).pipe(
      Effect.map((): "started" => {
        this.#requestedNewChats.delete(agentId);
        logger.info(`Agent ${agentId} started a new chat.`);
        return "started";
      }),
      Effect.catch((failure) =>
        Effect.sync((): "waiting" | "failed" => {
          if (failure.cause instanceof ContextResetBusyError) return "waiting";
          this.#requestedNewChats.delete(agentId);
          this.#emitError("agent_new_chat_failed", failure.cause, agentId);
          return "failed";
        }),
      ),
    );
    return this.#threads
      .runsBackgroundWorkIn(agent.threadId ? [agent.threadId] : [])
      .pipe(Effect.flatMap((background) => (background ? Effect.succeed<NewChatStart>("waiting") : startNewChat)));
  }

  readonly #startRequestedChannelContext = Effect.fn("AgentService.startRequestedChannelContext")(function* (
    this: AgentService,
    agentId: string,
    channelId: string,
  ) {
    const taskId = this.#requestedChannelContexts.get(agentId)?.get(channelId);
    if (taskId === undefined) return;
    const agent = this.#store.get(agentId);
    const context = this.channels.store.contexts(channelId).find((item) => item.agentId === agentId);
    const state =
      agent && context && agentNewChatAllowed(agent, this.#store.agentDefaults())
        ? this.channels.contextRequestState(channelId, agentId, taskId)
        : "stopped";
    if (state === "stopped" || !context) {
      this.#dropChannelContextRequest(agentId, channelId);
      return;
    }
    if (state === "open" || this.#channelSessionBusy(agent, context.threadId)) return;
    if (yield* this.#threads.runsBackgroundWorkIn([context.threadId])) return;
    yield* this.#threads.endThreadContext(context.threadId);
    this.#dropChannelContextRequest(agentId, channelId);
    logger.info("An agent started a new context in a channel.", { agentId, channelId });
  }, Effect.uninterruptible);

  #dropChannelContextRequest(agentId: string, channelId: string): void {
    const requests = this.#requestedChannelContexts.get(agentId);
    requests?.delete(channelId);
    if (requests?.size === 0) this.#requestedChannelContexts.delete(agentId);
  }

  resolveChannelImage(channelId: string): ChannelImageFile | null {
    if (!this.channels.store.exists(channelId)) return null;
    return this.channels.images.resolve(this.channels.store.get(this.channels.store.parentId(channelId)));
  }

  resolveAvatar(agentId: string): { path: string; mimeType: AvatarImageInput["mimeType"]; version: string } | null {
    return this.#store.resolveAvatar(agentId);
  }

  resolveSharedFile(
    inputPath: string,
    options?: { allowDirectory?: boolean; followLinks?: boolean },
  ): Effect.Effect<ResolvedSharedFile, AgentLifecycleFailed> {
    return resolveSharedFile(this.#store.sharedRoot, inputPath, options).pipe(toLifecycleFailed("resolveSharedFile"));
  }

  readonly resolveWorkspaceFile = Effect.fn("AgentService.resolveWorkspaceFile")(function* (
    this: AgentService,
    agentId: string,
    inputPath: string,
  ) {
    const agent = yield* lifecycleStep("find workspace agent", () => this.#agentForFile(agentId));
    return yield* resolveWorkspaceFile(agent, inputPath).pipe(toLifecycleFailed("resolve workspace file"));
  }).bind(this);

  readonly resolveLocalWorkspaceFile = Effect.fn("AgentService.resolveLocalWorkspaceFile")(function* (
    this: AgentService,
    agentId: string,
    inputPath: string,
    options: { exactPath?: boolean } = {},
  ) {
    const agent = yield* lifecycleStep("find workspace agent", () => this.#agentForFile(agentId));
    return yield* resolveWorkspaceFile(
      agent,
      inputPath,
      options.exactPath
        ? { ...localWorkspaceAccess(agent), exactPath: true }
        : {
            ...userViewAccess(agent),
            fileHistory: this.#turn.fileHistory.paths(agent.id, agent.threadId),
            workFolders: this.#turn.fileHistory.folders(agent.id, agent.threadId),
          },
    ).pipe(toLifecycleFailed("resolve local workspace file"));
  }).bind(this);

  readonly findWorkspacePath = Effect.fn("AgentService.findWorkspacePath")(function* (
    this: AgentService,
    agentId: string,
    inputPath: string,
  ) {
    const agent = yield* lifecycleStep("find workspace agent", () => this.#agentForFile(agentId));
    return yield* findWorkspacePath(agent, inputPath).pipe(toLifecycleFailed("find workspace path"));
  }).bind(this);

  readonly listWorkspaceDirectory = Effect.fn("AgentService.listWorkspaceDirectory")(function* (
    this: AgentService,
    agentId: string,
    inputPath: string,
  ) {
    const agent = yield* lifecycleStep("find workspace agent", () => this.#agentForFile(agentId));
    return yield* listWorkspaceDirectory(agent, inputPath).pipe(toLifecycleFailed("list workspace directory"));
  }).bind(this);

  readonly listLocalWorkspaceDirectory = Effect.fn("AgentService.listLocalWorkspaceDirectory")(function* (
    this: AgentService,
    agentId: string,
    inputPath: string,
  ) {
    const agent = yield* lifecycleStep("find workspace agent", () => this.#agentForFile(agentId));
    return yield* listWorkspaceDirectory(agent, inputPath, userViewAccess(agent)).pipe(
      toLifecycleFailed("list local workspace directory"),
    );
  }).bind(this);

  #agentForFile(agentId: string): AgentSummary {
    const agent = this.#store.get(agentId);
    if (!agent) throw new Error(sourceText("error.agent.unknown", { id: agentId }));
    return agent;
  }

  isDeletingAgent(agentId: string): boolean {
    return this.#removal.deleting().has(agentId);
  }

  ensureAgentDeletable(agentId: string): Effect.Effect<void, AgentLifecycleFailed> {
    return this.#removal.ensureDeletable(agentId).pipe(toLifecycleFailed("deleteAgent"));
  }

  deleteAgent(
    agentId: string,
    providerHistory: ProviderHistoryChoice = "delete",
  ): Effect.Effect<void, AgentLifecycleFailed> {
    return this.#removal.delete(agentId, providerHistory).pipe(
      Effect.tap(() =>
        Effect.sync(() => {
          this.#stoppedTurns.delete(agentId);
          this.followUps.reconcile();
        }),
      ),
      toLifecycleFailed("deleteAgent"),
      Effect.andThen(this.#removeAgentMemoryApps(agentId)),
      Effect.andThen(this.#removeSharedStudioApp(agentId)),
      Effect.andThen(this.#removeCustomWidgets(agentId)),
    );
  }

  #removeCustomWidgets(agentId: string): Effect.Effect<void> {
    return Effect.suspend(() => this.#customWidgets?.removeAgent(agentId) ?? Effect.void).pipe(
      Effect.catch((failure) =>
        Effect.sync(() =>
          logger.warn("Could not remove the widgets of a deleted agent.", { agentId, error: failure.cause }),
        ),
      ),
    );
  }

  #removeSharedStudioApp(agentId: string): Effect.Effect<void> {
    return Effect.suspend(() => this.#studioShare?.removeAgent(agentId) ?? Effect.void).pipe(
      Effect.catch((failure) =>
        Effect.sync(() =>
          logger.warn("Could not remove the shared app of a deleted agent.", { agentId, error: failure.cause }),
        ),
      ),
    );
  }

  #removeAgentMemoryApps(agentId: string): Effect.Effect<void> {
    return Effect.suspend(() => {
      const ids = new Set(AGENT_MEMORY_APPS.map((app) => agentMemoryAppServerId(app, agentId)));
      const saved = this.#mcp.list().filter((config) => ids.has(config.id));
      return Effect.forEach(
        saved,
        (config) =>
          this.#mcp
            .remove({ mcpServerId: config.id })
            .pipe(
              Effect.catch((failure) =>
                Effect.sync(() =>
                  logger.warn("Could not remove the memory app of a deleted agent.", { agentId, error: failure.cause }),
                ),
              ),
            ),
        { discard: true },
      );
    });
  }

  #deleteAgentAndPlaces(agentId: string): Effect.Effect<void, AgentLifecycleFailed> {
    return this.deleteAgent(agentId).pipe(
      Effect.andThen(() =>
        Effect.all([
          this.#sidebarLayout?.removeAgent(agentId) ?? Effect.void,
          this.#libraryFolders?.removeAgent(agentId) ?? Effect.void,
          this.#dashboard?.removeAgent(agentId) ?? Effect.void,
          this.#dashboardPages?.removeAgent(agentId) ?? Effect.void,
        ]).pipe(
          Effect.catch((failure) =>
            Effect.sync(() =>
              logger.warn("Could not remove the places of a deleted agent.", { agentId, error: failure.cause }),
            ),
          ),
        ),
      ),
      Effect.asVoid,
    );
  }

  readonly #removeLeftFolders = Effect.fn("AgentService.removeLeftFolders")(
    function* (this: AgentService) {
      if (!this.#providers.isReady()) return;
      for (const folder of yield* this.#store.leftFolders.list()) {
        if (this.#stopping) return;
        if (!this.#folderHeld(folder.providers)) yield* this.#removeLeftFolder(folder);
      }
    },
    Effect.catch((failure) =>
      Effect.sync(() => logger.warn("Could not check the folders of deleted agents.", toLogValue(failure.cause))),
    ),
  );

  readonly #removeLeftFolder = Effect.fn("AgentService.removeLeftFolder")(function* (
    this: AgentService,
    folder: LeftAgentFolder,
  ) {
    const first = yield* Effect.result(this.#store.removeLeftFolder(folder));
    if (Result.isSuccess(first) || folder.noticeShown) return;
    if (this.#folderHeld(folder.providers)) return;
    if (yield* this.#releaseFolderHolders(folder.providers, folder.workspacePath)) return;
    const second = yield* Effect.result(this.#store.removeLeftFolder(folder));
    if (Result.isSuccess(second)) return;
    yield* this.#store.leftFolders.save({ ...folder, noticeShown: true });
    logger.warn("Could not remove the folder of a deleted agent.", toLogValue(second.failure.cause));
    this.#emitError(
      "agent_folder_held",
      new Error(
        sourceText(
          isFolderAccessRefused(second.failure) ? "error.agent.deletedFolderRefused" : "error.agent.deletedFolderHeld",
        ),
      ),
    );
  });

  deleteChannel(channelId: string): Effect.Effect<void, AgentLifecycleFailed> {
    return this.channels.deleteChannel(channelId).pipe(toLifecycleFailed("deleteChannel"));
  }

  readonly initialize = Effect.fn("AgentService.initialize")(function* (
    this: AgentService,
    options: {
      heldRoutines?: RoutineHoldWindow | undefined;
      closedPeriod?: ClosedPeriod | undefined;
      rosterLoaded?: Effect.Effect<void> | undefined;
      beforeProviderStart?: Effect.Effect<void> | undefined;
    } = {},
  ) {
    this.#stopping = false;
    this.#providers.cleanOpenCodeToolLists();
    yield* this.#store.initialize().pipe(toLifecycleFailed("initialize agent store"));
    this.#compaction.restoreUsage();
    yield* this.#mailbox.initialize().pipe(toLifecycleFailed("initialize mailbox"));
    yield* this.#mailbox.sweepExpiredDrafts().pipe(
      Effect.tapError((failure) =>
        Effect.sync(() => logger.warn("Old attachment drafts were not deleted.", toLogValue(failure.cause))),
      ),
      Effect.ignore,
      Effect.delay(KEPT_DRAFT_SWEEP_INTERVAL_MS),
      Effect.forever,
      Effect.forkIn(this.#scope),
    );
    yield* lifecycleStep("restore channel links", () => {
      const ownChatLinks = new Set(
        this.#store.list().flatMap((agent) => {
          const link = agent.threadId ? this.messaging.store.linkForThread(agent.threadId) : null;
          return link ? [link.linkId] : [];
        }),
      );
      this.#mailbox.useMessagingLane((agentId, linkId) => {
        const provider = this.#store.providerOf(agentId);
        return !ownChatLinks.has(linkId) && provider !== undefined && agentProviderDescriptor(provider).concurrentTurns;
      });
      this.#mcp.migrateCatalogRows();
      this.#channelRequestReturns.restore();
      this.channels.restoreDeliveryLinks();
      this.channels.removeDeletedMembers(new Set(this.#store.list().map((agent) => agent.id)));
    });
    yield* this.#threads.reconcileProviderSessionFiles().pipe(toLifecycleFailed("reconcile provider sessions"));
    yield* lifecycleStep("recover agent state", () => {
      this.#teammateQuestions.cancelFromEarlierRun();
      this.#boot.recoverPersistedTurns();
      this.#drain.retryRecentReplies();
      this.#tasks.recoverPendingArchives();
      this.#meet?.recoverInterrupted();
      this.#hostedSites.restore();
      const paused = this.#routines.pauseForAgentsHiddenBeforeWork();
      if (paused > 0)
        logger.info("Routines of agents hidden by an earlier version were turned off.", { count: paused });
      const startedAt = new Date();
      const heldRoutines = routineHoldUntilStart(options.heldRoutines, startedAt);
      this.#routines.skipMissed(startedAt, heldRoutines, options.closedPeriod);
      this.#channelRoutines.skipMissed(startedAt, heldRoutines, options.closedPeriod);
      this.#initialized = true;
      this.#memoryHold.start();
      this.#emitRuntimeSnapshot();
    });
    for (const { agentId, taskId, runs } of yield* lifecycleStep("recover routine threads", () =>
      this.#routines.cards.threadsToRecover(),
    )) {
      if (!runs.length) this.#tasks.archiveFinishedRoutine(agentId, taskId);
      for (const run of runs) {
        if (run.deliveryId && this.#mailbox.getDelivery(run.deliveryId)?.delivery.status === "completed")
          yield* this.#recoverRoutineReport(run.deliveryId);
      }
    }
    yield* this.#boot.backfillMessageSearch().pipe(Effect.forkIn(this.#scope));
    const stoppedChats = yield* this.#restartStops.load((agentId) => {
      const agent = this.#store.get(agentId);
      return agent && !agent.hiddenAt ? agent.threadId : null;
    });
    if (options.rosterLoaded) yield* options.rosterLoaded;
    if (options.beforeProviderStart) yield* options.beforeProviderStart;
    if (this.#stopping) return;
    const openCodeStartsLate = this.#providers.startsLate("opencode");
    const starting = yield* this.#providers
      .start()
      .pipe(toLifecycleFailed("start providers"), Effect.forkIn(this.#scope, { startImmediately: true }));
    const started = yield* Fiber.await(starting);
    if (this.#stopping) return;
    yield* started;
    yield* lifecycleStep("publish queues", () => {
      for (const agent of this.#store.list()) this.#mailboxSync.emitQueue(agent.id);
    });
    for (const agent of this.#store.list())
      for (const taskId of this.#tasks.openTaskIds(agent.id))
        if (openCodeStartsLate) this.#tasksToRelease.set(taskId, agent.id);
        else yield* this.#tasks.releaseAfterLostWork(taskId);
    yield* this.#releaseLostTasks();
    if (openCodeStartsLate) yield* this.#releaseTasksOfFailedStart().pipe(Effect.forkIn(this.#scope));
    yield* this.#routines.resumePendingRuns(this.#forkRoutineRun).pipe(toLifecycleFailed("resume agent routines"));
    yield* this.#channelRoutines
      .resumePendingRuns(this.#forkRoutineRun)
      .pipe(toLifecycleFailed("resume channel routines"));
    yield* this.#wakeAgentsAfterRestart(stoppedChats).pipe(Effect.forkIn(this.#scope));
    yield* lifecycleStep("arm routines", () => {
      this.#routineReports.restore();
      this.#channelRoutines.reconcileAll();
      this.followUps.resumeLimitedReviews();
      this.#routineTimer.arm();
    });
    yield* Effect.try({
      try: () => this.#archiveIdleThreads(),
      catch: (cause) => cause,
    }).pipe(
      Effect.tapError((cause) => Effect.sync(() => logger.warn("Idle threads were not archived.", toLogValue(cause)))),
      Effect.ignore,
      Effect.repeat(Schedule.spaced(IDLE_THREAD_SWEEP_INTERVAL_MS)),
      Effect.forkIn(this.#scope),
    );
    yield* this.runRetention().pipe(
      Effect.repeat(Schedule.spaced(RETENTION_INTERVAL)),
      Effect.delay(RETENTION_FIRST_RUN),
      Effect.forkIn(this.#scope),
    );
  }).bind(this);

  setPreferredProvider(
    provider: AgentProvider,
    model: AgentModelId | null = null,
    effort?: AgentReasoningEffort,
  ): Effect.Effect<void, AgentLifecycleFailed> {
    return this.#providers.setPreferredProvider(provider, this.#initialized, model, effort);
  }

  setProviderOn(provider: AgentProvider, on: boolean): Effect.Effect<AgentStatus, AgentLifecycleFailed> {
    const change = () => this.#providers.setProviderOn(provider, on);
    return this.#providerUseChanges.withPermit(on ? change() : this.#endpoints.runExclusive(change)).pipe(
      Effect.tap((changed) => (on && changed ? this.#providers.startInBackground(provider) : Effect.void)),
      Effect.map(() => this.#providers.status()),
      Effect.uninterruptible,
      toLifecycleFailed("setProviderOn"),
    );
  }

  refreshProviders(options: { automatic: boolean }): Effect.Effect<AgentStatus, AgentLifecycleFailed> {
    return this.#providers.refreshProviders(options).pipe(toLifecycleFailed("refreshProviders"));
  }

  refreshProvider(provider: AgentProvider): Effect.Effect<AgentStatus, AgentLifecycleFailed> {
    return this.#providers.refreshProvider(provider).pipe(toLifecycleFailed("refreshProvider"));
  }

  recheckMissingProviders(): Effect.Effect<AgentStatus> {
    return this.#providers.recheckMissingProviders({});
  }

  providerSpawnSettingsChanged(provider: AgentProvider): Effect.Effect<AgentStatus, AgentLifecycleFailed> {
    return Effect.suspend(() => {
      this.#clientsBeforeVariables.set(provider, this.#providers.currentClient(provider));
      return this.#providers
        .spawnSettingsChanged(provider)
        .pipe(
          Effect.ensuring(Effect.suspend(() => this.#releaseLimitsOfReplacedClients())),
          toLifecycleFailed("providerSpawnSettingsChanged"),
        );
    });
  }

  #releaseLimitsOfReplacedClients(): Effect.Effect<void> {
    const replaced = [...this.#clientsBeforeVariables].flatMap(([provider, before]) => {
      const client = this.#providers.currentClient(provider);
      return client && client !== before ? [provider] : [];
    });
    for (const provider of replaced) this.#clientsBeforeVariables.delete(provider);
    return Effect.forEach(replaced, (provider) => this.#usageLimits.variablesChanged(provider), { discard: true });
  }

  restartProvider(provider: AgentProvider): Effect.Effect<AgentStatus, AgentLifecycleFailed> {
    this.#delegatedSubagents.evictProvider(provider);
    return this.#providers.restartProviderWhenIdle(provider).pipe(toLifecycleFailed("restartProvider"));
  }

  chooseInstalledCli(provider: AgentProvider, installed: boolean): Effect.Effect<AgentStatus, AgentLifecycleFailed> {
    return this.#providers.chooseInstalledCli(provider, installed).pipe(toLifecycleFailed("chooseInstalledCli"));
  }

  cancelProviderRestart(provider: AgentProvider): AgentStatus {
    return this.#providers.cancelProviderRestart(provider);
  }

  connectProvider(
    provider: AgentProvider,
    openExternal: (url: string) => Promise<void>,
    region: SignInRegion = "global",
  ): Effect.Effect<AgentStatus, AgentLifecycleFailed> {
    return this.#providers.connectProvider(provider, openExternal, region).pipe(toLifecycleFailed("connectProvider"));
  }

  connectProviderAccount(
    provider: AgentProvider,
    accountId: string | null,
    openExternal: (url: string) => Promise<void>,
  ): Effect.Effect<AgentStatus, AgentLifecycleFailed> {
    return this.#providers
      .connectProviderAccount(provider, accountId, openExternal)
      .pipe(toLifecycleFailed("connectProviderAccount"));
  }

  startProviderAccountCodeLogin(
    provider: AgentProvider,
    accountId: string | null,
  ): Effect.Effect<ProviderAccountCodeLoginStart, AgentLifecycleFailed> {
    return this.#providers
      .startProviderAccountCodeLogin(provider, accountId)
      .pipe(toLifecycleFailed("connectProviderAccount"));
  }

  submitProviderAccountCodeLogin(provider: AgentProvider, accountId: string, code: string): void {
    this.#providers.submitProviderAccountCodeLogin(provider, accountId, code);
  }

  providerAccountCodeLoginStatus(provider: AgentProvider, accountId: string): ProviderAccountCodeLoginStatus {
    return this.#providers.providerAccountCodeLoginStatus(provider, accountId);
  }

  connectProviderAccountKey(
    provider: AgentProvider,
    accountId: string | null,
    key: string,
  ): Effect.Effect<AgentStatus, AgentLifecycleFailed> {
    this.#delegatedSubagents.evictProvider(provider);
    return this.#providers
      .connectProviderAccountKey(provider, accountId, key)
      .pipe(toLifecycleFailed("connectProviderAccount"));
  }

  signInProviderAccountOnHost(
    provider: AgentProvider,
    accountId: string | null,
    openPage: (url: string) => Promise<void>,
    atHost = false,
  ): Effect.Effect<void, AgentLifecycleFailed> {
    return this.#providers
      .signInProviderAccountOnHost(provider, accountId, openPage, atHost)
      .pipe(toLifecycleFailed("signInProviderAccountOnHost"));
  }

  cancelProviderAccountSignIn(
    provider: AgentProvider,
    accountId: string,
  ): Effect.Effect<AgentStatus, AgentLifecycleFailed> {
    return this.#providers
      .cancelProviderAccountSignIn(provider, accountId)
      .pipe(toLifecycleFailed("cancelProviderAccountSignIn"));
  }

  renameProviderAccount(
    provider: AgentProvider,
    accountId: string,
    label: string | null,
  ): Effect.Effect<AgentStatus, AgentLifecycleFailed> {
    return this.#providers
      .renameProviderAccount(provider, accountId, label)
      .pipe(toLifecycleFailed("renameProviderAccount"));
  }

  setProviderAccountPool(
    provider: AgentProvider,
    enabled: boolean,
    leftOut: readonly string[],
    strategy?: ProviderAccountPoolStrategy,
  ): Effect.Effect<AgentStatus, AgentLifecycleFailed> {
    return this.#providers.setProviderAccountPool(provider, enabled, leftOut, strategy).pipe(
      Effect.map(() => {
        this.#poolReads.delete(provider);
        this.#refreshPoolInUse(provider);
        if (enabled) this.#readUsageWhenStale(provider);
        for (const agent of this.#store.list())
          if (agentModelChoice(agent).provider === provider && this.#leavesOutAccountWithWork(agent))
            this.#drain.scheduleDrain(agent.id);
        return this.getStatus();
      }),
      toLifecycleFailed("setProviderAccountPool"),
    );
  }

  setLiveVoiceAccount(accountId: string | null): Effect.Effect<AgentStatus, AgentLifecycleFailed> {
    return this.#providers.setLiveVoiceAccount(accountId).pipe(
      Effect.map(() => this.getStatus()),
      toLifecycleFailed("setLiveVoiceAccount"),
    );
  }

  liveVoiceAccount(): string | null {
    return this.#providers.liveVoiceAccount();
  }

  providerAccountModelsRevision(): number {
    return this.#providers.accountModelsRevision();
  }

  #liveVoiceAccountId(agent: Pick<AgentSummary, "provider" | "providerAccountId"> | undefined): string | undefined {
    const agentAccount = agent?.provider === "codex" ? agent.providerAccountId : undefined;
    const ownAccount = agentAccount === DEFAULT_PROVIDER_ACCOUNT_ID ? undefined : agentAccount;
    const planAccount = this.#providers.codexPlanAccountInPlaceOfKey();
    const chosen = this.#providers.liveVoiceAccount();
    const usableChoice = planAccount && chosen === DEFAULT_PROVIDER_ACCOUNT_ID ? null : chosen;
    return usableChoice ?? ownAccount ?? planAccount ?? agentAccount;
  }

  providerUsageResets(provider: AgentProvider): Effect.Effect<ProviderUsageResets[]> {
    return this.#providers.usageResets(provider);
  }

  readonly resetProviderUsage = Effect.fn("AgentService.resetProviderUsage")(function* (
    this: AgentService,
    provider: AgentProvider,
    accountId: string,
  ) {
    const outcome = yield* this.#providers
      .resetUsage(provider, accountId)
      .pipe(toLifecycleFailed("resetProviderUsage"));
    if (outcome === "reset" || outcome === "nothingToReset")
      yield* this.#usageLimits.accountReset(provider, accountId === DEFAULT_PROVIDER_ACCOUNT_ID ? null : accountId);
    return outcome;
  }).bind(this);

  removeProviderAccount(provider: AgentProvider, accountId: string): Effect.Effect<AgentStatus, AgentLifecycleFailed> {
    this.#delegatedSubagents.evictProvider(provider);
    return this.#endpoints
      .runExclusive(() =>
        Effect.gen({ self: this }, function* () {
          if (!this.#removalMayWait(provider, accountId))
            return yield* this.#removeIdleProviderAccount(provider, accountId);
          yield* this.#removeProviderAccountAfterTurns(provider, accountId);
          return this.getStatus();
        }),
      )
      .pipe(toLifecycleFailed("removeProviderAccount"));
  }

  #removalMayWait(provider: AgentProvider, accountId: string): boolean {
    return (
      accountId !== DEFAULT_PROVIDER_ACCOUNT_ID &&
      !this.#hasSavedKeyFor(provider, accountId) &&
      this.#providers.hasProviderAccount(provider, accountId) &&
      this.#providerAccountBusy(provider, accountId)
    );
  }

  #hasSavedKeyFor(provider: AgentProvider, accountId: string): boolean {
    return provider === "claude" && accountId === CLAUDE_API_KEY_ACCOUNT_ID && this.#providers.hasProviderKey(provider);
  }

  #agentsOnProviderAccount(provider: AgentProvider, accountId: string): AgentSummary[] {
    return this.#store
      .list()
      .filter((agent) => agent.provider === provider && agentProviderAccount(agent) === accountId);
  }

  #deliveryBlocksProviderChange(agentId: string, move: ModelMove | null): boolean {
    if (move !== null || !this.#usageLimits.mayDrain(agentId)) return this.#mailbox.hasStartedDelivery(agentId);
    return this.#mailbox.hasUnfinishedDelivery(agentId);
  }

  #providerAccountBusy(provider: AgentProvider, accountId: string): boolean {
    return (
      this.#drain.runsTurnOnAccount(provider, accountId) ||
      this.#agentsOnProviderAccount(provider, accountId).some(
        ({ id }) => this.#runsTurn(id) || this.#deliveryBlocksProviderChange(id, null),
      )
    );
  }

  readonly #moveQueuedRuntimesOffAccount = Effect.fn("AgentService.moveQueuedRuntimesOffAccount")(function* (
    this: AgentService,
    provider: AgentProvider,
    accountId: string,
  ) {
    const queued = this.#store
      .list()
      .filter(
        (agent) =>
          agent.pendingRuntime?.provider === provider && agentProviderAccount(agent.pendingRuntime) === accountId,
      );
    for (const agent of queued)
      if (agent.pendingRuntime)
        yield* this.#store.updateAgent({
          agentId: agent.id,
          pendingRuntime: {
            ...agent.pendingRuntime,
            providerAccountId: undefined,
            ...this.#modelForAccount(agent.pendingRuntime, undefined),
          },
        });
    if (queued.length > 0) this.#emit({ type: "agents-changed", agents: this.listAgents() });
  });

  #accountReferenceUpdates(
    gone: (provider: AgentProvider, accountId: string) => boolean,
  ): Parameters<AgentStore["updateAgent"]>[0][] {
    const onGoneAccount = (choice: AgentModelChoice) =>
      choice.providerAccountId !== undefined && gone(choice.provider, choice.providerAccountId);
    const updates: Parameters<AgentStore["updateAgent"]>[0][] = [];
    for (const agent of this.#store.list()) {
      const backups = agent.backupModels;
      const order = backups?.order.filter((choice) => !onGoneAccount(choice));
      const returnTo = agent.usageLimitReturn;
      const dropBackups = backups !== undefined && order !== undefined && order.length < backups.order.length;
      const moveReturn = returnTo !== undefined && onGoneAccount(returnTo);
      if (!dropBackups && !moveReturn) continue;
      updates.push({
        agentId: agent.id,
        ...(dropBackups ? { backupModels: backups.automatic || order.length > 0 ? { ...backups, order } : null } : {}),
        ...(moveReturn
          ? {
              usageLimitReturn: {
                ...returnTo,
                providerAccountId: undefined,
                ...this.#modelForAccount(returnTo, undefined),
              },
            }
          : {}),
      });
    }
    return updates;
  }

  readonly #writeAccountReferenceUpdates = Effect.fn("AgentService.writeAccountReferenceUpdates")(function* (
    this: AgentService,
    updates: readonly Parameters<AgentStore["updateAgent"]>[0][],
  ) {
    if (updates.length === 0) return;
    for (const update of updates) yield* this.#store.updateAgent(update);
    this.#emit({ type: "agents-changed", agents: this.listAgents() });
  });

  readonly #removeIdleProviderAccount = Effect.fn("AgentService.removeIdleProviderAccount")(function* (
    this: AgentService,
    provider: AgentProvider,
    accountId: string,
  ) {
    const agents = this.#agentsOnProviderAccount(provider, accountId);
    yield* lifecycleStep("check provider account", () => {
      if (this.#providerAccountBusy(provider, accountId)) throw new Error(sourceText("error.provider.accountInUse"));
    });
    for (const agent of agents)
      yield* this.#applyAgentUpdate({
        agentId: agent.id,
        providerAccountId: null,
        ...this.#modelForAccount({ ...agent, provider }, undefined),
      });
    yield* this.#moveQueuedRuntimesOffAccount(provider, accountId);
    const referenceUpdates = this.#accountReferenceUpdates(
      (choiceProvider, choiceAccount) => choiceProvider === provider && choiceAccount === accountId,
    );
    const removed = yield* this.#providers.removeProviderAccount(provider, accountId);
    yield* this.#writeAccountReferenceUpdates(referenceUpdates);
    yield* lifecycleStep("move routines and threads off a provider account", () => {
      this.#routineModels.leaveAccount(provider, accountId);
      this.#threadModels.leaveAccount(provider, accountId);
    });
    return removed;
  });

  readonly #removeProviderAccountAfterTurns = Effect.fn("AgentService.removeProviderAccountAfterTurns")(function* (
    this: AgentService,
    provider: AgentProvider,
    accountId: string,
  ) {
    if (this.#providers.accountRemoving(provider, accountId)) return;
    this.#providers.setAccountRemoving(provider, accountId, true);
    for (const agent of this.#agentsOnProviderAccount(provider, accountId))
      yield* this.#applyAgentUpdate(
        { agentId: agent.id, providerAccountId: null, ...this.#modelForAccount({ ...agent, provider }, undefined) },
        undefined,
        null,
        true,
      ).pipe(
        Effect.catch((failure) =>
          Effect.sync(() =>
            logger.warn("An agent did not move off a provider account that waits for removal.", {
              agentId: agent.id,
              error: failure.cause,
            }),
          ),
        ),
      );
    yield* this.#moveQueuedRuntimesOffAccount(provider, accountId);
    this.#refreshPoolInUse(provider);
    const removeIfIdle = this.#endpoints.runExclusive(() =>
      Effect.gen({ self: this }, function* () {
        if (!this.#providers.hasProviderAccount(provider, accountId)) return true;
        if (this.#hasSavedKeyFor(provider, accountId)) return true;
        if (this.#providerAccountBusy(provider, accountId)) return false;
        yield* this.#removeIdleProviderAccount(provider, accountId);
        return true;
      }),
    );
    const removeWhenIdle = Effect.suspend(() =>
      this.#providers.hasProviderAccount(provider, accountId) &&
      !this.#hasSavedKeyFor(provider, accountId) &&
      this.#providerAccountBusy(provider, accountId)
        ? Effect.succeed(false)
        : removeIfIdle,
    );
    yield* Effect.sleep(PROVIDER_ACCOUNT_REMOVAL_POLL_MS).pipe(
      Effect.andThen(removeWhenIdle),
      Effect.repeat({ until: (removed) => removed }),
      Effect.catch((failure) =>
        Effect.sync(() =>
          logger.warn("A provider account that waited for running turns was not removed.", {
            provider,
            error: failure,
          }),
        ),
      ),
      Effect.ensuring(
        Effect.sync(() => {
          this.#providers.setAccountRemoving(provider, accountId, false);
          this.#refreshPoolInUse(provider);
        }),
      ),
      Effect.forkIn(this.#scope, { startImmediately: true }),
    );
  });

  readonly signOutProvider = Effect.fn("AgentService.signOutProvider")(function* (
    this: AgentService,
    provider: AgentProvider,
  ) {
    const status = yield* this.#providers.signOutProvider(provider).pipe(toLifecycleFailed("signOutProvider"));
    if (!this.#providers.ownSignedOut(provider)) return status;
    yield* this.#moveAgentsOffOwnSignIn(provider);
    return this.getStatus();
  }).bind(this);

  #readyAddedAccount(provider: AgentProvider): string | undefined {
    return this.getStatus()
      .providers?.find((row) => row.id === provider)
      ?.accounts?.find(
        (account) => account.id !== DEFAULT_PROVIDER_ACCOUNT_ID && this.#providers.accountReady(provider, account.id),
      )?.id;
  }

  readonly #moveAgentsOffOwnSignIn = Effect.fn("AgentService.moveAgentsOffOwnSignIn")(function* (
    this: AgentService,
    provider: AgentProvider,
  ) {
    const target = this.#readyAddedAccount(provider);
    const agents = this.#store
      .list()
      .filter((agent) => agent.provider === provider && agentProviderAccount(agent) === null);
    for (const agent of agents) {
      const backup = target ? undefined : this.#readyBackupOrLowModel(agent);
      const move = target
        ? { agentId: agent.id, providerAccountId: target, ...this.#modelForAccount({ ...agent, provider }, target) }
        : backup
          ? this.#moveInput(agent.id, backup, backupEffort(agent, backup))
          : null;
      if (!move) continue;
      yield* this.#applyAgentUpdate(move).pipe(
        Effect.catch((failure) =>
          Effect.sync(() =>
            logger.warn("An agent did not move off a disconnected provider sign-in.", {
              agentId: agent.id,
              error: failure.cause,
            }),
          ),
        ),
      );
    }
  });

  signInProviderOnHost(
    provider: AgentProvider,
    openPage: (url: string) => Promise<void>,
    atHost = false,
  ): Effect.Effect<void, AgentLifecycleFailed> {
    return this.#providers
      .signInProviderOnHost(provider, openPage, atHost)
      .pipe(toLifecycleFailed("signInProviderOnHost"));
  }

  cancelProviderSignIn(provider: AgentProvider): Effect.Effect<AgentStatus, AgentLifecycleFailed> {
    return this.#providers.cancelProviderSignIn(provider).pipe(toLifecycleFailed("cancelProviderSignIn"));
  }

  startProviderCodeLogin(
    provider: AgentProvider,
    onThisComputer = false,
  ): Effect.Effect<ProviderCodeLoginStart, AgentLifecycleFailed> {
    return this.#providers
      .startProviderCodeLogin(provider, onThisComputer)
      .pipe(toLifecycleFailed("startProviderCodeLogin"));
  }

  signInCodexWithApiKey(apiKey: string): Effect.Effect<AgentStatus, AgentLifecycleFailed> {
    return this.changeProviderCredential("codex", () =>
      this.#providers.saveCodexApiKey(apiKey).pipe(toLifecycleFailed("signInCodexWithApiKey")),
    );
  }

  submitProviderCodeLogin(provider: AgentProvider, code: string): AgentStatus {
    return this.#providers.submitProviderCodeLogin(provider, code);
  }

  cancelProviderCodeLogin(provider: AgentProvider): Effect.Effect<AgentStatus, AgentLifecycleFailed> {
    return this.#providers.cancelProviderCodeLogin(provider).pipe(toLifecycleFailed("cancelProviderCodeLogin"));
  }

  changeProviderCredential(
    provider: AgentProvider,
    change: () => Effect.Effect<void, AgentLifecycleFailed>,
  ): Effect.Effect<AgentStatus, AgentLifecycleFailed> {
    this.#delegatedSubagents.evictProvider(provider);
    let usedKey = provider !== "claude";
    return this.#providers
      .changeProviderCredential(provider, () =>
        Effect.suspend(() => {
          usedKey ||= this.#providers.ownSignInUsesKey(provider);
          return change();
        }).pipe(toProviderOperationFailed),
      )
      .pipe(
        Effect.tap(() =>
          (usedKey || this.#providers.ownSignInUsesKey(provider)
            ? this.#usageLimits.accountReset(provider, null)
            : Effect.void
          ).pipe(Effect.andThen(this.#usageLimits.credentialChanged(provider, null))),
        ),
        toLifecycleFailed("changeProviderCredential"),
        Effect.flatMap((status) => (provider === "claude" ? this.#claudeKeyChanged() : Effect.succeed(status))),
      );
  }

  clearProviderCredential(
    provider: AgentProvider,
    clear: () => Effect.Effect<void, AgentLifecycleFailed>,
  ): Effect.Effect<AgentStatus, AgentLifecycleFailed> {
    return Effect.suspend(() => {
      if (provider !== "claude" || !this.#providers.hasProviderAccount(provider, CLAUDE_API_KEY_ACCOUNT_ID))
        return Effect.void;
      if (this.#isProviderBusy(provider)) {
        if (this.#providers.keyChangesDuringTurns(provider)) return Effect.void;
        return Effect.fail(
          new AgentLifecycleFailed({
            operation: "changeProviderCredential",
            cause: new Error(sourceText("error.provider.cliBusyRetry", { provider: agentProviderName(provider) })),
          }),
        );
      }
      return this.removeProviderAccount(provider, CLAUDE_API_KEY_ACCOUNT_ID);
    }).pipe(Effect.andThen(this.changeProviderCredential(provider, clear)));
  }

  readonly #claudeKeyChanged = Effect.fn("AgentService.claudeKeyChanged")(function* (this: AgentService) {
    this.#delegatedSubagents.evictProvider("claude");
    const status = this.#providers.hasProviderKey("claude")
      ? yield* this.#providers.providerKeyChanged("claude")
      : this.#providers.hasProviderAccount("claude", CLAUDE_API_KEY_ACCOUNT_ID)
        ? yield* this.removeProviderAccount("claude", CLAUDE_API_KEY_ACCOUNT_ID)
        : this.#providers.status();
    yield* this.#usageLimits.accountReset("claude", CLAUDE_API_KEY_ACCOUNT_ID);
    yield* this.#usageLimits.credentialChanged("claude", CLAUDE_API_KEY_ACCOUNT_ID);
    return status;
  });

  updateProviderCli(
    provider: AgentProvider,
    install: () => Effect.Effect<string, AgentLifecycleFailed>,
    signal: AbortSignal,
    onWait: () => void,
    keepsWorkingCopy = false,
  ): Effect.Effect<AgentStatus, AgentLifecycleFailed> {
    return this.#providers
      .updateProviderCli(provider, () => install().pipe(toProviderOperationFailed), signal, onWait, keepsWorkingCopy)
      .pipe(toLifecycleFailed("updateProviderCli"));
  }

  runningExecutables(): string[] {
    return this.#providers.runningExecutables();
  }

  waitForProviderStart(provider: AgentProvider): Effect.Effect<void> {
    return this.#providers.waitForProviderStart(provider);
  }

  reloadCustomProviderConfig(
    harness: CustomProviderHarness,
  ): Effect.Effect<CustomProviderRestart, AgentLifecycleFailed> {
    return this.#providers.reloadCustomProviderConfig(harness);
  }

  startHarnessForMovedAgents(harness: CustomProviderHarness): Effect.Effect<void> {
    return Effect.suspend(() =>
      this.#endpoints.waitsForHarness(harness)
        ? this.#providers.ensureProvider(harness).pipe(
            Effect.catch((failure) =>
              Effect.sync(() => this.#emitError("agent_model_fallback_failed", failure.cause)).pipe(
                Effect.andThen(this.#endpoints.abandonMovesTo(harness)),
              ),
            ),
            Effect.forkIn(this.#scope),
            Effect.asVoid,
          )
        : Effect.void,
    );
  }

  reloadCustomAgents(): Effect.Effect<CustomProviderRestart, AgentLifecycleFailed> {
    return this.#providers.reloadCustomAgents().pipe(toLifecycleFailed("reloadCustomAgents"));
  }

  withCustomAgentRuntimeRemoval<T>(
    operation: () => Effect.Effect<T, AgentLifecycleFailed>,
  ): Effect.Effect<T, AgentLifecycleFailed> {
    return this.#providers
      .withCustomAgentRuntimeRemoval(() => operation().pipe(toProviderOperationFailed))
      .pipe(toLifecycleFailed("removeCustomAgentRuntime"));
  }

  customAgentUsage() {
    return this.#providers.customAgentUsage();
  }

  saveCustomAgent<T>(persist: () => Effect.Effect<T, AgentLifecycleFailed>): Effect.Effect<T, AgentLifecycleFailed> {
    return this.#endpoints
      .saveCustomAgent(() => persist().pipe(toEndpointChangeFailed))
      .pipe(toLifecycleFailed("saveCustomAgent"));
  }

  removeCustomAgent<T>(
    customAgentId: string,
    persist: () => Effect.Effect<T, AgentLifecycleFailed>,
  ): Effect.Effect<T, AgentLifecycleFailed> {
    return this.#endpoints
      .removeCustomAgent(customAgentId, () => persist().pipe(toEndpointChangeFailed))
      .pipe(toLifecycleFailed("removeCustomAgent"));
  }

  saveCustomProvider<T>(
    providerId: string,
    harness: CustomProviderHarness,
    persist: () => Effect.Effect<T, AgentLifecycleFailed>,
  ): Effect.Effect<T, AgentLifecycleFailed> {
    return this.#endpoints
      .save(providerId, harness, () => persist().pipe(toEndpointChangeFailed))
      .pipe(toLifecycleFailed("saveCustomProvider"));
  }

  updateCustomProvider<T>(
    providerId: string,
    harness: CustomProviderHarness,
    removedModelIds: readonly string[],
    persist: () => Effect.Effect<T, AgentLifecycleFailed>,
  ): Effect.Effect<T, AgentLifecycleFailed> {
    return this.#endpoints
      .update(providerId, harness, removedModelIds, () => persist().pipe(toEndpointChangeFailed))
      .pipe(toLifecycleFailed("updateCustomProvider"));
  }

  removeCustomProvider<T>(
    providerId: string,
    persist: () => Effect.Effect<T, AgentLifecycleFailed>,
  ): Effect.Effect<T, AgentLifecycleFailed> {
    return this.#endpoints
      .remove(providerId, () => persist().pipe(toEndpointChangeFailed))
      .pipe(toLifecycleFailed("removeCustomProvider"));
  }

  #isProviderBusy(provider: AgentProvider): boolean {
    return (
      this.#profileClients.usesProvider(provider) ||
      this.#drain.hasStartingDeliveries(provider) ||
      this.#store.list().some((agent) => this.#runsTurnOn(agent, provider))
    );
  }

  #isProviderBusyApartFrom(provider: AgentProvider, agentId: string): boolean {
    return (
      this.#profileClients.usesProvider(provider) ||
      this.#store
        .list()
        .some(
          (agent) => agent.id !== agentId && (this.#runsTurnOn(agent, provider) || this.#startsTurnOn(agent, provider)),
        )
    );
  }

  #busyAgentNames(provider: AgentProvider): string[] {
    return this.#store
      .list()
      .filter((agent) => this.#runsTurnOn(agent, provider) || this.#startsTurnOn(agent, provider))
      .map((agent) => agent.name);
  }

  #workingAgentIds(): Set<string> {
    const working = this.#mailbox.unresolvedAgentIds();
    for (const [agentId, snapshot] of this.#conversation.activeSnapshots()) {
      if (snapshot.activeTurnId) working.add(agentId);
    }
    for (const agentId of this.#compaction.heldAgentIds()) working.add(agentId);
    return new Set(this.listAgents().flatMap(({ id }) => (working.has(id) ? [id] : [])));
  }

  #announceWorkingAgents(clientsMissedStart: boolean, channelTurnChanged = false): void {
    if (this.#stopping) return;
    const working = this.#workingAgentIds();
    const stopped = [...this.#announcedWorkingAgentIds, ...this.#readWorkingAgentIds].some(
      (agentId) => !working.has(agentId),
    );
    const started = clientsMissedStart && [...working].some((agentId) => !this.#announcedWorkingAgentIds.has(agentId));
    if (stopped || started || channelTurnChanged) this.#emitRuntimeSnapshot();
  }

  #runsTurn(agentId: string): boolean {
    return this.#conversation.anyWorkingSnapshot(agentId) != null || !this.#compaction.mayDrain(agentId);
  }

  #sharedProcessesToRelease(agentId: string): AgentProvider[] {
    const reading = this.#providersReadingSessionSettings();
    return this.#folderProviders(agentId).filter((provider) => !reading.has(provider));
  }

  readonly #releaseFolderHolders = Effect.fn("AgentService.releaseFolderHolders")(function* (
    this: AgentService,
    providers: readonly AgentProvider[],
    folder: string | null,
  ) {
    let kept = false;
    for (const provider of providers) {
      if (provider === "codex") continue;
      const folderKept = folder ? yield* this.#providers.releaseFolderProcesses(provider, folder) : null;
      if (folderKept ?? (yield* this.#providers.releaseSharedProcess(provider))) kept = true;
    }
    return kept;
  });

  #folderHeld(providers: readonly AgentProvider[]): boolean {
    const reading = this.#providersReadingSessionSettings();
    return providers.some(
      (provider) => provider !== "codex" && (reading.has(provider) || this.#providers.keepsSharedProcess(provider)),
    );
  }

  #folderProviders(agentId: string): AgentProvider[] {
    const agent = this.#store.list().find((candidate) => candidate.id === agentId);
    if (!agent) return [];
    const providers = new Set<AgentProvider>([agent.provider]);
    if (agent.threadId)
      for (const session of this.#store.database.listProviderSessions(agent.threadId)) providers.add(session.provider);
    return [...providers];
  }

  #providersReadingSessionSettings(): Set<AgentProvider> {
    return new Set(
      this.#store
        .list()
        .filter((agent) => this.#drain.holdsSessionSettings(agent.id))
        .map((agent) => agent.provider),
    );
  }

  #providerAvailable(provider: AgentProvider): boolean {
    return (
      this.getStatus().providers?.some((candidate) => candidate.id === provider && candidate.state === "available") ??
      false
    );
  }

  readonly meetModelSettings = Effect.fn("AgentService.meetModelSettings")(function* (
    this: AgentService,
    input: MeetModelRequest,
  ) {
    if (!this.#meet || this.#stopping) return yield* this.#meetCommandError();
    return yield* this.#meet.modelSettings(input).pipe(toLifecycleFailed("set meeting model"));
  }).bind(this);

  get meetEnabled() {
    return this.#meet !== undefined;
  }

  get inMeetCall() {
    return this.#meet?.inCall ?? false;
  }

  stopMeet() {
    return this.#meet?.stop() ?? Effect.void;
  }

  saveUnfinishedWork(): void {
    try {
      this.#restartStops.saveAtQuit(this.#turn.unfinishedWorkAtQuit());
    } catch (error) {
      logger.warn("The unfinished background work could not be read before the stop.", toLogValue(error));
    }
  }

  readonly stop = Effect.fn("AgentService.stop")(function* (this: AgentService) {
    if (this.#initialized) this.saveUnfinishedWork();
    this.#stopping = true;
    yield* this.stopMeet();
    yield* this.#memoryReview.dispose();
    const channelStop = yield* Effect.forkChild(this.channels.stop().pipe(toLifecycleFailed("stop channels")), {
      startImmediately: true,
    });
    this.#initialized = false;
    yield* this.#liveVoice.dispose();
    this.#geminiLive.dispose();
    this.#routineTimer.dispose();
    yield* this.#memoryHold.dispose();
    this.#hostedSites.dispose();
    this.#compaction.dispose();
    this.#deltas.dispose();
    this.#conversation.dispose();
    this.#threads.dispose();
    this.#codexIdleSessions.dispose();
    this.#memories.clearPending();
    this.#tables?.dispose();
    this.#attention.clearPrompts();
    this.#attention.clearBrowserTakeovers();
    this.#attention.clearApprovals();
    yield* this.#openCodeHost.toolLists.stop();
    const clients = [...(yield* this.#providers.dispose()), ...this.#profileClients.release()];
    for (const client of clients) client.markTurnsStoppedForShutdown?.();
    for (const [agentId, snapshot] of this.#conversation.activeSnapshots()) {
      if (!snapshot.activeTurnId) continue;
      const agent = this.#store.get(agentId);
      const session =
        agent && snapshot.threadId ? this.#runningSession(agent, snapshot.threadId, snapshot.activeTurnId) : undefined;
      if (session) this.#images.interrupt(agentId, session, snapshot.activeTurnId);
    }
    this.#silentTurns.dispose();
    yield* this.#delegatedSubagents.dispose();
    yield* this.#turn.dispose();
    yield* this.#usageLimits.dispose();
    this.#drain.dispose();
    this.#queue.dispose();
    this.#planContinuation.dispose();
    this.#browser.clearControls();
    yield* Effect.forEach(clients, (client) => client.stop().pipe(Effect.catch(() => Effect.void)), {
      concurrency: "unbounded",
      discard: true,
    });
    this.#tasks.dispose();
    yield* this.#warmGenerations.dispose();
    yield* this.#openCodeHost.close();
    yield* Fiber.join(channelStop);
    yield* this.#mcp.close();
    yield* settleLifecycleTasks(this.#drain.pendingTasks());
    yield* settleLifecycleTasks(this.#images.pendingOperations());
    yield* this.#images.dispose();
    yield* settleLifecycleTasks(this.#attachments.pendingCommands());
    this.#attachments.dispose();
    yield* this.#browserUploads.dispose().pipe(toLifecycleFailed("stop browser uploads"));
    yield* Scope.close(this.#scope, Exit.void);
    this.#scope = Scope.makeUnsafe();
    this.#providers.markStopped();
  }).bind(this);

  #checkFeedback(snapshot: ConversationSnapshot): void {
    if (
      !snapshot.messages.slice(-100).some((message) => feedbackSentIssue(message)?.withdrawn === false) ||
      this.#scope.state._tag === "Closed"
    )
      return;
    Effect.runFork(this.#tools.checkFeedback(snapshot).pipe(Effect.forkIn(this.#scope)));
  }

  #checkSentFeedback(agentId: string, threadId: string, issue: number): void {
    if (this.#scope.state._tag === "Closed") return;
    Effect.runFork(
      Effect.sleep(FEEDBACK_SENT_CHECK_MS).pipe(
        Effect.andThen(storedSync(() => this.#openThreadSnapshot(agentId, threadId))),
        Effect.flatMap((snapshot) => (snapshot ? this.#tools.checkFeedback(snapshot, issue) : Effect.void)),
        Effect.catchTag("StoredStateFailure", ({ cause }) =>
          Effect.sync(() => logger.warn("A sent report was not checked.", { error: toLogValue(cause) })),
        ),
        Effect.forkIn(this.#scope),
      ),
    );
  }

  #openThreadSnapshot(agentId: string, threadId: string): ConversationSnapshot | null {
    const taskId = this.#tasks.openTaskIds(agentId).find((candidate) => this.#tasks.threadId(candidate) === threadId);
    if (taskId) return this.#tasks.read(agentId, taskId);
    return this.#store.get(agentId)?.threadId === threadId
      ? this.#conversation.ensureSnapshot(agentId, threadId)
      : null;
  }

  readConversation(agentId: string): Effect.Effect<ConversationSnapshot, AgentLifecycleFailed> {
    return this.#reader.read(agentId).pipe(toLifecycleFailed("readConversation"));
  }

  readConversationFor(
    agentId: string,
    memberId: string,
  ): Effect.Effect<ConversationWithReadState, AgentLifecycleFailed> {
    return this.#reader.readFor(agentId, memberId).pipe(toLifecycleFailed("readConversationFor"));
  }

  readConversationHeaderFor(agentId: string) {
    return this.#reader.readHeaderFor(agentId).pipe(toLifecycleFailed("readConversationHeaderFor"));
  }

  readConversationMetadataFor(agentId: string, memberId: string, options: ConversationMarkerExclusions) {
    return this.#reader
      .readMetadataFor(agentId, memberId, options)
      .pipe(toLifecycleFailed("readConversationMetadataFor"));
  }

  readConversationPageFor(
    agentId: string,
    memberId: string,
    anchor?: ConversationPageAnchor,
    limit?: number,
    options?: ConversationPageOptions,
    purpose: "chat" | "background" = "background",
  ): Effect.Effect<ConversationPage, AgentLifecycleFailed> {
    return this.#reader.readPageFor(agentId, memberId, anchor, limit, options).pipe(
      Effect.tap((snapshot) =>
        purpose === "chat" && (!anchor || anchor.type === "latest")
          ? Effect.sync(() => this.#checkFeedback(snapshot))
          : Effect.void,
      ),
      toLifecycleFailed("readConversationPageFor"),
    );
  }

  searchConversationMessages(
    query: string,
    agentId?: string,
    cursor?: string,
    limit?: number,
    includeSideThreads = false,
    excludedAgentIds: ReadonlySet<string> = new Set(),
    budget?: ConversationSearchBudget,
  ) {
    return this.#conversationSearch.messages({
      query,
      agentId,
      cursor,
      limit,
      includeSideThreads,
      excludedAgentIds,
      budget,
    });
  }

  searchConversationFiles(
    query: string,
    cursor?: string,
    limit?: number,
    excludedAgentIds: ReadonlySet<string> = new Set(),
  ): ConversationFileSearchPage {
    return this.#reader.searchFiles(query, cursor, limit, excludedAgentIds);
  }

  readSentMessageStats(): SentMessageStats {
    return this.#store.database.readSentMessageStats();
  }

  listConversationReads(
    memberId: string,
    options?: ConversationMarkerExclusions,
    agentIds?: ReadonlySet<string>,
  ): Record<string, ConversationReadState> {
    return this.#reader.listReads(memberId, options, agentIds);
  }

  adoptConversationReads(sourceMemberId: string, targetMemberId: string): void {
    this.#reader.adoptReads(sourceMemberId, targetMemberId);
    this.#routines.cards.adoptThreadOpens(sourceMemberId, targetMemberId);
  }

  markConversationRead(
    agentId: string,
    memberId: string,
    throughMessageId: string | null,
    options?: ConversationMarkerExclusions,
  ): Effect.Effect<ConversationReadState, AgentLifecycleFailed> {
    return this.#reader
      .markRead(agentId, memberId, throughMessageId, options)
      .pipe(toLifecycleFailed("markConversationRead"));
  }

  markConversationUnread(
    agentId: string,
    memberId: string,
    fromMessageId: string | null = null,
    options?: ConversationMarkerExclusions,
  ): Effect.Effect<ConversationReadState, AgentLifecycleFailed> {
    return this.#reader
      .markUnread(agentId, memberId, fromMessageId, options)
      .pipe(toLifecycleFailed("markConversationUnread"));
  }

  prepareAttachments(paths: string[]): Effect.Effect<DraftAttachment[], AgentLifecycleFailed> {
    return this.#mailbox.prepareAttachments(paths).pipe(toLifecycleFailed("prepareAttachments"));
  }

  prepareImportedAttachments(
    paths: string[],
    data: AttachmentDataInput[],
    options: { preserveOnRestart?: boolean } = {},
  ): Effect.Effect<DraftAttachment[], AgentLifecycleFailed> {
    return this.#mailbox
      .prepareImportedAttachments(paths, data, options)
      .pipe(toLifecycleFailed("prepareImportedAttachments"));
  }

  startLiveVoice(
    input: LiveVoiceStart,
    voice: CodexLiveVoice | null,
    owner: LiveVoiceOwner | null = null,
  ): Effect.Effect<VoiceLiveSession, AgentLifecycleFailed> {
    return this.#liveVoice.start(input, voice, owner).pipe(toLifecycleFailed("startLiveVoice"));
  }

  stopLiveVoice(sessionId: string, memberId: string | null = null): Effect.Effect<LiveVoiceStopped> {
    return this.#liveVoice.stop(sessionId, memberId);
  }

  geminiLiveAvailable(): boolean {
    return this.#geminiLive.available();
  }

  startGeminiLive(
    input: GeminiLiveStart,
    owner: LiveVoiceOwner | null = null,
    earlyAnswers = owner === null,
  ): Effect.Effect<GeminiLiveSession, AgentLifecycleFailed> {
    return this.#geminiLive.start(input, owner, earlyAnswers).pipe(toLifecycleFailed("startGeminiLive"));
  }

  askGeminiLive(input: GeminiLiveAsk, memberId: string | null = null): Effect.Effect<void, AgentLifecycleFailed> {
    return this.#geminiLive.ask(input, memberId).pipe(toLifecycleFailed("askGeminiLive"));
  }

  stopGeminiLive(sessionId: string, memberId: string | null = null): Effect.Effect<void> {
    return this.#geminiLive.stop(sessionId, memberId);
  }

  readonly prepareVoiceAgent = Effect.fn("AgentService.prepareVoiceAgent")(function* (
    this: AgentService,
    agentId: string,
  ) {
    const agent = this.#store.get(agentId);
    if (this.#stopping || agent?.provider !== "codex" || agent.pendingRuntime || !agent.threadId) return;
    const client = this.#providers.runningAgentClient(agent);
    if (!client || !this.#memoryHold.mayDrain()) return;
    const session = this.#store.activeProviderSession(agentId);
    if (!session) return;
    const threadId = session.externalSessionId;
    const owner = this.#conversation.openClientFor(threadId);
    if (owner && owner !== client) return;
    if (
      this.#drain.taskFor(agentId) ||
      !this.#drain.mayDrain(agentId) ||
      this.#threads.providerContextBusy(agent) ||
      this.#mailbox.hasUnfinishedDelivery(agentId)
    )
      return;
    if (this.#conversation.loadedClientFor(threadId) === client) {
      this.#codexIdleSessions.idle(threadId, client);
      return;
    }
    yield* Effect.acquireUseRelease(
      Effect.sync(() => this.#drain.holdSessionSettings(agentId)),
      () =>
        this.#threads.loadExistingSession(agentId, client, threadId).pipe(
          Effect.tap((loaded) =>
            Effect.sync(() => {
              if (loaded) this.#codexIdleSessions.idle(threadId, client);
            }),
          ),
          Effect.ignore,
        ),
      (release) => Effect.sync(release),
    );
  }).bind(this);

  #sendLiveVoiceRequest(
    agentId: string,
    relayed: LiveVoiceRelayed,
    sender: ConversationMessageSender | undefined,
    privileged: boolean,
    taskId: string | null,
  ): Effect.Effect<string, { readonly cause: unknown }> {
    return this.#sendUserMessage(
      { agentId, text: relayed.shown, ...(taskId === null ? {} : { taskId }) },
      sender,
      undefined,
      undefined,
      false,
      false,
      relayed,
      false,
      false,
      privileged,
    ).pipe(
      Effect.flatMap((receipt) => {
        const deliveryId = receipt.deliveries[0]?.id;
        return deliveryId
          ? Effect.succeed(deliveryId)
          : Effect.fail({ cause: new Error(sourceText("error.voice.live.disconnected")) });
      }),
    );
  }

  #sideCodexModel(): AgentModelOption | undefined {
    const models = this.#endpoints.available().filter((model) => model.provider === "codex");
    const model =
      lightModel("codex", models) ??
      models.find((candidate) => candidate.id === agentProviderDescriptor("codex").defaultModel) ??
      models[0];
    if (!model) return undefined;
    return model.supportedReasoningEfforts.includes("low") ? { ...model, defaultReasoningEffort: "low" } : model;
  }

  readonly #liveVoiceRelay = Effect.fn("AgentService.liveVoiceRelay")(function* (
    this: AgentService,
    agent: AgentSummary,
  ) {
    const codexFailure = (cause: unknown) => ({
      cause: this.#providers.signInRequired("codex") ? new Error(sourceText("error.voice.live.signIn")) : cause,
    });
    yield* this.#providers
      .prepareBackgroundProfile("codex")
      .pipe(Effect.mapError((failure) => codexFailure(failure.cause)));
    if (agent.provider === "codex")
      yield* this.#providers
        .ensureProvider("codex")
        .pipe(Effect.ignore, Effect.forkIn(this.#scope, { startImmediately: true }));
    const model = this.#sideCodexModel();
    if (!model) return yield* Effect.fail({ cause: new Error(sourceText("error.provider.noModel")) });
    const client = yield* Effect.try({
      try: () => this.#providers.createProfileClient("codex", this.#liveVoiceAccountId(agent)),
      catch: codexFailure,
    });
    return { client, model: model.id, effort: model.defaultReasoningEffort };
  }).bind(this);

  readonly #searchWeb = Effect.fn("AgentService.searchWeb")(function* (
    this: AgentService,
    agentId: string,
    query: string,
  ) {
    const failed = (message: string, reason: WebSearchFailureReason = "unfinished") =>
      new WebSearchFailed({ reason, cause: new Error(message) });
    const notReady = () =>
      failed(
        sourceText("error.agent.webSearchSignIn"),
        this.#providers.needsConnection("codex") ? "not-connected" : "unfinished",
      );
    const agent = this.listAgents().find((candidate) => candidate.id === agentId);
    if (!agent) return yield* failed(sourceText("error.agent.gone"));
    if (this.#stopping) return yield* failed(sourceText("error.backend.shuttingDown"));
    if (!this.#profileClients.hasSpare()) return yield* failed(sourceText("error.agent.webSearchBusy"), "busy");
    yield* this.#providers.ensureProvider("codex").pipe(
      Effect.tapError((failure) =>
        Effect.sync(() => logger.warn("Codex is not ready for a web search.", { agentId, error: failure })),
      ),
      Effect.mapError(notReady),
    );
    if (this.#stopping) return yield* failed(sourceText("error.backend.shuttingDown"));
    if (!this.#profileClients.hasSpare()) return yield* failed(sourceText("error.agent.webSearchBusy"), "busy");
    const model = this.#sideCodexModel();
    if (!model) return yield* failed(sourceText("error.provider.noModel"));
    const client = yield* Effect.try({
      try: () => this.#providers.createProfileClient("codex"),
      catch: notReady,
    });
    return yield* this.#profileClients
      .run(client, (cancelled) =>
        generateTextWithoutTools(
          client,
          model,
          query,
          cancelled,
          sideSessionUsageObserver("web-search", this.#store.database.usage, agent.id, "codex", model.id),
          "webSearch",
        ),
      )
      .pipe(
        Effect.tapError((failure) =>
          Effect.sync(() => logger.warn("Could not search the web.", { agentId, error: failure.cause })),
        ),
        Effect.mapError((failure) =>
          failure instanceof GenerationUsageLimitError
            ? failed(sourceText("error.provider.usageLimitReached"), "usage-limit")
            : failed(webSearchError(failure.cause)),
        ),
      );
  }).bind(this);

  #liveVoiceReply(agentId: string, deliveryId: string): LiveVoiceReply | null {
    const delivery = this.#mailbox.getDelivery(deliveryId)?.delivery;
    if (!delivery) return { success: false, text: "The user removed the request." };
    switch (delivery.status) {
      case "queued":
      case "starting":
      case "running":
        return null;
      case "cancelled":
        return { success: false, text: "The user cancelled the request." };
      case "interrupted":
        return { success: false, text: "The user stopped the agent before it finished." };
      case "failed":
        return { success: false, text: delivery.error ?? "The agent could not finish the request." };
      case "completed": {
        const turnId = delivery.turnId;
        const taskId = this.#mailbox.taskIdForDelivery(deliveryId);
        const threadId = taskId === null ? undefined : (this.#tasks.threadId(taskId) ?? undefined);
        const answer = turnId ? this.#turnAnswer(agentId, turnId, threadId) : null;
        return {
          success: true,
          text: answer ?? "The agent finished and gave no answer.",
          ...(answer === null ? { note: true } : {}),
          ...(turnId ? { turnId } : {}),
        };
      }
    }
  }

  #turnAnswer(agentId: string, turnId: string, threadId?: string): string | null {
    const ofTurn = (messages: readonly ConversationMessage[]) =>
      messages.filter((message) => message.turnId === turnId);
    const snapshot = threadId
      ? this.#conversation.loadedExecutionSnapshot(threadId)
      : this.#conversation.loadedSnapshot(agentId);
    const loaded = ofTurn(snapshot?.messages ?? []);
    const messages = loaded.length > 0 ? loaded : this.#store.database.readTurnAssistantMessages(agentId, turnId);
    return messages.findLast(isAnswer)?.text ?? null;
  }

  readonly #liveVoiceSummary = Effect.fn("AgentService.liveVoiceSummary")(function* (
    this: AgentService,
    agentId: string,
    prompt: string,
  ) {
    const failed = (message: string) => ({ cause: new Error(message) });
    if (this.#stopping || !this.#profileClients.hasSpare()) return yield* Effect.fail(failed("No generation slot."));
    yield* this.#providers.prepareBackgroundProfile("codex").pipe(Effect.mapError((failure) => ({ cause: failure })));
    if (this.#stopping || !this.#profileClients.hasSpare()) return yield* Effect.fail(failed("No generation slot."));
    const model = this.#sideCodexModel();
    if (!model) return yield* Effect.fail(failed("No Codex model."));
    const agent = this.#store.get(agentId);
    const client = yield* Effect.try({
      try: () => this.#providers.createProfileClient("codex", this.#liveVoiceAccountId(agent)),
      catch: (cause) => ({ cause }),
    });
    return yield* this.#profileClients
      .run(client, (cancelled) =>
        generateTextWithoutTools(
          client,
          model,
          prompt,
          cancelled,
          sideSessionUsageObserver("voice-summary", this.#store.database.usage, agentId, "codex", model.id),
        ),
      )
      .pipe(Effect.mapError((failure) => ({ cause: failure.cause })));
  }).bind(this);

  prepareVoiceRecording(audio: Uint8Array): Effect.Effect<DraftAttachment[], AgentLifecycleFailed> {
    return this.#mailbox
      .prepareImportedAttachments([], [{ name: "voice.webm", mimeType: "audio/webm", bytes: audio }], {
        voiceRecording: true,
      })
      .pipe(toLifecycleFailed("prepareVoiceRecording"));
  }

  discardDraftAttachment(id: string): Effect.Effect<void, AgentLifecycleFailed> {
    return this.#mailbox.discardDraft(id).pipe(toLifecycleFailed("discardDraftAttachment"));
  }

  readonly uploadDraftsToBrowser = Effect.fn("AgentService.uploadDraftsToBrowser")(function* (
    this: AgentService,
    tabId: string,
    attachmentIds: readonly string[],
    assign: (paths: string[]) => Effect.Effect<void, BrowserOperationError>,
  ): Effect.fn.Return<void, AgentLifecycleFailed> {
    const failed = ({ cause }: { cause: unknown }) =>
      new AgentLifecycleFailed({ operation: "uploadDraftsToBrowser", cause });
    yield* Effect.gen({ self: this }, function* () {
      const files: PersonUploadFile[] = [];
      for (const id of attachmentIds) {
        const draft = yield* this.#mailbox.draftFile(id).pipe(Effect.mapError(failed));
        if (!draft)
          return yield* Effect.fail(failed({ cause: new Error(sourceText("error.team.attachmentNotFound")) }));
        files.push(draft);
      }
      yield* this.#browserUploads.assignPersonFiles(tabId, files, assign).pipe(Effect.mapError(failed));
    }).pipe(
      Effect.ensuring(
        Effect.forEach(attachmentIds, (id) => this.#mailbox.discardDraft(id).pipe(Effect.ignore), { discard: true }),
      ),
    );
  }).bind(this);

  listQueue(agentId: string): QueueSnapshot {
    return this.#mailboxSync.queueSnapshot(agentId);
  }

  queuedDeliveryPositions(agentId: string): ReadonlyMap<string, number> {
    return this.#mailbox.queuedDeliveryPositions(agentId);
  }

  listActiveQueues(agentIds: readonly string[]): QueueSnapshot[] {
    return this.#mailbox
      .listActiveQueues(agentIds, this.#turn.failedTurns())
      .map((queue) => this.#mailboxSync.withHold(queue));
  }

  deliveryStartWait(deliveryId: string): WorkflowStepStartWait | null {
    return this.#drain.startWait(deliveryId);
  }

  #emitProviderQueues(provider: AgentProvider): void {
    for (const agent of this.#store.list())
      if (this.#usesProvider(agent, provider) && this.#mailbox.queuedDeliveryIds(agent.id).length)
        this.#mailboxSync.emitQueue(agent.id);
  }

  #providerRestartHold(agentId: string): QueueHold | null {
    const agent = this.#store.get(agentId);
    const provider = agent ? agent.provider : null;
    return provider &&
      (this.#providers.isReplacingCli(provider) ||
        this.#drain.retiredAgentProcessInUse(agentId) ||
        this.#drain.awaitsEndpointReload(agentId) ||
        this.#stoppedTurnBlocks(agentId))
      ? { reason: "provider-restart", provider }
      : null;
  }

  #stoppedTurnBlocks(agentId: string): boolean {
    const agent = this.#store.get(agentId);
    const blocked = agent ? this.#providers.runningAgentClient(agent)?.blockedThreads?.() : undefined;
    if (!blocked?.size) return false;
    const threadId = this.#store.activeProviderSession(agentId)?.externalSessionId;
    return threadId !== undefined && blocked.has(threadId);
  }

  #waitsForStoppedTurn(agentId: string): boolean {
    const agent = this.#store.get(agentId);
    if (!agent || !this.#stoppedTurnBlocks(agentId)) return false;
    const provider = agent.provider;
    return (
      this.#providers.runningAgentClient(agent) === this.#providers.currentClient(provider) &&
      this.#isProviderBusyApartFrom(provider, agentId)
    );
  }

  #missingSignInText(provider: AgentProvider): string | null {
    if (!this.#providers.signInRequired(provider)) return null;
    return this.#providers.status().providers?.find((status) => status.id === provider)?.message ?? null;
  }

  #providerWait(agentId: string, deliveryId: string): ProviderWait | null {
    const agent = this.#store.get(agentId);
    if (!agent) return null;
    const run = this.#laneRunAgent(agent, this.#mailbox.taskIdForDelivery(deliveryId));
    const provider = run.provider;
    const laneId = this.#mailbox.laneIdForDelivery(deliveryId);
    switch (this.#drain.laneHold(agentId, laneId)) {
      case "sign-in":
        return run === agent && this.#usageLimitMove(agentId, !this.#drain.waitsForMissingSignIn(agentId))
          ? null
          : { reason: "sign-in", provider };
      case "provider-cli-replaced":
      case "endpoint-reload":
      case "stopped-turn":
        return { reason: "provider-restart", provider };
      case "usage-limit":
        return run === agent && this.#modelChangeEndsLimit(agent)
          ? { reason: "model-change" }
          : this.#usageLimitWait(run, deliveryId);
      case "machine":
        return this.#mailbox.laneActive(agentId, laneId)
          ? null
          : { reason: "server-busy", lowMemory: !this.#memoryHold.mayDrain() };
      case "pending-runtime":
        return this.#mailbox.laneActive(agentId, laneId) ? null : { reason: "model-change" };
      default:
        return null;
    }
  }

  #modelChangeEndsLimit(agent: AgentSummary): boolean {
    const next = agent.pendingRuntime;
    return next !== undefined && this.#runtimeHandoverBusy(agent.id) && !this.#usageLimitHolds(next, agent.id);
  }

  #usageLimitWait(run: AgentSummary, deliveryId: string): Extract<ProviderWait, { reason: "usage-limit" }> | null {
    if (this.#movesOffLimit(run.id, deliveryId)) return null;
    const reached = this.#usageLimits.reachedLimit(usageLimitOf(agentModelChoice(run)), run.id);
    return reached && { reason: "usage-limit", provider: run.provider, endsAt: reached.endsAt };
  }

  #waitsAtSameLimit(agentId: string, taskId: string | null, limited: AgentSummary): boolean {
    const agent = this.#store.get(agentId);
    if (!agent) return true;
    const run = this.#laneRunAgent(agent, taskId);
    return (
      runAccountKey(runAccountOf(run)) === runAccountKey(runAccountOf(limited)) &&
      this.#usageLimits.reachedLimit(usageLimitOf(agentModelChoice(run)), agentId) !== null &&
      (run !== agent || this.#waitsAtLimit(agentId))
    );
  }

  readonly #tellRequestersOfLimitWait = Effect.fn("AgentService.tellRequestersOfLimitWait")(
    function* (this: AgentService, agentId: string, deliveryIds: readonly string[]) {
      for (const deliveryId of deliveryIds) {
        const agent = this.#store.get(agentId);
        if (!agent) return;
        const run = this.#laneRunAgent(agent, this.#mailbox.taskIdForDelivery(deliveryId));
        const wait = this.#usageLimitWait(run, deliveryId);
        if (!wait) continue;
        const requesterIds = yield* this.#mailbox.tellRequestersOfLimitWait(
          deliveryId,
          { teammateName: agent.name, providerName: agentProviderName(wait.provider), endsAt: wait.endsAt },
          (taskId) => this.#tasks.threadId(taskId) !== null,
          (id, requesterTaskId) => !this.#waitsAtSameLimit(id, requesterTaskId, run),
        );
        for (const requesterId of requesterIds) {
          this.#mailboxSync.emitQueue(requesterId);
          this.#drain.scheduleDrain(requesterId);
        }
      }
    },
    (effect, agentId) =>
      effect.pipe(
        Effect.catch((failure) =>
          Effect.sync(() => this.#emitError("usage_limit_note_failed", failure.cause, agentId)),
        ),
      ),
  ).bind(this);

  queuedWait(deliveryId: string): QueuedWait | null {
    const delivery = this.#mailbox.getDelivery(deliveryId)?.delivery;
    if (delivery?.status !== "queued") return null;
    const agentId = delivery.recipientAgentId;
    const wait = this.#providerWait(agentId, deliveryId);
    if (wait) return { reason: wait.reason, endsAt: wait.reason === "usage-limit" ? wait.endsAt : null };
    const hold = this.#drain.laneHold(agentId, this.#mailbox.laneIdForDelivery(deliveryId));
    if (hold === "task-closed" || hold === "deleting" || hold === "sign-in") return null;
    if (hold === "usage-limit" && this.#movesOffLimit(agentId, deliveryId)) return null;
    const reason = publicHold(hold);
    return reason && { reason, endsAt: null };
  }

  #movesOffLimit(agentId: string, deliveryId: string): boolean {
    const agent = this.#store.get(agentId);
    return (
      agent !== undefined &&
      this.#laneRunAgent(agent, this.#mailbox.taskIdForDelivery(deliveryId)) === agent &&
      Boolean(this.#usageLimitMove(agentId))
    );
  }

  #threadQueue(agentId: string): { messages: number; wait: QueuedWait | null } {
    const ids = this.#mailbox
      .queuedThreadDeliveryIds(agentId)
      .filter((id) => this.#drain.laneHold(agentId, this.#mailbox.laneIdForDelivery(id)) !== "task-closed");
    const waits = ids.flatMap((id) => this.queuedWait(id) ?? []);
    const wait =
      waits.find(({ reason }) => reason === "sign-in" || reason === "usage-limit") ??
      waits.find(({ reason }) => reason === "model-change") ??
      waits[0] ??
      null;
    return { messages: ids.length, wait };
  }

  #ownChatWorkHold(agentId: string): QueueHold | null {
    const held = this.#drain.ownChatQueueHold(agentId);
    if (held === null || !HOLDS_FROM_OUTSIDE_OWN_CHAT.has(held) || this.#mailbox.laneActive(agentId, null)) return null;
    if (held === "pending-runtime" && !this.#runtimeHandoverBusy(agentId)) return null;
    const reason = publicHold(held);
    if (!isQueueWorkHold(reason)) return null;
    const limited = reason === "server-busy" && this.#memoryHold.mayDrain() && this.#memoryHold.turnLimitChosen();
    return { reason: limited ? "turn-limit" : reason };
  }

  #signInHold(agentId: string): QueueHold | null {
    const agent = this.#store.get(agentId);
    if (!agent || this.#drain.ownChatHold(agentId) !== "sign-in") return null;
    return { reason: "sign-in", provider: agent.provider };
  }

  #resumeRoutinesAfterSignIn(account: RunAccount): void {
    for (const agent of this.#store.list()) this.#routines.resumeFixed(agent.id, account);
  }

  #resumeRoutinesAfterFirstAnswer(agentId: string, threadId: string, turnId: string): void {
    const agent = this.#store.get(agentId);
    if (!agent) return;
    const account = this.#drain.accountForTurn(agentId, turnId) ?? runAccountOf(this.#threadAgent(agent, threadId));
    if (!ProviderAccounts.signInCoversAccount(account.provider)) return;
    const key = runAccountKey(account);
    if (this.#accountsThatAnswered.has(key)) return;
    this.#accountsThatAnswered.add(key);
    queueMicrotask(() => this.#resumeRoutinesAfterSignIn(account));
  }

  #providerStatusChanged(status: AgentStatus): void {
    this.signInWaits.statusChanged(status);
    queueMicrotask(() => this.#drain.releaseEndedSignInRefusals());
    if (this.#clientsBeforeVariables.size > 0)
      Effect.runFork(this.#releaseLimitsOfReplacedClients().pipe(Effect.forkIn(this.#scope)));
    const listed = [...this.#queuedModelDeadlines.keys()].filter((agentId) => !this.#queuedModelWaits(agentId));
    if (listed.length > 0)
      queueMicrotask(() => {
        for (const agentId of listed) this.#drain.scheduleDrain(agentId);
      });
    const providers = status.providers ?? [];
    const signIn = new Set(providers.flatMap((entry) => (entry.state === "sign-in-required" ? [entry.id] : [])));
    const changed = [...signIn, ...this.#signInProviders].filter(
      (provider) => signIn.has(provider) !== this.#signInProviders.has(provider),
    );
    this.#signInProviders = signIn;
    for (const provider of changed)
      if (!signIn.has(provider))
        Effect.runFork(this.#usageLimits.credentialChanged(provider, null).pipe(Effect.forkIn(this.#scope)));
    if (changed.length > 0)
      queueMicrotask(() => {
        this.#retryHeldMoves();
        for (const provider of changed) this.#emitProviderQueues(provider);
      });
  }

  listWaits(agentId: string): AgentWaitsSnapshot {
    return this.#waits.list(agentId);
  }

  cancelWait(agentId: string, waitId: string): void {
    this.#waits.cancel(agentId, waitId);
  }

  listTasks(agentId: string): AgentTasksSnapshot {
    return this.#tasks.snapshot(agentId);
  }

  tasksForReader<T extends AgentTasksSnapshot | ArchivedAgentTasksPage>(snapshot: T, readerId: string): T {
    const tasks = this.#routines.cards.threadsForReader(snapshot.tasks, readerId);
    return tasks === snapshot.tasks ? snapshot : { ...snapshot, tasks };
  }

  listArchivedTasks(input: ListArchivedAgentTasksInput): ArchivedAgentTasksPage {
    return this.#tasks.archivedPage(input.agentId, input.before);
  }

  readTask(
    agentId: string,
    taskId: string,
    purpose: "chat" | "background" = "background",
    readerId?: string,
  ): ConversationSnapshot {
    this.#deltas.saveAgent(agentId);
    const snapshot = structuredClone(this.#tasks.read(agentId, taskId));
    if (purpose === "chat") {
      this.#checkFeedback(snapshot);
      if (
        readerId &&
        snapshot.threadId &&
        this.#tasks.require(agentId, taskId).routineId &&
        this.#routines.cards.rememberThreadOpen(snapshot.threadId, readerId)
      )
        this.#emit({ type: "agent-tasks-changed", snapshot: this.#tasks.snapshot(agentId) }, readerId);
    }
    return snapshot;
  }

  readTaskPage(input: ReadAgentTaskPageInput, exclusions: ConversationMarkerExclusions = {}): AgentTaskPage {
    const { threadId } = this.#tasks.require(input.agentId, input.taskId);
    this.#deltas.saveAgent(input.agentId);
    const database = this.#store.database;
    const none = (hasOlder: boolean): AgentTaskPage => ({
      conversation: { agentId: input.agentId, threadId, activeTurnId: null, revision: 0, messages: [] },
      hasOlder,
    });
    if (input.limit === 0) return none(database.conversationHasBefore(threadId, input.beforeMessageId, exclusions));
    const cursor = database.conversationCursorAt(threadId, input.beforeMessageId);
    if (!cursor) return none(false);
    const page = database.readConversationPage(input.agentId, threadId, { type: "before", cursor }, input.limit, {
      ...exclusions,
      history: "cursor",
    });
    return {
      conversation: {
        agentId: input.agentId,
        threadId,
        activeTurnId: page.activeTurnId,
        revision: page.revision,
        messages: page.messages,
      },
      hasOlder: page.pageInfo.hasOlder,
    };
  }

  readTaskAround(input: ReadAgentTaskAroundInput, exclusions: ConversationMarkerExclusions = {}): AgentTaskWindow {
    const { threadId } = this.#tasks.require(input.agentId, input.taskId);
    this.#deltas.saveAgent(input.agentId);
    const database = this.#store.database;
    const page = database.readConversationPage(
      input.agentId,
      threadId,
      { type: "around", messageId: input.messageId },
      input.limit,
      { ...exclusions, history: "cursor" },
    );
    const last = page.messages.at(-1);
    return {
      conversation: {
        agentId: input.agentId,
        threadId,
        activeTurnId: page.activeTurnId,
        revision: page.revision,
        messages: page.messages,
      },
      hasOlder: page.pageInfo.hasOlder,
      hasNewer: last ? database.conversationHasAfter(threadId, last.id, exclusions) : false,
    };
  }

  readonly startTask = Effect.fn("AgentService.startTask")(function* (
    this: AgentService,
    input: StartAgentTaskInput,
    sender?: ConversationMessageSender,
    timezone?: string,
    fromChrome = false,
  ): Effect.fn.Return<AgentTask, AgentLifecycleFailed> {
    if (!input.clientMessageId) return yield* this.#startTask(input, sender, timezone, fromChrome);
    const key = userSendKey(sender, input.agentId, input.clientMessageId);
    const pending = this.#pendingTaskStarts.get(key);
    if (pending) return yield* Deferred.await(pending);
    const startedTaskId = this.#mailbox.taskIdForKey(key);
    if (startedTaskId && this.#tasks.has(input.agentId, startedTaskId))
      return this.#tasks.publicTask(this.#tasks.require(input.agentId, startedTaskId));
    if (startedTaskId) this.#mailbox.forgetIdempotencyKey(key);
    const start = Deferred.makeUnsafe<AgentTask, AgentLifecycleFailed>();
    this.#pendingTaskStarts.set(key, start);
    return yield* this.#startTask(input, sender, timezone, fromChrome).pipe(
      Effect.onExit((exit) => Deferred.done(start, exit)),
      Effect.ensuring(Effect.sync(() => this.#pendingTaskStarts.delete(key))),
    );
  }).bind(this);

  readonly #startTask = Effect.fn("AgentService.startNewTask")(function* (
    this: AgentService,
    input: StartAgentTaskInput,
    sender: ConversationMessageSender | undefined,
    timezone: string | undefined,
    fromChrome: boolean,
  ): Effect.fn.Return<AgentTask, AgentLifecycleFailed> {
    const taskId = yield* lifecycleStep("start task", () => {
      if (!this.listAgents().some((agent) => agent.id === input.agentId))
        throw new Error(sourceText("error.agent.unknown", { id: input.agentId }));
      const firstDraft = input.attachmentDraftIds?.[0];
      const titleText = input.text.trim() || (firstDraft ? (this.#mailbox.draftName(firstDraft) ?? "") : "");
      const threadId = this.#tasks.prepareThread(input.agentId, titleText, input.text, input.model);
      if (input.model) this.#threadModels.chosenByPerson(threadId);
      return threadId;
    });
    yield* this.sendMessage(
      {
        agentId: input.agentId,
        taskId,
        text: input.text,
        ...(input.attachmentDraftIds ? { attachmentDraftIds: input.attachmentDraftIds } : {}),
        ...(input.clientMessageId ? { clientMessageId: input.clientMessageId } : {}),
      },
      sender,
      timezone,
      fromChrome,
    ).pipe(
      Effect.tapError(() =>
        Effect.sync(() => {
          if (!this.#tasks.has(input.agentId, taskId)) return;
          this.#tasks.discard(this.#tasks.require(input.agentId, taskId));
          this.#tasks.changed(input.agentId);
        }),
      ),
      Effect.ensuring(Effect.sync(() => this.#tasks.forgetUnsavedThread(taskId))),
    );
    const task = yield* lifecycleStep("start task", () => this.#tasks.require(input.agentId, taskId));
    this.#nameThread(task, this.#tasks.startNaming(task, input.text));
    return this.#tasks.publicTask(task);
  }).bind(this);

  setTaskModel({ agentId, taskId, model }: SetThreadModelInput): ThreadModelChoice | null {
    if (model) this.#threadModels.chosenByPerson(this.#tasks.require(agentId, taskId).threadId);
    const chosen = this.#tasks.setModel(agentId, taskId, model);
    const agent = this.#store.get(agentId);
    const threadId = this.#tasks.threadId(taskId);
    if (agent && threadId) Effect.runFork(this.#changeModelOfOpenSessions(agent, [threadId]));
    return chosen;
  }

  readonly openWorkflowBuilder = Effect.fn("AgentService.openWorkflowBuilder")(function* (
    this: AgentService,
    input: OpenWorkflowBuilderInput,
  ): Effect.fn.Return<WorkflowBuilderSession, AgentLifecycleFailed> {
    yield* this.#builderWorkflowTitle(input.workflowId);
    const agent = yield* this.#runnableWorkflowBuilder();
    return this.#workflowBuilderSession(agent, input.workflowId);
  }).bind(this);

  readonly sendWorkflowBuilder = Effect.fn("AgentService.sendWorkflowBuilder")(function* (
    this: AgentService,
    input: SendWorkflowBuilderInput,
    sender?: ConversationMessageSender,
    timezone?: string,
  ): Effect.fn.Return<AgentTask, AgentLifecycleFailed> {
    const title = yield* this.#builderWorkflowTitle(input.workflowId);
    const agent = yield* this.#runnableWorkflowBuilder();
    const task = yield* this.#tasks
      .workflowThread(agent.id, input.workflowId, title)
      .pipe(Effect.mapError((cause) => new AgentLifecycleFailed({ operation: "open workflow builder thread", cause })));
    yield* this.sendMessage(
      {
        agentId: agent.id,
        taskId: task.taskId,
        text: workflowBuilderText(input),
        ...(input.attachmentDraftIds ? { attachmentDraftIds: input.attachmentDraftIds } : {}),
        ...(input.clientMessageId ? { clientMessageId: input.clientMessageId } : {}),
      },
      sender,
      timezone,
    );
    return yield* lifecycleStep("read workflow builder thread", () =>
      this.#tasks.publicTask(this.#tasks.require(agent.id, task.taskId)),
    );
  }).bind(this);

  readonly setWorkflowBuilderRuntime = Effect.fn("AgentService.setWorkflowBuilderRuntime")(function* (
    this: AgentService,
    input: SetWorkflowBuilderRuntimeInput,
  ): Effect.fn.Return<WorkflowBuilderSession, AgentLifecycleFailed> {
    const { provider } = input;
    if (!isKnownAgentProvider(provider))
      return yield* new AgentLifecycleFailed({
        operation: "set workflow builder model",
        cause: new Error(sourceText("error.agent.modelProviderMismatch")),
      });
    yield* this.#builderWorkflowTitle(input.workflowId);
    yield* this.#workflowBuilder();
    const agent = yield* this.updateAgent({
      agentId: WORKFLOW_BUILDER_AGENT_ID,
      provider,
      model: input.model,
      reasoningEffort: input.reasoningEffort,
    });
    return this.#workflowBuilderSession(agent, input.workflowId);
  }).bind(this);

  readonly #builderWorkflowTitle = Effect.fn("AgentService.builderWorkflowTitle")(function* (
    this: AgentService,
    workflowId: string,
  ): Effect.fn.Return<string, AgentLifecycleFailed> {
    const workflows = this.#workflowTools?.();
    if (!workflows)
      return yield* new AgentLifecycleFailed({
        operation: "find workflow",
        cause: new Error(sourceText("error.workflow.missing")),
      });
    const detail = yield* workflows.get(workflowId).pipe(toLifecycleFailed("find workflow"));
    return detail.summary.title;
  }).bind(this);

  readonly #workflowBuilder = Effect.fn("AgentService.workflowBuilder")(function* (
    this: AgentService,
  ): Effect.fn.Return<AgentSummary, AgentLifecycleFailed> {
    const existing = this.#store.get(WORKFLOW_BUILDER_AGENT_ID);
    if (existing) return existing;
    const created = yield* this.#store
      .getOrCreate(WORKFLOW_BUILDER_AGENT_ID, WORKFLOW_BUILDER_NAME, WORKFLOW_BUILDER_NAME)
      .pipe(
        Effect.flatMap((agent) =>
          this.#store.updateAgent({ agentId: agent.id, computerUse: false, memory: false, notifications: false }),
        ),
        toLifecycleFailed("create workflow builder"),
      );
    const instructions = yield* readAgentInstructionsFile(created.workspacePath).pipe(Effect.option);
    if (Option.isSome(instructions) && !instructions.value.exists)
      yield* saveAgentInstructionsFile(created.workspacePath, WORKFLOW_BUILDER_INSTRUCTIONS, "").pipe(
        Effect.catch((failure) =>
          Effect.sync(() => logger.warn("Could not write the workflow builder instructions.", toLogValue(failure))),
        ),
      );
    const starting = this.#runnableStartingChoice();
    if (!starting) return created;
    return yield* this.#landOnStartingChoice(created, starting).pipe(
      Effect.catch((failure) =>
        Effect.sync(() => {
          logger.warn("Could not set the starting model of the workflow builder.", toLogValue(failure.cause));
          return created;
        }),
      ),
    );
  }).bind(this);

  readonly #runnableWorkflowBuilder = Effect.fn("AgentService.runnableWorkflowBuilder")(function* (
    this: AgentService,
  ): Effect.fn.Return<AgentSummary, AgentLifecycleFailed> {
    const builder = yield* this.#workflowBuilder();
    const providers = this.getStatus().providers ?? [];
    const providerOff = providers.some((row) => row.id === builder.provider && row.off === true);
    if (!providerOff || builder.pendingRuntime || this.#runsTurn(builder.id)) return builder;
    const starting = this.#runnableStartingChoice();
    if (!starting || !providerCanRun(starting.provider, providers)) return builder;
    return yield* this.updateAgent({
      agentId: builder.id,
      provider: starting.provider,
      model: starting.model.id,
      reasoningEffort: starting.model.defaultReasoningEffort,
    }).pipe(
      Effect.catch((failure) =>
        Effect.sync(() => {
          logger.warn("Could not move the workflow builder to a provider that can run.", toLogValue(failure.cause));
          return builder;
        }),
      ),
    );
  }).bind(this);

  #workflowBuilderSession(agent: AgentSummary, workflowId: string): WorkflowBuilderSession {
    const runtime = agent.pendingRuntime ?? agent;
    const task = this.#tasks.workflowThreadOf(agent.id, workflowId);
    return {
      agentId: agent.id,
      provider: runtime.provider,
      model: runtime.model,
      reasoningEffort: runtime.reasoningEffort,
      task: task ? this.#tasks.publicTask(task) : null,
    };
  }

  readonly runQueuedMessageAsTask = Effect.fn("AgentService.runQueuedMessageAsTask")(function* (
    this: AgentService,
    input: RunQueuedMessageAsTaskInput,
  ): Effect.fn.Return<AgentTask, AgentLifecycleFailed> {
    const context = yield* lifecycleStep("find queued message", () => {
      if (this.channels.store.assignmentForDelivery(input.deliveryId))
        throw new Error(sourceText("error.backend.useChannelTaskControls"));
      const found = this.#mailbox.getDelivery(input.deliveryId);
      if (!found || found.delivery.recipientAgentId !== input.agentId || found.delivery.status !== "queued")
        throw new Error(sourceText("error.backend.queuedMessageUnavailable"));
      return found;
    });
    const task = yield* lifecycleStep("create task", () =>
      this.#tasks.create(input.agentId, context.delivery.text, "user"),
    );
    yield* this.#mailbox.moveToTask(input.agentId, input.deliveryId, task.taskId).pipe(
      toLifecycleFailed("move queued message"),
      Effect.tapError(() => Effect.sync(() => this.#tasks.discard(task))),
    );
    this.#returnClosedQuestions(input.agentId, input.deliveryId);
    const agent = this.#store.get(input.agentId);
    if (agent) {
      const snapshot = this.#conversation.ensureSnapshot(agent.id, agent.threadId);
      snapshot.messages = snapshot.messages.filter((message) => message.id !== input.deliveryId);
      this.#conversation.emitConversation(snapshot, "queue.message-moved-to-task", { deliveryId: input.deliveryId });
    }
    this.#mailboxSync.emitQueue(input.agentId);
    this.#nameThread(task, this.#tasks.startNaming(task, context.delivery.text));
    this.#tasks.changed(input.agentId);
    this.#drain.scheduleDrain(input.agentId);
    return this.#tasks.publicTask(task);
  }).bind(this);

  readonly branchTask = Effect.fn("AgentService.branchTask")(function* (
    this: AgentService,
    input: BranchAgentTaskInput,
    readerId: string,
  ): Effect.fn.Return<AgentTask, AgentLifecycleFailed | AgentTaskBranchFailed> {
    yield* lifecycleStep("find agent", () => {
      if (!this.listAgents().some((agent) => agent.id === input.agentId))
        throw new Error(sourceText("error.agent.unknown", { id: input.agentId }));
    });
    const task = yield* this.#tasks.branch(input);
    const through = task.branch?.throughMessageId;
    if (through)
      yield* lifecycleStep("mark branch read", () => this.#reader.markThreadRead(readerId, task.threadId, through));
    this.#tasks.changed(task.agentId);
    return this.#tasks.publicTask(task);
  }).bind(this);

  #returnTaskAnswers(task: { agentId: string; taskId: string }): Effect.Effect<void, AgentLifecycleFailed> {
    return this.#mailbox.returnTaskAnswers(task.agentId, task.taskId).pipe(
      toLifecycleFailed("return answers"),
      Effect.flatMap((moved) =>
        moved === 0
          ? Effect.void
          : Effect.sync(() => {
              this.#mailboxSync.emitQueue(task.agentId);
              this.#drain.scheduleDrain(task.agentId);
            }),
      ),
    );
  }

  stopTask(input: AgentTaskInput): Effect.Effect<void, AgentLifecycleFailed> {
    return this.#stopTask(input, true, true);
  }

  #cancelRunBetweenTurns(agentId: string, taskId: string): void {
    const deliveryId = this.#planContinuation.routineDeliveryOf(agentId, taskId);
    const context = deliveryId === null ? null : this.#mailbox.getDelivery(deliveryId);
    if (deliveryId === null || context?.delivery.status !== "running") return;
    const { turnId } = context.delivery;
    if (context.planContinuation?.queued || (turnId && this.#turn.isCompleting(turnId)))
      this.#routines.cancelRunOfDelivery(deliveryId);
  }

  readonly #stopTask = Effect.fn("AgentService.stopTask")(function* (
    this: AgentService,
    input: AgentTaskInput,
    byUser: boolean,
    endedByUser: boolean,
  ): Effect.fn.Return<void, AgentLifecycleFailed> {
    const task = yield* lifecycleStep("find task", () => this.#tasks.require(input.agentId, input.taskId));
    if (byUser) this.#tasks.stoppedByUser(task);
    if (this.#meet) yield* this.#meet.stopTask(task.taskId);
    this.#cancelRunBetweenTurns(task.agentId, task.taskId);
    yield* this.#drain.endPlanContinuation(task.agentId, task.taskId);
    this.#turn.endReportChecks(task.taskId);
    const waiting = this.#mailbox.waitingUserMessages(task.agentId, task.taskId);
    yield* this.#drain.keepStoppedMessages(task, waiting).pipe(toLifecycleFailed("keep stopped messages"));
    for (const { delivery } of waiting) this.#returnClosedQuestions(task.agentId, delivery.id);
    for (const message of this.#mailbox.queuedTaskMessages(task.agentId, task.taskId, { teammateAnswers: false }))
      yield* endedByUser
        ? this.cancelQueuedMessage(task.agentId, message.deliveryId)
        : this.#cancelQueued(task.agentId, message.deliveryId).pipe(
            Effect.tap(() => this.#relayHeldAnswers(message.deliveryId)),
          );
    const turnId = this.#conversation.loadedExecutionSnapshot(task.threadId)?.activeTurnId;
    if (turnId) {
      const tellsStarter = endedByUser && this.#mailbox.teammateStarter(task.agentId, task.taskId) !== null;
      this.#tasks.markStopped(task.taskId, turnId, {
        byUser: byUser || tellsStarter,
        byPerson: byUser || endedByUser,
      });
      yield* this.#steerAfterFailedStop(
        task.agentId,
        task.taskId,
        turnId,
        this.#interruptTurn(task.agentId, turnId, task.threadId, undefined, byUser),
      );
    } else if (byUser) yield* this.#tasks.releaseAfterLostWork(task.taskId);
    this.#tasks.changed(task.agentId);
  }).bind(this);

  #archiveCodexSession(task: AgentThreadRecord): void {
    const agent = this.#agentOnThread(task.agentId, task.threadId);
    const client = agent?.provider === "codex" ? this.#providers.runningAgentClient(agent) : null;
    this.#runCodexArchive(this.#threads.archiveCodexSession(task.agentId, task.threadId, client));
  }

  #runCodexArchive(work: Effect.Effect<void, ThreadOperationFailed>): void {
    Effect.runFork(
      work.pipe(
        Effect.catch((failure) =>
          Effect.sync(() => logger.warn("Could not update the Codex archive of a thread.", { error: failure.cause })),
        ),
        Effect.forkIn(this.#scope, { startImmediately: true }),
      ),
    );
  }

  closeTask(input: AgentTaskInput): Effect.Effect<void, AgentLifecycleFailed> {
    return this.#closeTask(input, true);
  }

  readonly #closeTask = Effect.fn("AgentService.closeTask")(function* (
    this: AgentService,
    input: AgentTaskInput,
    byUser: boolean,
  ): Effect.fn.Return<void, AgentLifecycleFailed> {
    const running = yield* lifecycleStep("find task", () => {
      const found = this.#tasks.requireClosable(input.agentId, input.taskId);
      if (byUser && this.#tasks.unfinished(found)) this.#tasks.stoppedByUser(found);
      return this.#conversation.loadedExecutionSnapshot(found.threadId)?.activeTurnId ||
        this.#turn.checksReport(found.taskId)
        ? this.#tasks.turnEnd(found.taskId)
        : null;
    });
    yield* this.#returnTaskAnswers(input);
    yield* this.#stopTask(input, false, byUser);
    if (running) yield* running.pipe(Effect.timeoutOption(TASK_STOP_WAIT_MS));
    yield* this.#returnTaskAnswers(input);
    const task = yield* lifecycleStep("find task", () => {
      const found = this.#tasks.requireClosable(input.agentId, input.taskId);
      if (this.#mailbox.taskBusy(found.agentId, found.taskId))
        throw new Error(sourceText("error.backend.threadStillRunning"));
      return found;
    });
    this.#tasks.closeWithWork(task);
    yield* this.#endClosedThreadWork(task.agentId, task.threadId);
    yield* this.#tasks.releaseHeldRequests(task);
    this.#attention.expireDetached(task.agentId, task.threadId);
    yield* this.#memoryReview.threadClosed(task.agentId, task.threadId);
    this.#drain.scheduleDrain(task.agentId);
  }).bind(this);

  readonly #endClosedThreadWork = Effect.fn("AgentService.endClosedThreadWork")(function* (
    this: AgentService,
    agentId: string,
    threadId: string,
  ) {
    if (!this.#tasks.threadClosedWithWork(threadId)) return;
    const turnId = this.#conversation.loadedExecutionSnapshot(threadId)?.activeTurnId;
    if (turnId && !this.#turn.selfStartedTurn(turnId)) return;
    const work: Effect.Effect<unknown, { readonly cause: unknown }> = turnId
      ? this.#interruptTurn(agentId, turnId, threadId)
      : this.#turn.stopThreadBackgroundWork(agentId, threadId);
    const ended = yield* Effect.result(work);
    if (Result.isFailure(ended))
      logger.warn("Could not stop the work of a closed thread.", { agentId, error: ended.failure.cause });
  }).bind(this);

  archiveTasks(input: ArchiveAgentTasksInput): ArchivedAgentTaskIds {
    const archived = this.#tasks.archiveIdle(input.agentId, input.taskIds);
    if (archived.length === 0) throw new Error(sourceText("error.backend.archiveThreadsInUse"));
    return { taskIds: archived.map((task) => task.taskId) };
  }

  reopenTask(input: AgentTaskInput): void {
    this.#tasks.restore(this.#tasks.require(input.agentId, input.taskId));
    this.#drain.scheduleDrain(input.agentId);
  }

  renameTask(input: AgentTaskInput, title: string): void {
    this.#tasks.rename(this.#tasks.require(input.agentId, input.taskId), title);
  }

  listTaskReads(
    agentId: string,
    memberId: string,
    options?: ConversationMarkerExclusions,
    includeUnopened = false,
  ): AgentTaskReadState[] {
    const open = this.#tasks.snapshot(agentId).tasks.filter((task) => task.state !== "closed");
    const visible = includeUnopened ? open : this.#routines.cards.threadsForReader(open, memberId);
    return visible
      .filter((task) => task.routineThreadOpened !== false)
      .slice(0, AGENT_THREAD_READS_LIMIT)
      .map((task) => ({ taskId: task.id, ...this.#reader.readThread(memberId, task.threadId, options) }));
  }

  markTaskRead(
    input: MarkAgentTaskReadInput,
    memberId: string,
    options?: ConversationMarkerExclusions,
  ): AgentTaskReadState {
    const task = this.#tasks.require(input.agentId, input.taskId);
    const previous = this.#reader.readThread(memberId, task.threadId, options).throughMessageId;
    const state = this.#reader.markThreadRead(memberId, task.threadId, input.throughMessageId, options);
    if (state.throughMessageId !== previous)
      this.#emit({ type: "agent-thread-reads-changed", agentId: input.agentId }, memberId);
    return { taskId: task.taskId, ...state };
  }

  readonly deleteTask = Effect.fn("AgentService.deleteTask")(function* (
    this: AgentService,
    input: AgentTaskInput,
    options: MessageRemovalOptions & { onlyWhile?: () => boolean } = {},
  ): Effect.fn.Return<void, AgentLifecycleFailed> {
    const requireAllowed = () => {
      if (options.onlyWhile?.() === false) throw new Error(sourceText("error.backend.threadStillRunning"));
    };
    const { task, wasOpen } = yield* lifecycleStep("archive task", () => {
      requireAllowed();
      const found = this.#tasks.requireClosable(input.agentId, input.taskId);
      if (
        this.#conversation.loadedExecutionSnapshot(found.threadId)?.activeTurnId ||
        this.#turn.checksReport(found.taskId)
      )
        throw new Error(sourceText("error.backend.threadStillRunning"));
      const wasOpen = found.closedAt === null;
      if (wasOpen) this.#tasks.close(found);
      return { task: found, wasOpen };
    });
    this.#attention.expireDetached(task.agentId, task.threadId);
    yield* this.#memoryReview.forgetThread(task.agentId, task.threadId);
    yield* this.#returnTaskAnswers(task);
    for (const message of this.#mailbox.queuedTaskMessages(task.agentId, task.taskId))
      yield* this.cancelQueuedMessage(task.agentId, message.deliveryId);
    yield* lifecycleStep("check task", () => {
      requireAllowed();
      if (!this.#mailbox.taskBusy(task.agentId, task.taskId)) return;
      if (wasOpen) this.#tasks.reopen(task);
      throw new Error(sourceText("error.backend.threadStillRunning"));
    });
    yield* this.#tasks.releaseHeldRequests(task);
    yield* this.#mailbox
      .deleteTaskMessages(task.agentId, task.taskId, options)
      .pipe(toLifecycleFailed("delete task messages"));
    yield* lifecycleStep("check task", () => {
      if (this.#mailbox.taskBusy(task.agentId, task.taskId))
        throw new Error(sourceText("error.backend.threadStillRunning"));
    });
    yield* this.#forgetExecutionThread(task.threadId);
    yield* lifecycleStep("delete task", () => {
      if (this.#mailbox.taskBusy(task.agentId, task.taskId))
        throw new Error(sourceText("error.backend.threadStillRunning"));
      this.#tasks.delete(task);
    });
    this.#messagePins.messagesDeleted(task.agentId);
    this.#browser.unshareThread(task.threadId);
    this.#drain.scheduleDrain(task.agentId);
  }).bind(this);

  deleteConversationMessage(
    input: DeleteConversationMessageInput,
    access: MessageDeleteAccess,
  ): Effect.Effect<void, MessageDeleteRefused | AgentLifecycleFailed> {
    return this.#messageDeletion.delete(input, access).pipe(
      Effect.tap(() =>
        Effect.sync(() => {
          this.#messagePins.messagesDeleted(input.agentId);
          this.followUps.reconcile();
        }),
      ),
      Effect.catchTag("StoredStateFailure", ({ cause }) =>
        Effect.fail(new AgentLifecycleFailed({ operation: "deleteConversationMessage", cause })),
      ),
    );
  }

  withdrawFeedback(input: WithdrawFeedbackInput): Effect.Effect<WithdrawFeedbackResult, AgentLifecycleFailed> {
    return this.#feedbackWithdrawal.withdrawCard(input).pipe(
      Effect.map(({ status }) => ({ status })),
      Effect.catchTags({
        StoredStateFailure: ({ cause }) =>
          Effect.fail(new AgentLifecycleFailed({ operation: "withdrawFeedback", cause })),
        ToolOperationFailed: ({ cause }) =>
          Effect.fail(new AgentLifecycleFailed({ operation: "withdrawFeedback", cause })),
      }),
    );
  }

  listPinnedMessages(agentId: string): PinnedMessagesSnapshot {
    return this.#messagePins.list(agentId);
  }

  setMessagePinned(
    input: SetMessagePinnedInput,
    pinner: Extract<MessagePinner, { kind: "person" }>,
  ): Effect.Effect<PinnedMessagesSnapshot, MessagePinRefused | AgentLifecycleFailed> {
    return this.#messagePins
      .set(input, pinner)
      .pipe(
        Effect.catchTag("StoredStateFailure", ({ cause }) =>
          Effect.fail(new AgentLifecycleFailed({ operation: "setMessagePinned", cause })),
        ),
      );
  }

  acknowledgeFailedTurn(agentId: string, turnId: string): void {
    this.#turn.acknowledgeFailedTurn(agentId, turnId);
  }

  readonly cancelQueuedMessage = Effect.fn("AgentService.cancelQueuedMessage")(function* (
    this: AgentService,
    agentId: string,
    deliveryId: string,
  ): Effect.fn.Return<void, AgentLifecycleFailed> {
    yield* this.#cancelQueued(agentId, deliveryId);
    const messageId = this.#mailbox.getDelivery(deliveryId)?.delivery.messageId;
    if (!messageId || this.#mailbox.teammateThreadOfRequest(agentId, messageId) === undefined)
      return yield* this.#relayHeldAnswers(deliveryId);
    const requesterIds = yield* this.#mailbox
      .answerFailedRequest(
        deliveryId,
        (taskId) => this.#tasks.threadId(taskId) !== null,
        (id) => this.#store.has(id),
        false,
        false,
        null,
        true,
      )
      .pipe(toLifecycleFailed("answer cancelled request"));
    for (const requesterId of requesterIds) {
      this.#mailboxSync.emitQueue(requesterId);
      this.#drain.scheduleDrain(requesterId);
    }
    yield* this.#relayHeldAnswers(deliveryId);
  }).bind(this);

  #cancelQueued(agentId: string, deliveryId: string): Effect.Effect<void, AgentLifecycleFailed> {
    return this.#queue.cancel(agentId, deliveryId).pipe(
      toLifecycleFailed("cancelQueuedMessage"),
      Effect.tap(() => Effect.sync(() => this.#returnClosedQuestions(agentId, deliveryId))),
    );
  }

  #relayHeldAnswers(deliveryId: string, note: Effect.Effect<void> = Effect.void): Effect.Effect<void> {
    return this.#turn
      .relayHeldAnswers(deliveryId, note)
      .pipe(Effect.catch((failure) => Effect.sync(() => this.#emitError("failed_request_answer_failed", failure))));
  }

  readonly #settleHeldQueues = Effect.fn("AgentService.settleHeldQueues")(function* (
    this: AgentService,
    agentIds: readonly string[],
  ) {
    yield* this.channels.wake();
    for (const agentId of agentIds) {
      for (const deliveryId of this.#mailbox.queuedDeliveryIds(agentId)) {
        if (
          !this.channels.store.assignmentForDelivery(deliveryId) ||
          this.#mailbox.getDelivery(deliveryId)?.resumeAfterUsageLimit ||
          !(yield* this.channels.requeueForLimit(deliveryId))
        )
          continue;
        yield* this.#mailbox.cancel(agentId, deliveryId);
        this.#mailboxSync.emitQueue(agentId);
      }
      const skipped = new Set(
        this.#routines
          .listRecordsFor(agentId)
          .filter((routine) => routine.limitPolicy === "skip")
          .map((routine) => routine.id),
      );
      if (skipped.size === 0 || this.#usageLimits.waitsForBackup(agentId)) continue;
      for (const delivery of [...this.listQueue(agentId).deliveries, ...this.#mailbox.taskRoutineDeliveries(agentId)]) {
        if (delivery.status !== "queued" || delivery.sender.kind !== "routine") continue;
        if (skipped.has(delivery.sender.routineId)) yield* this.#queue.cancel(agentId, delivery.id);
      }
    }
  });

  editQueuedMessage(
    agentId: string,
    input: QueueEditRequest,
    sender?: ConversationMessageSender,
    shownAttachments?: number,
  ): Effect.Effect<QueueSnapshot, AgentLifecycleFailed> {
    return lifecycleStep("editQueuedMessage", () =>
      this.#mailbox.finishedQueueEditAction(agentId, input.deliveryId, input.editId),
    ).pipe(
      Effect.flatMap((finished) =>
        this.#queue.edit(agentId, input, sender, shownAttachments).pipe(
          Effect.tap(() =>
            Effect.sync(() => {
              if (input.action === "save" && !finished) this.#markSender(input.deliveryId, sender);
            }),
          ),
        ),
      ),
      toLifecycleFailed("editQueuedMessage"),
    );
  }

  updateQueuedMessage(
    input: UpdateQueuedMessageInput,
    sender?: ConversationMessageSender,
    shownAttachments?: number,
  ): Effect.Effect<void, AgentLifecycleFailed> {
    return this.#queue.update(input, sender, shownAttachments).pipe(
      Effect.tap(() => Effect.sync(() => this.#markSender(input.deliveryId, sender))),
      toLifecycleFailed("updateQueuedMessage"),
    );
  }

  reorderQueue(input: ReorderQueueInput): Effect.Effect<void, AgentLifecycleFailed> {
    return this.#queue.reorder(input).pipe(toLifecycleFailed("reorderQueue"));
  }

  steerQueuedMessage(input: SteerQueuedMessageInput): Effect.Effect<void, AgentLifecycleFailed> {
    return this.#queue.steer(input).pipe(toLifecycleFailed("steerQueuedMessage"));
  }

  #meetCommandError() {
    return new AgentLifecycleFailed({
      operation: "join meeting",
      cause: new Error(sourceText(this.#meet ? "status.agent.meetUnavailable" : "status.agent.meetDisabled")),
    });
  }

  readonly sendMessage = Effect.fn("AgentService.sendMessage")(function* (
    this: AgentService,
    input: SendMessageInput,
    sender?: ConversationMessageSender,
    timezone?: string,
    fromChrome = false,
    privileged = true,
    supportsMeet = true,
  ): Effect.fn.Return<QueuedMessageReceipt, AgentLifecycleFailed> {
    const allowMeet = supportsMeet && privileged && !fromChrome && !this.#stopping;
    if (this.#meet && (meetCommand(input) || (allowMeet && isMeetRetryMessage(input)))) {
      if (!allowMeet || input.taskId || !this.#store.has(input.agentId)) return yield* this.#meetCommandError();
      const handled = yield* this.#meet.command(input, sender).pipe(toLifecycleFailed("handle meeting command"));
      if (handled) return handled;
    }
    const receipt = yield* this.#sendMessageOnce(input, sender, timezone, false, privileged);
    if (fromChrome)
      markDeliveries(
        this.#fromChrome,
        receipt.deliveries.map((delivery) => delivery.id),
      );
    return receipt;
  }).bind(this);

  readonly sendQueuedMessage = Effect.fn("AgentService.sendQueuedMessage")(function* (
    this: AgentService,
    input: SendMessageInput,
  ): Effect.fn.Return<QueuedMessageReceipt, AgentLifecycleFailed> {
    if (this.#meet && meetCommand(input)) return yield* this.#meetCommandError();
    return yield* this.#sendMessageOnce(input, undefined, undefined, true).pipe(
      Effect.mapError((failure) => {
        const cause = this.providerUnavailable(failure);
        return cause ? new AgentLifecycleFailed({ operation: failure.operation, cause }) : failure;
      }),
    );
  }).bind(this);

  failureReasons(error: unknown): string[] {
    return failureMessages(error)
      .filter(Boolean)
      .map((message) => this.#mcp.redact(message));
  }

  providerUnavailable(failure: unknown): ProviderUnavailableError | null {
    if (!(failure instanceof AgentLifecycleFailed) || failure.operation !== ENSURE_MESSAGE_PROVIDER) return null;
    const { cause } = failure;
    return new ProviderUnavailableError(this.#mcp.redact(cause instanceof Error ? cause.message : String(cause)), {
      cause,
    });
  }

  #noteClosedQuestions(deliveryId: string, threadId: string, titles: readonly string[]): void {
    if (titles.length === 0) return;
    this.#closedQuestionNotes.set(deliveryId, { threadId, titles });
    for (const oldest of this.#closedQuestionNotes.keys()) {
      if (this.#closedQuestionNotes.size <= CLOSED_QUESTION_NOTE_LIMIT) break;
      this.#closedQuestionNotes.delete(oldest);
    }
  }

  #returnClosedQuestions(agentId: string, deliveryId: string): void {
    const note = this.#closedQuestionNotes.get(deliveryId);
    if (!note) return;
    this.#closedQuestionNotes.delete(deliveryId);
    this.#attention.noteClosedQuestions(agentId, note.threadId, note.titles);
  }

  #markSender(deliveryId: string, sender: ConversationMessageSender | undefined): void {
    if (sender && this.#sentFromThisApp(sender)) markDeliveries(this.#sentHere, [deliveryId]);
    else this.#sentHere.delete(deliveryId);
  }

  #noteChannelPeople(deliveryId: string, personIds: Iterable<string>): void {
    this.#channelPeople.set(deliveryId, new Set([...(this.#channelPeople.get(deliveryId) ?? []), ...personIds]));
    for (const oldest of this.#channelPeople.keys()) {
      if (this.#channelPeople.size <= DELIVERY_MARK_LIMIT) break;
      this.#channelPeople.delete(oldest);
    }
  }

  readonly #sendMessageOnce = Effect.fn("AgentService.sendMessageOnce")(function* (
    this: AgentService,
    input: SendMessageInput,
    sender: ConversationMessageSender | undefined,
    timezone: string | undefined,
    fromScript = false,
    privileged = true,
  ): Effect.fn.Return<QueuedMessageReceipt, AgentLifecycleFailed> {
    const sendUserMessage = (idempotencyKey?: string) =>
      this.#sendUserMessage(
        input,
        sender,
        timezone,
        idempotencyKey,
        false,
        false,
        undefined,
        false,
        fromScript,
        privileged,
      );
    if (!input.clientMessageId) return yield* sendUserMessage();
    const idempotencyKey = userSendKey(sender, input.agentId, input.clientMessageId);
    this.#mailbox.forgetIdempotencyKeys("user-send:", new Date(Date.now() - USER_SEND_RETRY_WINDOW_MS));
    const stored = this.#mailbox.receiptForKey(idempotencyKey);
    if (stored) return stored;
    const pending = this.#pendingUserSends.get(idempotencyKey);
    if (pending) return yield* Deferred.await(pending);
    const send = Deferred.makeUnsafe<QueuedMessageReceipt, AgentLifecycleFailed>();
    this.#pendingUserSends.set(idempotencyKey, send);
    return yield* sendUserMessage(idempotencyKey).pipe(
      Effect.onExit((exit) => Deferred.done(send, exit)),
      Effect.ensuring(Effect.sync(() => this.#pendingUserSends.delete(idempotencyKey))),
    );
  }).bind(this);

  readonly #sendUserMessage = Effect.fn("AgentService.sendUserMessage")(function* (
    this: AgentService,
    input: SendMessageInput,
    sender: ConversationMessageSender | TeammateRequestSender | undefined,
    timezone: string | undefined,
    idempotencyKey?: string,
    welcome = false,
    agentSetup = false,
    relayed?: LiveVoiceRelayed,
    lateAnswer: { kind: LateAnswerKind; requestTurnId?: string; workflowStepId?: string } | false = false,
    fromScript = false,
    privileged = true,
    reaction = false,
  ) {
    const validateRecipient = yield* lifecycleStep("prepare message delivery", () =>
      this.#mailbox.prepareDelivery([input.agentId]),
    );
    if (this.#duplication.isPending(input.agentId))
      return yield* new AgentLifecycleFailed({
        operation: "send message",
        cause: new Error(sourceText("error.agent.unknown", { id: input.agentId })),
      });
    const agent = yield* this.#store.getOrCreate(input.agentId).pipe(toLifecycleFailed("load message agent"));
    const provider = this.#laneRunAgent(agent, input.taskId ?? null).provider;
    if (!this.#providers.startsAfterStore(provider) && !this.#providers.startsLate(provider))
      yield* this.#providers.ensureProvider(provider).pipe(
        Effect.catchIf(
          (failure) =>
            (lateAnswer || fromScript || this.#providers.signInRecheckPending(provider)) &&
            this.#providers.signInRequired(provider) &&
            failure.cause instanceof Error &&
            failure.cause.message ===
              this.#providers.status().providers?.find((status) => status.id === provider)?.message,
          () => Effect.void,
        ),
        toLifecycleFailed(ENSURE_MESSAGE_PROVIDER),
      );
    yield* lifecycleStep("validate message recipient", validateRecipient);
    const takeoverAnswer = lateAnswer && lateAnswer.kind === "takeover";
    const requestTurnId = lateAnswer ? lateAnswer.requestTurnId : undefined;
    const taskId = input.taskId;
    const unsavedThread = taskId ? this.#tasks.unsavedThread(agent.id, taskId) : null;
    const openTask =
      taskId && !unsavedThread
        ? yield* lifecycleStep("find message task", () => this.#tasks.requireOpen(agent.id, taskId))
        : null;
    const receipt = yield* this.#mailbox
      .enqueue({
        ...enqueuedSender(sender),
        ...(openTask ? { taskId: openTask.taskId } : {}),
        ...(taskId && unsavedThread ? { taskId, unsavedThread } : {}),
        recipientAgentIds: [agent.id],
        text: input.text,
        draftIds: input.attachmentDraftIds ?? [],
        ...(input.voiceRecordingDraftId ? { voiceRecordingDraftId: input.voiceRecordingDraftId } : {}),
        replyToMessageId: input.replyToMessageId ?? null,
        ...(idempotencyKey ? { idempotencyKey } : {}),
        ...(welcome ? { welcome } : {}),
        ...(agentSetup ? { agentSetup } : {}),
        ...(takeoverAnswer ? { takeoverAnswer } : {}),
        ...(requestTurnId ? { requestTurnId } : {}),
        ...(fromScript ? { fromScript } : {}),
      })
      .pipe(toLifecycleFailed("enqueue message"));
    const task =
      unsavedThread && taskId
        ? yield* lifecycleStep("find message task", () => this.#tasks.require(agent.id, taskId))
        : openTask;
    const [queued] = receipt.deliveries;
    const delivery = queued ? this.#mailbox.getDelivery(queued.id) : null;
    if (!delivery)
      return yield* new AgentLifecycleFailed({
        operation: "send message",
        cause: new Error(sourceText("error.agent.queuedMessageCreateFailed")),
      });
    const answeredStepId = lateAnswer ? lateAnswer.workflowStepId : undefined;
    const continuesStep =
      answeredStepId !== undefined && this.#routines.continueWorkflowStep(answeredStepId, delivery.delivery.id);
    const spokenHere = relayed !== undefined && sender === undefined;
    if (spokenHere) markDeliveries(this.#sentHere, [delivery.delivery.id]);
    else if (!sender || !("agentId" in sender)) this.#markSender(delivery.delivery.id, sender);
    if (relayed) {
      this.#liveVoiceRelayed.set(delivery.delivery.id, relayed);
      for (const deliveryId of this.#liveVoiceRelayed.keys()) {
        if (this.#liveVoiceRelayed.size <= LIVE_VOICE_RELAYED_LIMIT) break;
        this.#liveVoiceRelayed.delete(deliveryId);
      }
    }
    if (input.spoken === true) {
      this.#spokenDeliveries.add(delivery.delivery.id);
      for (const deliveryId of this.#spokenDeliveries) {
        if (this.#spokenDeliveries.size <= LIVE_VOICE_RELAYED_LIMIT) break;
        this.#spokenDeliveries.delete(deliveryId);
      }
    }
    if (task && this.#tasks.threadId(task.taskId) === null) {
      yield* this.cancelQueuedMessage(agent.id, delivery.delivery.id);
      if (idempotencyKey) this.#mailbox.forgetIdempotencyKey(idempotencyKey);
      return yield* new AgentLifecycleFailed({
        operation: "send message",
        cause: new Error(sourceText("error.backend.threadArchived")),
      });
    }
    if (timezone !== undefined) this.#routines.noteDeliveryTimezone(delivery.delivery.id, timezone);
    const targetThreadId = task?.threadId ?? agent.threadId;
    const snapshot = this.#conversation.ensureSnapshot(agent.id, targetThreadId);
    if (!task) this.#mailboxSync.syncMailboxMessages(snapshot);
    if (!welcome && !agentSetup && !takeoverAnswer && delivery.delivery.sender.kind === "user")
      this.#checkFeedback(snapshot);
    if (!task && !welcome && !takeoverAnswer) {
      const { text, attachments } = delivery.delivery;
      yield* this.#updateMessagePreview(
        agent.id,
        requestPreview(text, attachments, agentNamesById(this.#store.list())),
        "request",
      );
    }
    const waitingTurnId = snapshot.activeTurnId;
    const fromOwner =
      !welcome &&
      !agentSetup &&
      !lateAnswer &&
      !reaction &&
      delivery.delivery.sender.kind === "user" &&
      this.#sentByOwner(this.#mailbox.senderMember(delivery.delivery.messageId)?.id);
    const answersQuestion =
      targetThreadId !== null &&
      waitingTurnId !== null &&
      this.#attention.asksUserInTurn(agent.id, targetThreadId, waitingTurnId, fromOwner);
    const spoken = relayed !== undefined || input.spoken === true;
    const runAgent = this.#threadAgent(agent, task?.threadId);
    const runsOnClaude = runAgent.provider === "claude";
    const compacts = this.#drain.compactsTypedCommand(runAgent, delivery.delivery.id);
    if (targetThreadId) {
      if (fromScript) this.#attention.cancelReleasedTakeovers(agent.id, targetThreadId);
      else if (!welcome && !agentSetup && !lateAnswer && !compacts)
        this.#attention.closeDetachedForUserMessage(agent.id, targetThreadId, privileged, spoken);
      this.#noteClosedQuestions(
        delivery.delivery.id,
        targetThreadId,
        compacts || (runsOnClaude && isCompactCommand(delivery.delivery.text))
          ? []
          : this.#attention.takeClosedQuestions(agent.id, targetThreadId),
      );
    }
    const releaseQuestions = Effect.sync(() => {
      if (!targetThreadId || fromScript || continuesStep) return;
      if (waitingTurnId && !this.#stopHolds(agent.id, task?.taskId ?? null, waitingTurnId))
        this.#attention.releaseForUserMessage(agent.id, targetThreadId, waitingTurnId, privileged, spoken, fromOwner);
    });
    const openWelcome =
      !task && !welcome && !agentSetup && !lateAnswer && !answersQuestion && delivery.delivery.sender.kind === "user"
        ? this.#mailbox.openWelcomeDelivery(agent.id)
        : undefined;
    if (openWelcome) yield* this.#skipWelcome(agent.id, openWelcome, snapshot.activeTurnId);
    if (!runsOnClaude && !compacts) yield* releaseQuestions;
    yield* this.#steerWhenBusy(
      fromScript || openWelcome || compacts || continuesStep ? { ...agent, busyMessageMode: "queue" } : agent,
      task,
      snapshot,
      delivery.delivery.id,
      true,
      false,
      runsOnClaude ? releaseQuestions : Effect.void,
      answersQuestion,
    );
    if (!task) {
      this.#emit({ type: "agents-changed", agents: this.listAgents() });
      this.#conversation.emitConversation(snapshot);
    }
    this.#mailboxSync.emitQueue(agent.id);
    this.#usageLimits.retry(agent.id);
    this.#drain.trySignInAgain(agent.id);
    this.#drain.scheduleDrain(agent.id);
    return receipt;
  }, Effect.uninterruptible).bind(this);

  #spokenTurnMembers(turnId: string): Set<string | null> {
    const members = new Set<string | null>();
    for (const deliveryId of this.#spokenDeliveries) {
      const delivery = this.#mailbox.getDelivery(deliveryId)?.delivery;
      if (delivery?.turnId === turnId) members.add(this.#mailbox.senderMember(delivery.messageId)?.id ?? null);
    }
    return members;
  }

  #tagReferences(agentId: string, threadId: string | null): TagReferenceSource {
    return {
      tab: (tabId) => {
        if (threadId) this.#browser.shareTab(tabId, { agentId, threadId });
        return this.#browser.agentTab(tabId, agentId);
      },
      thread: (taskId) => {
        if (!this.#tasks.has(agentId, taskId)) return null;
        const task = this.#tasks.publicTask(this.#tasks.require(agentId, taskId));
        const redact = (text: string | null | undefined) => (text ? this.#mcp.redact(text) : null);
        if (task.state === "running") return { title: task.title, state: "working", detail: redact(task.progress) };
        if (task.state === "queued") return { title: task.title, state: "queued", detail: null };
        if (task.outcome === "failed") return { title: task.title, state: "failed", detail: redact(task.error) };
        if (task.outcome === null) return { title: task.title, state: "idle", detail: null };
        const answer = this.#store.database.readAgentHistory(agentId, task.threadId, { author: "assistant", limit: 1 })
          .messages[0]?.message.text;
        return { title: task.title, state: task.outcome === "completed" ? "done" : "stopped", detail: redact(answer) };
      },
    };
  }

  readonly #wakeAgentsAfterRestart = Effect.fn("AgentService.wakeAgentsAfterRestart")(function* (
    this: AgentService,
    chats: readonly UnfinishedChatWork[],
  ) {
    for (const chat of chats)
      yield* this.#startReminderTurn(chat.agentId, {
        current: () => this.#restartStops.wakeNote(chat.threadId) !== undefined,
      }).pipe(
        Effect.catch((error) =>
          Effect.sync(() =>
            logger.warn("Could not start a turn for work that a restart stopped.", {
              agentId: chat.agentId,
              operation: error.operation,
            }),
          ),
        ),
      );
  });

  readonly #startReminderTurn = Effect.fn("AgentService.startReminderTurn")(function* (
    this: AgentService,
    agentId: string,
    reminder: { ref?: ReminderReference; current: () => boolean },
  ) {
    const agent = this.#store.get(agentId);
    if (!agent?.threadId || this.#stopping) return false;
    const validateRecipient = yield* lifecycleStep("prepare reminder delivery", () =>
      this.#mailbox.prepareDelivery([agentId]),
    );
    if (!this.#providers.wakesAfterIdleStop(agent.provider))
      yield* this.#providers.ensureProvider(agent.provider).pipe(toLifecycleFailed("ensure reminder provider"));
    yield* lifecycleStep("validate reminder recipient", validateRecipient);
    const receipt = yield* this.#mailbox
      .enqueue({ sender: { kind: "user" }, recipientAgentIds: [agentId], text: "OpenBot", reminder })
      .pipe(toLifecycleFailed("enqueue reminder"));
    if (!receipt.deliveries[0]) return false;
    const snapshot = this.#conversation.ensureSnapshot(agentId, agent.threadId);
    this.#mailboxSync.syncMailboxMessages(snapshot);
    this.#conversation.emitConversation(snapshot);
    this.#mailboxSync.emitQueue(agentId);
    this.#drain.scheduleDrain(agentId);
    return true;
  }, Effect.uninterruptible).bind(this);

  readonly #skipWelcome = Effect.fn("AgentService.skipWelcome")(function* (
    this: AgentService,
    agentId: string,
    welcome: { readonly id: string; readonly status: string; readonly turnId: string | null },
    startedTurnId: string | null,
  ) {
    const skipFailed = (failure: { readonly cause: unknown }) =>
      Effect.sync(() => logger.warn("The welcome turn could not be skipped.", { agentId, error: failure.cause }));
    if (welcome.status === "queued") {
      yield* this.#queue.cancel(agentId, welcome.id).pipe(Effect.catch(skipFailed));
      return;
    }
    const turnId = welcome.turnId ?? startedTurnId;
    if (!turnId) {
      this.#welcomeSkips.add(agentId);
      return;
    }
    this.#turn.skipWelcomeReply(turnId);
    const keepReply = Effect.sync(() => this.#turn.keepWelcomeReply(turnId));
    yield* this.#interruptTurn(agentId, turnId).pipe(
      Effect.flatMap((stopped) => (stopped ? Effect.void : keepReply)),
      Effect.catch((failure) => keepReply.pipe(Effect.andThen(skipFailed(failure)))),
      Effect.forkIn(this.#scope),
    );
  });

  #skipStartedWelcome(agentId: string, threadId: string, turnId: string): void {
    if (this.#store.get(agentId)?.threadId !== threadId || !this.#welcomeSkips.delete(agentId)) return;
    const welcome = this.#mailbox.openWelcomeDelivery(agentId);
    if (welcome && this.#scope.state._tag !== "Closed")
      Effect.runFork(this.#skipWelcome(agentId, welcome, turnId).pipe(Effect.forkIn(this.#scope)));
  }

  #stoppedTurn(agentId: string, taskId: string | null): string | null {
    return taskId === null ? (this.#stoppedTurns.get(agentId) ?? null) : this.#tasks.stoppedTurn(taskId);
  }

  readonly #steerWhenBusy = Effect.fn("AgentService.steerWhenBusy")(function* (
    this: AgentService,
    agent: AgentSummary,
    task: Pick<AgentThreadRecord, "taskId" | "threadId"> | null,
    snapshot: ConversationSnapshot,
    deliveryId: string,
    explain: boolean,
    wait: boolean,
    afterSteer: Effect.Effect<void> = Effect.void,
    answersQuestion = false,
    ownTurn: OwnTurnReason | null = null,
  ): Effect.fn.Return<AgentMessageSteer> {
    const notSteered = <Reason extends AgentMessageSteer>(reason: Reason) => afterSteer.pipe(Effect.as(reason));
    const steerTurnId = this.#turnToSteer(agent.id, task?.taskId ?? null, snapshot);
    const steers = this.#steersWhenBusy(agent);
    if (!steerTurnId) {
      if (snapshot.activeTurnId === null)
        this.#steerOnceTurnStarts(agent, deliveryId, task?.taskId ?? null, snapshot.threadId);
      return yield* notSteered(null);
    }
    const runAgent = this.#threadAgent(agent, task?.threadId);
    const model = this.#drain.modelForTurn(agent.id, steerTurnId) ?? runAgent.model;
    if (!agentSteersTurns({ provider: runAgent.provider, model }, this.#endpoints.available())) {
      if (explain && steers) yield* this.#markSteerFallback(agent.id, deliveryId, "provider-unsupported");
      return yield* notSteered("provider-unsupported");
    }
    if (this.#routineRunsTurn(agent, task?.threadId ?? null, steerTurnId)) {
      if (explain && steers) yield* this.#markSteerFallback(agent.id, deliveryId, "steer-failed");
      return yield* notSteered("routine-run");
    }
    if (!steers) return yield* notSteered("recipient-queues");
    if (ownTurn) return yield* notSteered(ownTurn);
    if (explain && !answersQuestion && this.#servesAgentRequest(agent.id, steerTurnId, task?.taskId ?? null)) {
      yield* this.#markSteerFallback(agent.id, deliveryId, "steer-failed");
      return yield* notSteered("recipient-queues");
    }
    const steer = this.#steerSentMessage(
      agent,
      snapshot.threadId ?? agent.threadId,
      deliveryId,
      steerTurnId,
      explain,
    ).pipe(Effect.ensuring(afterSteer));
    if (wait) return yield* steer;
    yield* steer.pipe(Effect.forkIn(this.#scope));
    return null;
  });

  #turnToSteer(agentId: string, taskId: string | null, snapshot: ConversationSnapshot): string | null {
    const turnId = snapshot.activeTurnId;
    return turnId !== null && !this.#stopHolds(agentId, taskId, turnId) ? turnId : null;
  }

  #stopHolds(agentId: string, taskId: string | null, turnId: string): boolean {
    return turnId === this.#stoppedTurn(agentId, taskId) && this.#failedStops.get(stopKey(agentId, taskId)) !== turnId;
  }

  #steerAfterFailedStop<E>(
    agentId: string,
    taskId: string | null,
    turnId: string,
    stop: Effect.Effect<boolean, E>,
  ): Effect.Effect<boolean, E> {
    const key = stopKey(agentId, taskId);
    return Effect.suspend(() => {
      this.#failedStops.delete(key);
      return stop.pipe(
        Effect.onExit((exit) =>
          Effect.sync(() => {
            if (!Exit.isSuccess(exit) || !exit.value) this.#failedStops.set(key, turnId);
          }),
        ),
      );
    });
  }

  #steersWhenBusy(agent: AgentSummary): boolean {
    return (agent.busyMessageMode ?? this.#busyMessageMode()) === "steer";
  }

  #steerOnceTurnStarts(agent: AgentSummary, deliveryId: string, taskId: string | null, threadId: string | null): void {
    if (threadId && this.#steersWhenBusy(agent) && this.#mailbox.laneActive(agent.id, taskId))
      this.#steersAfterTurnStart.set(deliveryId, { agentId: agent.id, taskId, threadId });
  }

  #steerAfterTurnStart(agentId: string, threadId: string): void {
    const waiting: Array<{ deliveryId: string; taskId: string | null }> = [];
    for (const [deliveryId, pending] of this.#steersAfterTurnStart) {
      const delivery = this.#mailbox.getDelivery(deliveryId)?.delivery;
      if (delivery?.status !== "queued" || delivery.steerFallback) this.#steersAfterTurnStart.delete(deliveryId);
      else if (pending.agentId === agentId && pending.threadId === threadId) {
        this.#steersAfterTurnStart.delete(deliveryId);
        waiting.push({ deliveryId, taskId: pending.taskId });
      }
    }
    if (waiting.length === 0 || this.#scope.state._tag === "Closed") return;
    Effect.runFork(
      Effect.forEach(
        waiting,
        ({ deliveryId, taskId }) => this.#steerStartedTurn(agentId, threadId, deliveryId, taskId),
        {
          discard: true,
        },
      ).pipe(
        Effect.catchCause((cause) =>
          Cause.hasInterruptsOnly(cause)
            ? Effect.void
            : Effect.sync(() => this.#emitError("message_steer_failed", Cause.squash(cause), agentId)),
        ),
        Effect.forkIn(this.#scope, { startImmediately: true }),
      ),
    );
  }

  readonly #steerStartedTurn = Effect.fn("AgentService.steerStartedTurn")(function* (
    this: AgentService,
    agentId: string,
    threadId: string,
    deliveryId: string,
    taskId: string | null,
  ) {
    const agent = this.#store.get(agentId);
    const delivery = this.#mailbox.getDelivery(deliveryId)?.delivery;
    if (!agent || delivery?.status !== "queued" || delivery.steerFallback) return;
    if (delivery.sender.kind === "agent") {
      yield* this.#steerAgentMessage(agentId, deliveryId, true);
      return;
    }
    const task = taskId === null ? null : this.#runningTask(agentId, taskId);
    if (taskId !== null && !task) return;
    const snapshot = task?.snapshot ?? this.#conversation.ensureSnapshot(agentId, threadId);
    if (snapshot.activeTurnId === null) return;
    yield* this.#steerWhenBusy(agent, task, snapshot, deliveryId, true, true);
  });

  #returnChannelResults(channelId: string): void {
    if (this.#scope.state._tag === "Closed") return;
    Effect.runFork(
      this.#channelRequestReturns.reconcile(channelId).pipe(
        Effect.catchCause((cause) =>
          Cause.hasInterruptsOnly(cause)
            ? Effect.void
            : Effect.sync(() => this.#emitError("channel_request_return_failed", Cause.squash(cause))),
        ),
        Effect.forkIn(this.#scope, { startImmediately: true }),
      ),
    );
  }

  #noNewChatRequestOutsideRoutines(agentId: string): boolean {
    const request = this.#requestedNewChats.get(agentId);
    return request === undefined || request.by === "routine";
  }

  #routineRunOfNewChat(agentId: string): "open" | "ended" | "stopped" | null {
    const request = this.#requestedNewChats.get(agentId);
    if (request?.by !== "routine") return null;
    const status = this.#routines.runForDelivery(request.deliveryId)?.status;
    if (status === "queued" || status === "running" || status === "needs-attention") return "open";
    return status === "succeeded" || status === "failed" ? "ended" : "stopped";
  }

  #waitsForTeammateNewChat(agentId: string, deliveryId: string): boolean {
    const request = this.#requestedNewChats.get(agentId);
    const sender = this.#mailbox.getDelivery(deliveryId)?.delivery.sender;
    return request?.by === "teammate" && sender?.kind === "agent" && sender.agentId === request.requesterId;
  }

  #steerAgentMessage(recipientAgentId: string, deliveryId: string, wait: boolean): Effect.Effect<AgentMessageSteer> {
    const agent = this.#store.get(recipientAgentId);
    const entry = this.#mailbox.runningTurnEntry(deliveryId);
    if (!agent || entry === null) return Effect.succeed(null);
    const { taskId, task, snapshot } = this.#deliveryLane(recipientAgentId, deliveryId);
    if (!snapshot?.activeTurnId) {
      const threadId = taskId === null ? agent.threadId : this.#tasks.threadId(taskId);
      this.#steerOnceTurnStarts(agent, deliveryId, taskId, threadId);
      return Effect.succeed(null);
    }
    const ownTurn = this.#ownTurnReason(recipientAgentId, entry, snapshot.activeTurnId, taskId, deliveryId);
    return this.#steerWhenBusy(agent, task, snapshot, deliveryId, false, wait, Effect.void, false, ownTurn);
  }

  #deliveryLane(agentId: string, deliveryId: string) {
    const taskId = this.#mailbox.taskIdForDelivery(deliveryId);
    const task = taskId === null ? null : this.#runningTask(agentId, taskId);
    return { taskId, task, snapshot: taskId === null ? this.#conversation.snapshot(agentId) : task?.snapshot };
  }

  #personWaits(agentId: string, deliveryId: string): AgentPersonWait[] {
    const turnId = this.#deliveryLane(agentId, deliveryId).snapshot?.activeTurnId;
    return turnId ? this.#attention.waitsInTurn(agentId, turnId) : [];
  }

  #ownTurnReason(
    agentId: string,
    entry: "joins" | OwnTurnReason,
    turnId: string | null,
    taskId: string | null,
    deliveryId: string,
  ): OwnTurnReason | null {
    if (turnId === null) return null;
    if (taskId === null && this.#waitsForTeammateNewChat(agentId, deliveryId)) return "new-chat";
    if (entry !== "joins" && entry !== "own-turn") return entry;
    if (this.#personTurn(agentId, turnId, taskId)) return "person-turn";
    if (entry === "own-turn") return entry;
    const inTurn = this.#turnDeliveries(agentId, turnId, taskId).map(({ delivery }) => delivery.id);
    if ([deliveryId, ...inTurn].some((id) => this.#mailbox.answersHandedOnRequest(id))) return "own-turn";
    const recipientEndsChat = taskId === null && this.#requestedNewChats.get(agentId)?.by === "self";
    return recipientEndsChat || this.#noticeWaitsForQuietTurn(agentId, turnId, taskId, deliveryId) ? "own-turn" : null;
  }

  #turnDeliveries(agentId: string, turnId: string, taskId: string | null) {
    const linked = this.#mailbox.findDeliveriesByTurn(agentId, turnId);
    return linked.length > 0 ? linked : this.#mailbox.startingDeliveriesForAgent(agentId, taskId);
  }

  #noticeWaitsForQuietTurn(agentId: string, turnId: string, taskId: string | null, deliveryId: string): boolean {
    const notice = this.#mailbox.getDelivery(deliveryId)?.delivery;
    const followsUpOwnAnswer: FollowsUpOwnAnswer = (delivery) => this.#mailbox.followsUpOwnAnswer(delivery);
    if (!notice || !quietTeammateDelivery(notice, followsUpOwnAnswer)) return false;
    const deliveries = this.#turnDeliveries(agentId, turnId, taskId);
    return (
      deliveries.length > 0 &&
      deliveries.every(({ delivery }) =>
        quietTeammateTurnDelivery(delivery, (request) => this.#mailbox.hasOwnReplyFrom(request.id), followsUpOwnAnswer),
      )
    );
  }

  #runningTask(
    agentId: string,
    taskId: string,
  ): { taskId: string; threadId: string; snapshot: ConversationSnapshot } | null {
    const threadId = this.#tasks.threadId(taskId);
    const snapshot =
      threadId === null
        ? undefined
        : this.#conversation.workingTaskSnapshots(agentId).find((candidate) => candidate.threadId === threadId);
    return threadId !== null && snapshot ? { taskId, threadId, snapshot } : null;
  }

  #servesAgentRequest(agentId: string, turnId: string, taskId: string | null): boolean {
    return this.#turnDeliveries(agentId, turnId, taskId).some(
      ({ delivery }) =>
        (teammateRequest(delivery, (followUp) => this.#mailbox.followsUpOwnAnswer(followUp)) ||
          this.#mailbox.answersHandedOnRequest(delivery.id)) &&
        !this.#mailbox.steeredIntoOtherWork(delivery.id),
    );
  }

  #personTurn(agentId: string, turnId: string, taskId: string | null): boolean {
    const deliveries = this.#turnDeliveries(agentId, turnId, taskId);
    return (
      deliveries.length > 0 &&
      deliveries.every(
        ({ delivery }) =>
          delivery.sender.kind === "user" && this.#sentByOwner(this.#mailbox.senderMember(delivery.messageId)?.id),
      )
    );
  }

  #sentByOwner(memberId: string | undefined): boolean {
    return memberId === undefined || !(this.channels.hooks.remotePerson?.(memberId) ?? false);
  }

  readonly #steerSentMessage = Effect.fn("AgentService.steerSentMessage")(function* (
    this: AgentService,
    agent: AgentSummary,
    threadId: string | null,
    deliveryId: string,
    turnId: string,
    explain: boolean,
  ): Effect.fn.Return<AgentMessageSteer> {
    return yield* this.#queue.steer({ agentId: agent.id, deliveryId, expectedTurnId: turnId }, true).pipe(
      Effect.as("steered" as const),
      Effect.catch((failure) =>
        Effect.gen({ self: this }, function* () {
          logger.warn("A message sent to steer the running turn waits in the queue.", {
            agentId: agent.id,
            error: failure.cause,
          });
          if (this.#conversation.ensureSnapshot(agent.id, threadId).activeTurnId !== turnId) return null;
          if (explain) {
            yield* this.#markSteerFallback(agent.id, deliveryId, "steer-failed");
            this.#mailboxSync.emitQueue(agent.id);
          }
          return "steer-failed" as const;
        }),
      ),
    );
  });

  #markSteerFallback(agentId: string, deliveryId: string, reason: QueueSteerFallback): Effect.Effect<void> {
    return this.#mailbox
      .markSteerFallback(deliveryId, reason)
      .pipe(
        Effect.catch((failure) =>
          Effect.sync(() =>
            logger.warn("Could not record why a message waits in the queue.", { agentId, error: failure.cause }),
          ),
        ),
      );
  }

  readonly setMessageReaction = Effect.fn("AgentService.setMessageReaction")(function* (
    this: AgentService,
    input: SetMessageReactionInput,
    sender?: ConversationMessageSender,
    privileged = true,
  ) {
    const agent = yield* this.#store.existing(input.agentId).pipe(toLifecycleFailed("load reaction agent"));
    const snapshot = this.#conversation.ensureSnapshot(agent.id, agent.threadId);
    if (!snapshot.messages.some((message) => message.id === input.messageId)) {
      const [message] = this.#store.database.readConversationMessages(agent.id, agent.threadId, [input.messageId]);
      if (message) snapshot.messages.push(message);
    }
    const message = snapshot.messages.find((candidate) => candidate.id === input.messageId);
    if (!message) {
      return yield* new AgentLifecycleFailed({
        operation: "set message reaction",
        cause: new Error(sourceText("error.agent.messageUnavailable")),
      });
    }
    const previous = this.#mailbox.reactionFor(agent.id, input.messageId);
    const answer =
      message.author === "assistant" && message.status === "completed" && input.emoji !== previous ? input.emoji : null;
    const saveReaction = (emoji: SetMessageReactionInput["emoji"]) =>
      this.#mailbox.setReaction(agent.id, input.messageId, { kind: "user" }, emoji).pipe(
        toLifecycleFailed("set message reaction"),
        Effect.tap(() =>
          Effect.sync(() => {
            this.#mailboxSync.syncMailboxMessages(snapshot);
            this.#conversation.emitConversation(snapshot);
          }),
        ),
      );
    yield* saveReaction(input.emoji);
    if (!answer) return;
    yield* this.#sendUserMessage(
      { agentId: agent.id, text: answer, replyToMessageId: input.messageId },
      sender,
      undefined,
      undefined,
      false,
      false,
      undefined,
      false,
      false,
      privileged,
      true,
    ).pipe(Effect.tapError(() => saveReaction(previous).pipe(Effect.ignore)));
  }, Effect.uninterruptible).bind(this);

  #deliveryThreadId(deliveryId: string): string | null {
    const assignment = this.channels.store.assignmentForDelivery(deliveryId);
    return assignment
      ? this.channels.store.context(assignment.channelId, assignment.agentId).threadId
      : (this.#tasks.threadForDelivery(deliveryId) ?? this.messaging.threadForDelivery(deliveryId));
  }

  interrupt(
    agentId: string,
    turnId: string,
    requestedThreadId?: string,
    options: { dropsQueued?: boolean } = {},
  ): Effect.Effect<void, AgentLifecycleFailed> {
    return Effect.suspend(() => {
      const executionThreadId =
        requestedThreadId ?? this.#conversation.channelThreadWithTurn(agentId, turnId) ?? undefined;
      if (!executionThreadId) {
        rememberBoundedMapEntry(this.#stoppedTurns, agentId, turnId, BOUNDED_TURN_TRACKING_LIMIT);
        this.#tasks.turnStoppedByUser(agentId, turnId);
      } else this.#turn.dropWaitingStop(turnId);
      const taskId = executionThreadId ? this.#tasks.taskForThread(executionThreadId) : null;
      if (taskId !== null) this.#cancelRunBetweenTurns(agentId, taskId);
      const endContinuation =
        executionThreadId && taskId === null ? Effect.void : this.#drain.endPlanContinuation(agentId, taskId);
      const stop = this.#interruptTurn(
        agentId,
        turnId,
        executionThreadId,
        undefined,
        options.dropsQueued === true,
        true,
      );
      return endContinuation.pipe(
        Effect.andThen(executionThreadId ? stop : this.#steerAfterFailedStop(agentId, null, turnId, stop)),
      );
    }).pipe(Effect.asVoid);
  }

  #stopTurnCommands(
    agentId: string,
    owner: { client: AgentClient | null | undefined; externalThreadId: string } | null,
    turnId: string,
  ): Effect.Effect<void> {
    if (!owner?.client?.stopTurnCommands || this.#scope.state._tag === "Closed") return Effect.void;
    return Effect.result(
      owner.client
        .stopTurnCommands(owner.externalThreadId, turnId)
        .pipe(Effect.timeoutOption(TURN_COMMAND_STOP_WAIT_MS)),
    ).pipe(
      Effect.tap((stopped) =>
        Effect.sync(() => {
          if (Result.isFailure(stopped))
            logger.warn("The provider did not stop the commands of a stopped turn.", {
              agentId,
              error: stopped.failure.cause,
            });
          else if (Option.isNone(stopped.success))
            logger.warn("The provider did not stop the commands of a stopped turn in time.", { agentId });
        }),
      ),
      Effect.forkIn(this.#scope, { uninterruptible: false }),
      Effect.asVoid,
    );
  }

  readonly #interruptTurn = Effect.fn("AgentService.interruptTurn")(function* (
    this: AgentService,
    agentId: string,
    turnId: string,
    executionThreadId?: string,
    mayStop?: () => boolean,
    dropsQueued = false,
    stopsCommands = false,
  ) {
    const savedAgent = yield* this.#store.existing(agentId).pipe(toLifecycleFailed("load interrupted agent"));
    const agent = this.#threadAgent(savedAgent, executionThreadId);
    const children = executionThreadId || mayStop ? [] : this.#turn.workingCodexChildren(agentId, turnId);
    if (children.length > 0 && this.#turn.turnStartedAt(turnId) === null) {
      const exits = yield* Effect.forEach(
        children,
        (child) =>
          Effect.exit(
            child.client.request(
              "turn/interrupt",
              { threadId: child.threadId, turnId: child.turnId },
              decodeRecordResponse,
            ),
          ),
        { concurrency: "unbounded" },
      );
      const failure = exits.every(Exit.isFailure) ? exits.find(Exit.isFailure) : undefined;
      if (failure) {
        return yield* new AgentLifecycleFailed({
          operation: "interrupt subagent turn",
          cause: Cause.squash(failure.cause),
        });
      }
      if (stopsCommands)
        yield* Effect.forEach(
          children.filter((_, index) => {
            const exit = exits[index];
            return exit !== undefined && Exit.isSuccess(exit);
          }),
          (child) =>
            this.#stopTurnCommands(agentId, { client: child.client, externalThreadId: child.threadId }, child.turnId),
          { discard: true },
        );
      return true;
    }
    if (
      !executionThreadId &&
      !mayStop &&
      agent.provider === "claude" &&
      this.#turn.turnStartedAt(turnId) === null &&
      this.#turn.runsSubagents(agentId, turnId)
    ) {
      yield* this.stopBackgroundWork(agentId);
      return true;
    }
    if (!mayStop && this.#turn.turnStartedAt(turnId) === null && !this.#turn.isCompleting(turnId)) {
      const owner = this.#conversation.snapshotWithTurn(agentId, turnId);
      if (
        (!owner || this.#turn.hasEnded(turnId)) &&
        (yield* this.#settleTurnWithoutProvider(agentId, turnId, executionThreadId))
      )
        return true;
    }
    const turnClient = this.#runningTurnClient(turnId);
    if (!turnClient && (this.#providers.startsOwnProcess(agent) || this.#turnWaitsAfterProviderExit(agentId, turnId))) {
      if (this.#turn.isCompleting(turnId) || this.#turn.hasEnded(turnId) || (mayStop && !mayStop())) return false;
      this.#closeCardsOfTurn(agent, turnId, executionThreadId);
      const settled = yield* this.#settleTurnWithoutProvider(agentId, turnId, executionThreadId);
      if (settled)
        logger.warn("Stop found a turn whose provider process is gone. It ended as interrupted.", {
          agentId,
          turnId,
        });
      return settled;
    }
    const client =
      turnClient ??
      (yield* lifecycleStep("find interrupt provider", () => this.#providers.requireReadyClientForAgent(agent)));
    let targetThreadId: string | null | undefined = executionThreadId;
    if (mayStop || !executionThreadId) {
      const owner = this.#conversation.snapshotWithTurn(agentId, turnId);
      if (!owner || (mayStop && !mayStop())) return false;
      targetThreadId ??= owner.threadId;
    }
    const session = this.#runningSession(agent, targetThreadId, turnId);
    if (!session) return false;
    this.#delegatedSubagents.stopTurn(turnId);
    this.#images.interrupt(agentId, session, turnId);
    const stopParams = {
      threadId: session,
      turnId,
      ...(dropsQueued && client.provider === "claude" ? { cancelQueued: true } : {}),
    };
    const response = yield* client.request("turn/interrupt", stopParams, decodeRecordResponse).pipe(
      Effect.catchIf(
        (failure) =>
          !mayStop &&
          ((isCodexTurnNotRunning(failure.cause) && this.#turnRunsOnlyInSnapshot(agentId, turnId)) ||
            this.#startedTurnLostItsThread(client, session, turnId, agentId)),
        () => Effect.succeed({ turnActive: false }),
      ),
      Effect.catch((failure) => {
        const runningTurnId = mayStop ? null : codexRunningTurnId(failure.cause);
        return runningTurnId === null
          ? Effect.fail(failure)
          : this.#stopReplacedTurn(agentId, client, session, turnId, runningTurnId, stopsCommands);
      }),
      toLifecycleFailed("interrupt turn"),
    );
    if (stopsCommands) yield* this.#stopTurnCommands(agentId, { client, externalThreadId: session }, turnId);
    if (!mayStop && response.turnActive === false) {
      const handled = yield* this.#queuedNotificationsHandled(client, session);
      if (this.#turnRunsOnlyInSnapshot(agentId, turnId)) {
        if (!handled) this.#skipStuckNotifications(client, session, agentId, turnId);
        logger.warn("Stop found a chat turn that its provider does not run. It ends as interrupted.", {
          agentId,
          turnId,
        });
        yield* this.#turn.settleOrphanedTurn(agentId, targetThreadId ?? null, turnId, "interrupted");
      } else if (this.#turnOpenOnlyInOpenBot(agentId, turnId)) {
        if (!handled) this.#skipStuckNotifications(client, session, agentId, turnId);
        logger.warn("Stop found a started turn that its provider no longer runs. It ends as interrupted.", {
          agentId,
          turnId,
        });
        yield* this.#turn
          .handleNotification(
            { method: "turn/completed", params: { threadId: session, turn: { id: turnId, status: "interrupted" } } },
            client,
          )
          .pipe(toLifecycleFailed("end stopped turn"));
      }
    }
    return true;
  }, Effect.uninterruptible);

  readonly #stopReplacedTurn = Effect.fn("AgentService.stopReplacedTurn")(function* (
    this: AgentService,
    agentId: string,
    client: AgentClient,
    session: string,
    shownTurnId: string,
    runningTurnId: string,
    stopsCommands: boolean,
  ) {
    yield* this.#queuedNotificationsHandled(client, session);
    if (this.#turn.hasEnded(shownTurnId)) return { turnActive: false };
    if (this.#turn.turnStartedAt(runningTurnId) === null) {
      logger.warn("Stop found a running turn that the chat does not show. It stops that turn too.", {
        agentId,
        turnId: shownTurnId,
        runningTurnId,
      });
      yield* client.request("turn/interrupt", { threadId: session, turnId: runningTurnId }, decodeRecordResponse).pipe(
        Effect.catchIf(
          (failure) => isCodexTurnNotRunning(failure.cause),
          () => Effect.void,
        ),
      );
      if (stopsCommands) yield* this.#stopTurnCommands(agentId, { client, externalThreadId: session }, runningTurnId);
    }
    client.endReplacedTurn?.(session, shownTurnId);
    return { turnActive: false };
  });

  #runsTurnWithoutClient(agentId: string): boolean {
    return [...this.#conversation.activeSnapshots()].some(
      ([id, { activeTurnId }]) => id === agentId && activeTurnId && !this.#turn.turnClient(activeTurnId),
    );
  }

  #runningTurnClient(turnId: string): AgentClient | null {
    const client = this.#turn.turnClient(turnId);
    return client?.running ? client : null;
  }

  #closeCardsOfTurn(agent: AgentSummary, turnId: string, executionThreadId: string | undefined): void {
    const threadId = executionThreadId ?? this.#conversation.snapshotWithTurn(agent.id, turnId)?.threadId;
    const session = this.#turn.turnSession(turnId) ?? this.#runningSession(agent, threadId, turnId);
    if (session) this.#attention.clearForTurn(session, turnId, false);
  }

  #turnWaitsAfterProviderExit(agentId: string, turnId: string): boolean {
    return this.#mailbox
      .findDeliveriesByTurn(agentId, turnId)
      .some(({ delivery }) => this.#boot.waitsAfterProviderExit(delivery.id));
  }

  readonly #settleTurnWithoutProvider = Effect.fn("AgentService.settleTurnWithoutProvider")(function* (
    this: AgentService,
    agentId: string,
    turnId: string,
    executionThreadId: string | undefined,
  ) {
    const owner = this.#conversation.snapshotWithTurn(agentId, turnId);
    const deliveries = yield* lifecycleStep("find interrupted deliveries", () =>
      this.#mailbox.findDeliveriesByTurn(agentId, turnId),
    );
    if (!owner && deliveries.length === 0) return false;
    const firstDelivery = deliveries[0]?.delivery.id;
    const threadId =
      executionThreadId ?? owner?.threadId ?? (firstDelivery ? this.#deliveryThreadId(firstDelivery) : null);
    yield* this.#turn.settleOrphanedTurn(agentId, threadId, turnId, "interrupted");
    return true;
  });

  #nextTurnWaits(client: AgentClient, externalThreadId: string, turnId: string): boolean {
    const waiting = this.#notificationQueues.get(client)?.get(externalThreadId)?.waitingTurnIds;
    if (!waiting || this.#compaction.requested(externalThreadId)) return false;
    return [...waiting].some((waitingTurnId) => waitingTurnId !== turnId);
  }

  #queuedNotificationsHandled(client: AgentClient, threadId: string): Effect.Effect<boolean> {
    const queue = this.#notificationQueues.get(client)?.get(threadId);
    if (!queue) return Effect.succeed(true);
    return awaitNotificationQueueTail(queue).pipe(
      Effect.timeoutOption(STOP_TURN_END_WAIT_MS),
      Effect.map(Option.isSome),
    );
  }

  readonly #drainNotificationQueue = Effect.fn("AgentService.drainNotificationQueue")(function* (
    this: AgentService,
    client: AgentClient,
    perThread: Map<string, NotificationQueue>,
    notificationThreadId: string,
    queue: NotificationQueue,
  ) {
    let activeWaiters: Deferred.Deferred<void>[] | null = null;
    yield* Effect.gen({ self: this }, function* () {
      for (;;) {
        if (queue.head >= queue.items.length) {
          queue.items.length = 0;
          queue.head = 0;
          queue.draining = false;
          queue.waitingTurnIds.clear();
          if (perThread.get(notificationThreadId) === queue) perThread.delete(notificationThreadId);
          return;
        }
        const item = queue.items[queue.head];
        queue.items[queue.head] = undefined;
        queue.head += 1;
        if (queue.head >= 64 && queue.head * 2 >= queue.items.length) {
          queue.items.splice(0, queue.head);
          queue.head = 0;
        }
        if (!item) continue;
        activeWaiters = item.waiters;
        item.waiters = null;
        if (item.startedTurnId) queue.waitingTurnIds.delete(item.startedTurnId);
        if (!queue.abandoned) {
          const work = item.streamingDelta
            ? Effect.sync(() => this.#turn.handleStreamingDelta(item.notification))
            : this.#turn.handleNotification(item.notification, client);
          const exit = yield* Effect.exit(work);
          if (Exit.isFailure(exit)) {
            if (Cause.hasInterruptsOnly(exit.cause)) {
              if (this.#scope.state._tag === "Closed" || this.#stopping) {
                return yield* Effect.failCause(exit.cause);
              }
            } else {
              yield* reportOriginalFailure(exit.cause, (failure) =>
                this.#reportNotificationFailure(item.notification, failure),
              );
            }
          }
        }
        resolveNotificationWaiters(activeWaiters);
        activeWaiters = null;
        const currentWaiters = queue.currentWaiters;
        queue.currentWaiters = null;
        resolveNotificationWaiters(currentWaiters);
      }
    }).pipe(
      Effect.onExit((exit) =>
        Effect.sync(() => {
          resolveNotificationWaiters(activeWaiters);
          activeWaiters = null;
          const currentWaiters = queue.currentWaiters;
          queue.currentWaiters = null;
          resolveNotificationWaiters(currentWaiters);
          if (Exit.isSuccess(exit) && !queue.draining) return;
          const shuttingDown =
            this.#scope.state._tag === "Closed" ||
            this.#stopping ||
            (Exit.isFailure(exit) && Cause.hasInterruptsOnly(exit.cause));
          if (!shuttingDown && !queue.abandoned && queue.head < queue.items.length) {
            queue.draining = true;
            Effect.runFork(
              this.#drainNotificationQueue(client, perThread, notificationThreadId, queue).pipe(
                Effect.forkIn(this.#scope, { startImmediately: true }),
              ),
            );
            return;
          }
          for (let index = queue.head; index < queue.items.length; index += 1) {
            const remaining = queue.items[index];
            if (remaining) {
              resolveNotificationWaiters(remaining.waiters);
              remaining.waiters = null;
            }
          }
          queue.items.length = 0;
          queue.head = 0;
          queue.draining = false;
          queue.waitingTurnIds.clear();
          if (perThread.get(notificationThreadId) === queue) perThread.delete(notificationThreadId);
        }),
      ),
    );
  });

  #skipStuckNotifications(client: AgentClient, threadId: string, agentId: string, turnId: string): void {
    const perThread = this.#notificationQueues.get(client);
    const queue = perThread?.get(threadId);
    if (!queue) return;
    logger.warn("Stop skips the provider events of a turn that did not finish. New events of the chat do not wait.", {
      provider: client.provider,
      agentId,
      turnId,
    });
    queue.abandoned = true;
    perThread?.delete(threadId);
  }

  #turnOpenOnlyInOpenBot(agentId: string, turnId: string): boolean {
    return (
      !this.#turn.isCompleting(turnId) &&
      !this.#turn.hasEnded(turnId) &&
      this.#conversation.snapshotWithTurn(agentId, turnId) !== undefined
    );
  }

  #startedTurnLostItsThread(client: AgentClient, threadId: string, turnId: string, agentId: string): boolean {
    return (
      client.threadOpen?.(threadId) === false &&
      this.#turn.turnStartedAt(turnId) !== null &&
      this.#turnOpenOnlyInOpenBot(agentId, turnId)
    );
  }

  #turnRunsOnlyInSnapshot(agentId: string, turnId: string): boolean {
    return this.#turn.turnStartedAt(turnId) === null && this.#turnOpenOnlyInOpenBot(agentId, turnId);
  }

  readonly #endDroppedTurns = Effect.fn("AgentService.endDroppedTurns")(function* (
    this: AgentService,
    provider: AgentProvider,
  ) {
    const dropped = [...this.#conversation.activeSnapshots()].flatMap(([agentId, snapshot]) => {
      const turnId = snapshot.activeTurnId;
      const savedAgent = this.#store.get(agentId);
      const agent = savedAgent && this.#threadAgent(savedAgent, snapshot.threadId);
      if (!turnId || !agent || agent.provider !== provider) return [];
      if (!this.#turnRunsOnlyInSnapshot(agentId, turnId)) return [];
      const client = this.#providers.clientForAgent(agent);
      const session = this.#runningSession(agent, snapshot.threadId, turnId);
      if (!client?.runsTurn || !session || client.runsTurn(session, turnId)) return [];
      return [{ agentId, threadId: snapshot.threadId, turnId }];
    });
    for (const { agentId, threadId, turnId } of dropped) {
      logger.warn("A provider restart found a turn that its provider does not run. It ends as interrupted.", {
        agentId,
        turnId,
      });
      yield* this.#turn.settleOrphanedTurn(agentId, threadId, turnId, "interrupted");
    }
  });

  #routineRunsTurn(agent: AgentSummary, threadId: string | null, turnId: string): boolean {
    const publicThreadId = threadId ?? agent.threadId;
    if (this.#routines.turnAnswersWorkflowStep(agent.id, turnId)) return true;
    if (publicThreadId && this.#tasks.isRoutineThreadId(publicThreadId))
      return this.#mailbox
        .findDeliveriesByTurn(agent.id, turnId)
        .some(({ delivery }) => delivery.sender.kind === "routine");
    if (publicThreadId === null || this.#conversation.routineSession(agent.id, publicThreadId) === undefined)
      return false;
    const turnSession = this.#turn.turnSession(turnId);
    return turnSession === undefined || this.#conversation.isRoutineSession(turnSession);
  }

  #runningSession(agent: AgentSummary, threadId: string | null | undefined, turnId: string): string | undefined {
    const publicThreadId = threadId ?? agent.threadId;
    if (!publicThreadId) return undefined;
    const turnSession = this.#turn.turnSession(turnId);
    const ownTurn = turnSession !== undefined && !this.#conversation.isRoutineSession(turnSession);
    return (
      (ownTurn ? undefined : this.#conversation.routineSession(agent.id, publicThreadId)) ??
      this.#store.database.activeProviderSession(publicThreadId, this.#threadAgent(agent, publicThreadId).provider)
        ?.externalSessionId
    );
  }

  readonly interruptAll = Effect.fn("AgentService.interruptAll")(function* (this: AgentService) {
    if (!this.#providers.isReady()) return;
    const requests: Effect.Effect<unknown>[] = [];
    for (const [agentId, snapshot] of this.#conversation.activeSnapshots()) {
      const turnId = snapshot.activeTurnId;
      if (!snapshot.threadId || !turnId) continue;
      const savedAgent = this.#store.get(agentId);
      const agent = savedAgent && this.#threadAgent(savedAgent, snapshot.threadId);
      const client = this.#runningTurnClient(turnId) ?? (agent ? this.#providers.clientForAgent(agent) : null);
      const session = agent ? this.#runningSession(agent, snapshot.threadId, turnId) : undefined;
      if (!client || !session) continue;
      this.#delegatedSubagents.stopTurn(turnId);
      this.#images.interrupt(agentId, session, turnId);
      requests.push(
        client
          .request(
            "turn/interrupt",
            {
              threadId: session,
              turnId,
            },
            decodeRecordResponse,
          )
          .pipe(
            Effect.tap(() => this.#stopTurnCommands(agentId, { client, externalThreadId: session }, turnId)),
            Effect.catch((failure) => Effect.sync(() => this.#emitError("interrupt_failed", failure.cause, agentId))),
          ),
      );
    }
    yield* Effect.all(requests, { concurrency: "unbounded", discard: true });
  }, Effect.uninterruptible).bind(this);

  readonly #reportAnswer =
    (requestId: string | number) =>
    <A, E, R>(answer: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
      answer.pipe(
        Effect.tap(() =>
          Effect.sync(() => {
            if (!this.requestWaits(requestId)) this.emit("requestAnswered", requestId);
          }),
        ),
      );

  requestWaits(requestId: string | number): boolean {
    return this.#attention.requestWaits(requestId);
  }

  respondToPrompt(input: RespondToPromptInput, responder?: PromptResponder): Effect.Effect<void, AgentLifecycleFailed> {
    return this.#attention
      .respondToPrompt(input, responder)
      .pipe(this.#reportAnswer(input.requestId), toLifecycleFailed("respondToPrompt"));
  }

  respondToApproval(
    input: RespondToApprovalInput,
    responder?: ApprovalResponder,
  ): Effect.Effect<void, AgentLifecycleFailed> {
    return this.#attention
      .respondToApproval(input, responder)
      .pipe(this.#reportAnswer(input.requestId), toLifecycleFailed("respondToApproval"));
  }

  respondToMediaApproval(
    input: RespondToMediaApprovalInput,
    responder?: ApprovalResponder,
  ): Effect.Effect<void, AgentLifecycleFailed> {
    return this.#attention
      .respondToMediaApproval(input, responder)
      .pipe(this.#reportAnswer(input.requestId), toLifecycleFailed("respondToMediaApproval"));
  }

  respondToCreditsHold(
    input: RespondToCreditsHoldInput,
    responder?: ApprovalResponder,
  ): Effect.Effect<CreditsHold | null, AgentLifecycleFailed> {
    return this.#attention
      .respondToCreditsHold(input, responder)
      .pipe(this.#reportAnswer(input.requestId), toLifecycleFailed("respondToCreditsHold"));
  }

  respondToBrowserSecret(input: LocalBrowserSecretResponse): Effect.Effect<void, AgentLifecycleFailed> {
    return this.#attention
      .respondToBrowserSecret(input)
      .pipe(this.#reportAnswer(input.requestId), toLifecycleFailed("respondToBrowserSecret"));
  }

  respondToBrowserTakeover(
    input: RespondToBrowserTakeoverInput,
    fromMember = false,
  ): Effect.Effect<void, AgentLifecycleFailed> {
    return this.#attention
      .respondToBrowserTakeover(input, fromMember)
      .pipe(this.#reportAnswer(input.requestId), toLifecycleFailed("respondToBrowserTakeover"));
  }

  taskReportShownInMainChat(taskId: string, turnId: string): boolean {
    return this.#tasks.reportShownInMainChat(taskId, turnId);
  }

  startedByTeammate(taskId: string): boolean {
    return this.#tasks.startedByTeammate(taskId);
  }

  #reportShown(report: ShownTaskReport): Effect.Effect<void> {
    const { agentId, messageId, text } = report;
    this.#liveVoice.sayReport(agentId, messageId, text);
    this.emit("taskReportShown", report);
    return this.#updateMessagePreview(agentId, text, "report");
  }

  #routineAnswered(agentId: string, deliveryId: string, answer: ConversationMessage, worker: ConversationSnapshot) {
    const agent = this.#store.get(agentId);
    const run = this.#routines.runForDelivery(deliveryId);
    if (!agent || !run || run.status === "cancelled") return Effect.succeed(null);
    const thread = this.#tasks.threadOfRoutine(agentId, run.routineId);
    const routineThread = thread && thread.taskId === this.#mailbox.taskIdForDelivery(deliveryId) ? thread : null;
    const route = this.#routines.cards.route(run);
    const reportsRun = route !== null && routineThread?.taskId === route.taskId;
    const due = { agentId, deliveryId, turnId: answer.turnId ?? "" };
    const report = reportsRun
      ? this.#postRoutineReport(run, answer, worker).pipe(
          Effect.tap(() => Effect.sync(() => this.#routineReports.settled(due))),
          Effect.catchCause((cause) =>
            Effect.sync(() => {
              this.#routineReports.failed(due, cause);
              return null;
            }),
          ),
        )
      : Effect.succeed(null);
    const destination = reportsRun
      ? Effect.sync(() => this.#routines.cards.openRoute(run)).pipe(Effect.catchCause(() => Effect.succeed(route)))
      : Effect.succeed(route);
    return destination.pipe(
      Effect.flatMap((shown) =>
        this.#threads.addRoutineDigest(agent, run, answer.text, shown?.sideThreadId ?? undefined),
      ),
      Effect.catch((failure) => Effect.sync(() => this.#emitError("routine_digest_failed", failure.cause, agentId))),
      Effect.andThen(report),
    );
  }

  #postRoutineReport(
    run: RoutineRun,
    answer: ConversationMessage,
    worker: ConversationSnapshot,
  ): Effect.Effect<string | null> {
    return Effect.suspend(() => {
      const { cards } = this.#routines;
      const route = cards.openRoute(run);
      if (!route?.returnAnswer) {
        if (route) cards.restoreCard(run, route);
        return Effect.succeed(null);
      }
      return cards.report(run, route, answer, worker).pipe(
        Effect.tap((threadId) =>
          threadId && !route.sideThreadId && answer.text.trim()
            ? this.#updateMessagePreview(run.agentId, answer.text, "report")
            : Effect.void,
        ),
        Effect.flatMap((threadId) =>
          threadId === null && cards.route(run)?.sideThreadId !== route.sideThreadId
            ? this.#postRoutineReport(run, answer, worker)
            : Effect.succeed(threadId),
        ),
      );
    });
  }

  #expectRoutineReport(report: RoutineReport): void {
    const run = this.#routines.runForDelivery(report.deliveryId);
    const route = run && this.#routines.cards.route(run);
    if (!run || !route || run.status === "cancelled") return;
    const { cards } = this.#routines;
    if (route.returnAnswer || !cards.hasSource(run.agentId, route) || cards.lacksCard(run, route))
      this.#routineReports.expect(report);
  }

  readonly #deliverLateRoutineReport = Effect.fn("AgentService.deliverLateRoutineReport")(function* (
    this: AgentService,
    report: RoutineReport,
  ) {
    const status = this.#mailbox.getDelivery(report.deliveryId)?.delivery.status;
    if (status === "queued" || status === "starting" || status === "running") return "turn-open" as const;
    yield* this.#recoverRoutineReport(report.deliveryId, report);
    return "settled" as const;
  }).bind(this);

  readonly #recoverRoutineReport = Effect.fn("AgentService.recoverRoutineReport")(function* (
    this: AgentService,
    deliveryId: string,
    late?: RoutineReport,
  ) {
    const run = this.#routines.runForDelivery(deliveryId);
    if (!run || run.status === "cancelled") return;
    const route = this.#routines.cards.route(run);
    const context = this.#mailbox.getDelivery(deliveryId);
    if (!route || (!route.returnAnswer && !late) || !context) return;
    if (!late && context.delivery.status !== "completed" && earlierRunTurnIds(context).length === 0) return;
    const turnIds = late ? [late.turnId] : answerTurnIds(context);
    if (turnIds.length === 0) return;
    const thread = this.#tasks.threadOfRoutine(run.agentId, run.routineId);
    if (thread?.taskId !== route.taskId || thread.taskId !== this.#mailbox.taskIdForDelivery(deliveryId)) return;
    this.#conversation.registerTaskThread(run.agentId, thread.threadId);
    if (!late) this.#boot.refreshBackfilledConversation(run.agentId, thread.threadId);
    let worker = this.#conversation.ensureSnapshot(run.agentId, thread.threadId);
    const inWindow = worker.messages.some(
      (message) => message.turnId === late?.turnId && message.author === "assistant",
    );
    const olderTurn = late !== undefined && !inWindow;
    if (olderTurn)
      worker = { ...worker, messages: this.#store.database.readTurnAssistantMessages(run.agentId, late.turnId) };
    const isEmpty = turnIds.length > 1 ? isEmptyRunAnswer : isNoUpdateAnswer;
    let answer: ConversationMessage | undefined;
    for (const turnId of turnIds) {
      const answers = worker.messages.filter(
        (message) => message.turnId === turnId && message.author === "assistant" && message.status === "completed",
      );
      if (answers.some((message) => message.itemType === ROUTINE_REPORTED_ANSWER_ITEM_TYPE)) return;
      answer = answers.findLast(isAgentAnswer) ?? answers.findLast((message) => message.attachments?.length);
      if (answer && !isEmpty(answer.text)) break;
      answer = undefined;
    }
    if (!answer) return;
    const posted = late
      ? yield* this.#postRoutineReport(run, answer, worker)
      : yield* this.#routineAnswered(run.agentId, deliveryId, answer, worker);
    if (!posted) return;
    const eventType = "routine.report-recovered";
    const detail = { runId: run.id, turnId: answer.turnId };
    if (olderTurn)
      this.#store.database.persistConversationChanges({
        agentId: run.agentId,
        threadId: thread.threadId,
        activeTurnId: worker.activeTurnId,
        changedMessages: worker.messages,
        eventType,
        detail,
      });
    else this.#conversation.emitConversation(worker, eventType, detail);
  }).bind(this);

  #announceProfile(agent: AgentSummary, previous: AgentSummary | null | undefined): void {
    const renamed = previous && previous.name !== agent.name;
    if (renamed) {
      try {
        refreshRenamedAgentPreviews(this.#store, this.#conversation, previous);
      } catch (error) {
        this.#emitError("message_preview_failed", error, agent.id);
      }
    }
    this.#emit({ type: "agents-changed", agents: this.listAgents() });
    if (renamed) this.channels.agentRenamed(agent.id);
  }

  #updateMessagePreview(agentId: string, text: string, source: "request" | "report"): Effect.Effect<void> {
    const report = source === "report";
    const save = this.#store.updatePreview(agentId, report ? withDashboardPageLinkTitles(text) : text);
    const announce = () => Effect.sync(() => this.#emit({ type: "agents-changed", agents: this.listAgents() }));
    const update = report ? save.pipe(Effect.tap(announce)) : save;
    return update.pipe(
      Effect.catch(({ cause }) => Effect.sync(() => this.#emitError("message_preview_failed", cause, agentId))),
    );
  }

  #sharedComputers(memberId: string | undefined): readonly ClientComputerInfo[] {
    return memberId === undefined ? [] : (this.#clientComputer?.computers(memberId) ?? []);
  }

  #senderRole(memberId: string | undefined): TeamRole | null {
    return memberId === undefined ? null : (this.#personRole?.(memberId) ?? null);
  }

  #isTrustedOwner(memberId: string | undefined): boolean {
    if (this.#isTrustedOwnerPerson) return this.#isTrustedOwnerPerson(memberId);
    return memberId !== undefined && this.#senderRole(memberId) === "owner";
  }

  #emitError(
    code: string,
    error: unknown,
    agentId?: string,
    context?: FailureContext,
    link?: string,
    retry?: TurnRetryOffer,
  ): void {
    const message = this.#reportFailure(code, error, agentId, context);
    this.#emit({
      type: "error",
      ...(agentId !== undefined ? { agentId } : {}),
      code,
      message,
      ...(context?.provider ? { provider: context.provider } : {}),
      ...(context?.model ? { model: context.model } : {}),
      ...(link ? { link } : {}),
      ...(retry ? { retry } : {}),
    });
  }

  #retryOffer(agentId: string | undefined, turnId: string | null | undefined): TurnRetryOffer | undefined {
    if (agentId === undefined || !turnId) return undefined;
    const agent = this.#store.get(agentId);
    if (!agent) return undefined;
    if (this.#turn.offersSignInRetry(turnId))
      return { turnId, attempts: 1, models: this.#otherSignInModels(agent), cause: "sign-in" };
    const attempts = this.#turn.gaveUpRetries(turnId);
    return attempts === undefined ? undefined : { turnId, attempts, models: this.#retryModels(agent) };
  }

  #otherSignInModels(agent: AgentSummary): AgentModelChoice[] {
    const current = agentModelChoice(agent);
    const saved = (agent.backupModels?.order ?? []).map((choice) => agentModelChoice(choice));
    const available = this.#endpoints.available();
    const others = [...new Set(available.map((option) => option.provider))].flatMap((provider): AgentModelChoice[] => {
      const option = startingModel(provider, available, { provider, model: null });
      return option ? [{ provider, model: option.id }] : [];
    });
    const models: AgentModelChoice[] = [];
    for (const choice of [...saved, ...others]) {
      const sameSignIn = choice.provider === current.provider && choice.providerAccountId === current.providerAccountId;
      if (models.length >= TURN_RETRY_MODEL_LIMIT) break;
      if (!sameSignIn && !models.some((kept) => sameAgentModelChoice(kept, choice)) && this.#mayRetryOn(agent, choice))
        models.push(choice);
    }
    return models;
  }

  #mayRetryOn(agent: AgentSummary, choice: AgentModelChoice): boolean {
    return (
      this.#usageLimitReady(choice, agent.id) &&
      !(workspaceAccessEnforced(agent) && workspaceOnlyUnavailable(choice.provider))
    );
  }

  #retryModels(agent: AgentSummary): AgentModelChoice[] {
    const current = agentModelChoice(agent);
    const accountId = current.providerAccountId;
    const backups = (agent.backupModels?.order ?? []).map((choice) => agentModelChoice(choice));
    const sameProvider = this.agentModels(agent)
      .filter((option) => option.provider === current.provider && option.listing !== "older")
      .map(
        (option): AgentModelChoice => ({
          provider: option.provider,
          model: option.id,
          ...(accountId ? { providerAccountId: accountId } : {}),
        }),
      );
    const models: AgentModelChoice[] = [];
    for (const choice of [...backups, ...sameProvider]) {
      if (models.length >= TURN_RETRY_MODEL_LIMIT) break;
      if (
        !sameAgentModelChoice(choice, current) &&
        !models.some((kept) => sameAgentModelChoice(kept, choice)) &&
        this.#mayRetryOn(agent, choice)
      )
        models.push(choice);
    }
    return models;
  }

  retryTurn(input: RetryTurnInput): Effect.Effect<void, AgentLifecycleFailed> {
    return this.#retryTurn(input);
  }

  stopBackgroundWork(agentId: string): Effect.Effect<void, AgentLifecycleFailed> {
    return this.#turn
      .stopBackgroundWork(agentId)
      .pipe(
        Effect.mapError((failure) => new AgentLifecycleFailed({ operation: "stop background work", cause: failure })),
      );
  }

  readonly #retrySilentTurn = Effect.fn("AgentService.retrySilentTurn")(function* (
    this: AgentService,
    agentId: string,
    turnId: string,
  ) {
    const silent = this.#silentTurns.current().find((turn) => turn.agentId === agentId && turn.turnId === turnId);
    if (!silent?.retry)
      return yield* new AgentLifecycleFailed({
        operation: "retryTurn",
        cause: new Error(sourceText(silent ? "error.agent.retryAfterWork" : "error.agent.retryWorksAgain")),
      });
    this.#turn.markSilentRetry(turnId);
    const stopped = yield* this.#interruptTurn(agentId, turnId, undefined, undefined, true, true).pipe(
      Effect.tapError(() => Effect.sync(() => this.#turn.forgetSilentRetry(turnId))),
    );
    if (!stopped) {
      this.#turn.forgetSilentRetry(turnId);
      return yield* new AgentLifecycleFailed({
        operation: "retryTurn",
        cause: new Error(sourceText("error.agent.retryUnavailable")),
      });
    }
  });

  readonly #retryTurn = Effect.fn("AgentService.retryTurn")(function* (this: AgentService, input: RetryTurnInput) {
    const agent = yield* this.#store.existing(input.agentId).pipe(toLifecycleFailed("retryTurn"));
    if (this.#turn.silentRetryAsked(input.turnId)) return;
    if (this.#turn.turnStartedAt(input.turnId) !== null) return yield* this.#retrySilentTurn(agent.id, input.turnId);
    if (this.#mailbox.failedDeliveriesOfTurn(agent.id, input.turnId).length === 0)
      return yield* new AgentLifecycleFailed({
        operation: "retryTurn",
        cause: new Error(sourceText("error.agent.retryUnavailable")),
      });
    const model = input.model;
    if (model) {
      const option = this.agentModels(model).find(
        (candidate) => candidate.provider === model.provider && candidate.id === model.model,
      );
      const offered = this.#turn.offersSignInRetry(input.turnId)
        ? this.#otherSignInModels(agent)
        : this.#retryModels(agent);
      if (!option || !offered.some((choice) => sameAgentModelChoice(choice, model)))
        return yield* new AgentLifecycleFailed({
          operation: "retryTurn",
          cause: new Error(sourceText("error.agent.retryModelUnavailable")),
        });
      yield* this.updateAgent({
        agentId: agent.id,
        provider: model.provider,
        model: model.model,
        reasoningEffort: option.supportedReasoningEfforts.includes(agent.reasoningEffort)
          ? agent.reasoningEffort
          : option.defaultReasoningEffort,
        providerAccountId: model.providerAccountId ?? null,
      });
    }
    const requeued = yield* this.#turn
      .requeueFailedTurn(agent.id, agent.threadId, input.turnId)
      .pipe(Effect.mapError((failure) => new AgentLifecycleFailed({ operation: "retryTurn", cause: failure })));
    if (!requeued)
      return yield* new AgentLifecycleFailed({
        operation: "retryTurn",
        cause: new Error(sourceText("error.agent.retryUnavailable")),
      });
  });

  #reportFailure(code: string, error: unknown, agentId?: string, context?: FailureContext): string {
    const causeCode = context?.causeCode ?? classifyFailure(error);
    this.emit("failure", {
      ...context,
      code,
      ...(agentId !== undefined ? { agentId } : {}),
      causeCode,
    });
    const message = this.#mcp.redact(error instanceof Error ? error.message : String(error));
    errorLogger.warn("An agent error was reported.", {
      code,
      agentId: agentId ?? null,
      provider: context?.provider ?? null,
      model: context?.model ?? null,
      turnId: context?.turnId ?? null,
      causeCode,
      message: shortenDiagnostic(message),
    });
    return message;
  }

  #reportNotificationFailure(notification: AppServerNotification, failure: unknown): void {
    const threadId = getString(notification.params, "threadId");
    const agentId = threadId ? this.#conversation.agentForThread(threadId) : undefined;
    const turnId = getString(notification.params, "turnId");
    if (isStreamingDelta(notification.method)) {
      const thread = threadId ?? "__global__";
      const turn = turnId ?? "";
      if (this.#failedDeltaTurns.get(thread) === turn) return;
      rememberBoundedMapEntry(this.#failedDeltaTurns, thread, turn, BOUNDED_TURN_TRACKING_LIMIT);
    }
    logger.warn("A provider notification was not handled.", { agentId: agentId ?? null, method: notification.method });
    try {
      this.#reportFailure("agent_notification_failed", failure, agentId, { severity: "warning", turnId });
    } catch {
      logger.warn("The failure of a provider notification was not reported.", { method: notification.method });
    }
  }

  #emitRuntimeSnapshot(): void {
    const snapshot = this.getRuntimeSnapshot();
    this.#announcedPoolRoom = (snapshot.agentsWithPoolRoom ?? []).join();
    this.#announcedWorkingAgentIds = new Set((snapshot.workingAgents ?? []).map(({ agentId }) => agentId));
    this.#readWorkingAgentIds.clear();
    this.#silentTurns.announced(snapshot.silentTurns ?? []);
    this.#emit({ type: "runtime-snapshot", snapshot });
  }

  readTransferHistory(agentId: string): HistoryThread[] {
    const agent = this.#store.get(agentId);
    if (!agent) return [];
    return this.#history
      .readThreads(agentId, agent.threadId)
      .map((thread) => (thread.main && agent.preview ? { ...thread, preview: agent.preview } : thread));
  }

  resolveTransferFile(attachmentId: string) {
    return this.#history.resolveFile(attachmentId);
  }

  readonly importTransferHistory = Effect.fn("AgentService.importTransferHistory")(function* (
    this: AgentService,
    input: ImportHistoryThreadInput,
    readerId: string,
  ): Effect.fn.Return<{ modelKept: boolean }, AgentHistoryTransferFailed> {
    const { threadId, lastMessageId } = yield* this.#history.importThread(input);
    const modelKept = this.#keepImportedModel(input, threadId);
    if (lastMessageId) this.#reader.markThreadRead(readerId, threadId, lastMessageId);
    if (!input.thread.main) this.#tasks.changed(input.agentId);
    else if (input.thread.preview) {
      yield* this.#store
        .updatePreview(input.agentId, input.thread.preview)
        .pipe(Effect.mapError((failure) => new AgentHistoryTransferFailed({ cause: failure.cause })));
      this.#emit({ type: "agents-changed", agents: this.listAgents() });
    }
    this.#emit({
      type: "conversation-invalidated",
      agentId: input.agentId,
      revision: this.#store.database.readConversationRevision(input.agentId, threadId),
    });
    return { modelKept };
  });

  #keepImportedModel({ agentId, thread }: ImportHistoryThreadInput, threadId: string): boolean {
    if (!thread.model || thread.main || thread.routineId) return true;
    try {
      this.#threadModels.choose(agentId, threadId, thread.model);
      return true;
    } catch (cause) {
      if (cause instanceof AgentSettingsRefused) return false;
      throw cause;
    }
  }

  #emit(event: AgentEvent, memberId?: string): void {
    if (event.type === "agents-changed") event = { ...event, agents: withoutWorkflowBuilder(event.agents) };
    recordAgentRestartActivity(event);
    if (event.type === "agents-changed" || event.type === "queue-changed") this.signInWaits.workChanged();
    if (event.type === "usage-changed") {
      for (const provider of AGENT_PROVIDERS) this.#refreshPoolInUse(provider);
      this.#announcePoolRoom();
    }
    this.#liveVoice?.observe(event);
    this.#geminiLive?.observe(event);
    if (event.type === "turn-started") {
      this.#memoryHold.turnStarted(event.agentId);
      this.#silentTurns.watch();
      this.#skipStartedWelcome(event.agentId, event.threadId, event.turnId);
      this.#steerAfterTurnStart(event.agentId, event.threadId);
    }
    if (event.type === "turn-completed") this.#sessionSettings?.turnCompleted(event.agentId);
    const channelTurnChanged =
      (event.type === "turn-started" || event.type === "turn-completed") &&
      this.#conversation.channelForThread(event.threadId) !== null;
    const keptFromAgentChat = this.channels?.event(event) || this.messaging?.event(event, this.#scope);
    const keptByThread = !keptFromAgentChat && this.#tasks?.event(event);
    const keptFromClients = keptFromAgentChat || keptByThread;
    if (keptByThread && (event.type === "turn-started" || event.type === "turn-completed"))
      this.emit("threadTurn", event);
    if (!keptFromClients) this.emit("event", event, memberId);
    if (
      (event.type === "turn-started" || event.type === "turn-completed") &&
      event.threadId !== null &&
      this.#tasks?.threadClosedWithWork(event.threadId) &&
      this.#scope.state._tag !== "Closed"
    )
      Effect.runFork(
        this.#endClosedThreadWork(event.agentId, event.threadId).pipe(
          Effect.forkIn(this.#scope, { startImmediately: true }),
        ),
      );
    if (event.type === "turn-started" || event.type === "turn-completed" || event.type === "queue-changed")
      this.#announceWorkingAgents(keptFromClients === true && event.type === "turn-started", channelTurnChanged);
    if (keptFromClients) return;
    if (event.type === "status") this.#providerStatusChanged(event.status);
    if (event.type === "status" || event.type === "agents-changed") this.#announcePoolRoom();
  }

  readonly #forgetExecutionThread = Effect.fn("AgentService.forgetExecutionThread")(function* (
    this: AgentService,
    threadId: string,
  ) {
    this.#boot.forgetThread(threadId);
    const sessions = yield* lifecycleStep("list execution sessions", () =>
      this.#store.database.listProviderSessions(threadId),
    );
    for (const session of sessions) yield* this.#threads.releaseDeletedSession(session.externalSessionId);
    for (const session of sessions)
      yield* this.#threads
        .deleteProviderSessionFiles(session.externalSessionId, session.id)
        .pipe(toLifecycleFailed("delete execution session files"));
    for (const session of sessions) {
      this.#delegatedSubagents.stopThread(session.externalSessionId);
      this.#turn.forgetDeletedThreadWork(session.externalSessionId);
      this.#failedDeltaTurns.delete(session.externalSessionId);
      this.#conversation.unbindThread(session.externalSessionId);
      this.#conversation.unloadThread(session.externalSessionId);
      this.#compaction.endThread(session.externalSessionId);
    }
    this.#conversation.forgetExecutionThread(threadId);
    this.#turn.fileHistory.forgetThread(threadId);
    this.#announceWorkingAgents(false);
  }, Effect.uninterruptible);
}

export class AgentLifecycleFailed extends Schema.TaggedError<AgentLifecycleFailed>()("AgentLifecycleFailed", {
  operation: Schema.String,
  cause: Schema.Defect(),
}) {}

const ENSURE_MESSAGE_PROVIDER = "ensure message provider";
const POOL_READ_INTERVAL_MS = 4 * 60_000;
const PROVIDER_ACCOUNT_REMOVAL_POLL_MS = 1_000;
const ANSWERS_WAIT_MS = 8_000;
const BOUNDED_TURN_TRACKING_LIMIT = 4_096;

interface QueuedNotification {
  readonly notification: AppServerNotification;
  readonly streamingDelta: boolean;
  readonly startedTurnId: string | undefined;
  waiters: Deferred.Deferred<void>[] | null;
}

interface NotificationQueue {
  readonly items: (QueuedNotification | undefined)[];
  head: number;
  draining: boolean;
  abandoned: boolean;
  readonly waitingTurnIds: Set<string>;
  currentWaiters: Deferred.Deferred<void>[] | null;
}

function awaitNotificationQueueTail(queue: NotificationQueue): Effect.Effect<void> {
  if (!queue.draining && queue.head >= queue.items.length) return Effect.void;
  const waiter = Deferred.makeUnsafe<void>();
  if (queue.head < queue.items.length) {
    const tail = queue.items[queue.items.length - 1];
    if (tail) {
      tail.waiters ??= [];
      tail.waiters.push(waiter);
      return Deferred.await(waiter);
    }
  }
  queue.currentWaiters ??= [];
  queue.currentWaiters.push(waiter);
  return Deferred.await(waiter);
}

function resolveNotificationWaiters(waiters: Deferred.Deferred<void>[] | null): void {
  if (!waiters) return;
  for (const waiter of waiters) Deferred.doneUnsafe(waiter, Effect.void);
}

function rememberBoundedMapEntry<K, V>(map: Map<K, V>, key: K, value: V, limit: number): void {
  map.delete(key);
  map.set(key, value);
  if (map.size > limit) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

type ModelMove =
  | "return"
  | "trial-return"
  | "reserve-return"
  | "provider-error"
  | "low-usage"
  | "next-turn"
  | "pool"
  | HigherBackupMove;

type HigherBackupMove = "higher-backup" | "unproven-higher-backup" | "trial-higher-backup";

type ModelSwitchHold = "spent" | "account-disabled" | "unlicensed" | "no-answer";

type ModelSwitchNote =
  | ModelSwitchReason
  | "model-listed-again"
  | "usage-limit-trial"
  | "higher-backup"
  | "low-usage"
  | "low-usage-ended"
  | "no-backup-ready";

const HIGHER_BACKUP_MOVES = {
  confirmed: "higher-backup",
  unproven: "unproven-higher-backup",
  trial: "trial-higher-backup",
} as const satisfies Record<Exclude<HigherBackupCheck, "wait">, HigherBackupMove>;

const HIGHER_BACKUP_NOTES = {
  "higher-backup": "higher-backup",
  "unproven-higher-backup": "provider-error-ended",
  "trial-higher-backup": "usage-limit-trial",
} as const satisfies Record<HigherBackupMove, ModelSwitchNote>;

function isHigherBackupMove(move: ModelMove | null): move is HigherBackupMove {
  return move !== null && move in HIGHER_BACKUP_NOTES;
}

function requiresHandover(previous: AgentSummary, target: AgentModelChoice, accountChanged: boolean): boolean {
  if (accountChanged || previous.provider !== target.provider) return true;
  if (target.provider !== "acp") return false;
  return customAgentIdOfModel(previous.model) !== customAgentIdOfModel(target.model);
}

const RUNTIME_UPDATE_KEYS: ReadonlySet<string> = new Set([
  "agentId",
  "provider",
  "model",
  "reasoningEffort",
  "providerAccountId",
  "leaveUsageLimit",
]);

const PROVIDER_BOUND_UPDATE_KEYS: ReadonlySet<string> = new Set(["access", "fastMode", "ultrafast"]);

interface RoutingFailure {
  causeCode: CauseCode;
  message: string;
  failsOver: boolean;
  refusedRequest?: boolean;
  retryAfterMs?: number;
}

const ROUTING_START_METHODS = ["initialize", "config/read", "thread/start"] as const;

function routingStartTimeout(error: unknown): RoutingFailure | null {
  for (const method of ROUTING_START_METHODS)
    if (isRequestTimeout(error, method)) return { causeCode: "timeout", message: error.message, failsOver: true };
  return null;
}

function leadTakesRequestAfter(cause: unknown): boolean {
  return (
    cause instanceof Error &&
    [sourceText("error.agent.profileTimedOut"), sourceText("error.agent.profileToolUse")].includes(cause.message)
  );
}

function routingSignInRefusal(error: unknown): string | null {
  return error instanceof Error && matchingSourceKeys(error.message).includes("error.provider.customAgentSignIn")
    ? error.message
    : null;
}

function routingCertificateFailure(error: DynamicRecord | null, message?: string): boolean {
  return [message, getString(error, "message"), getString(error, "additionalDetails")].some(
    (text) => text && /\b(?:tls|ssl|certificate)[ _]verif(?:y|ication)[ _]failed\b/iu.test(text),
  );
}

function withoutRuntimeFields(update: AgentUpdate): AgentUpdate {
  const fields: AgentUpdate = { ...update };
  for (const key of RUNTIME_UPDATE_KEYS) if (key !== "agentId") Reflect.deleteProperty(fields, key);
  return fields;
}

const MODEL_SWITCH_TEXT = {
  "usage-limit": "status.agent.modelSwitchedForLimit",
  "usage-limit-ended": "status.agent.modelReturnedAfterLimit",
  "provider-error": "status.agent.modelSwitchedForError",
  "provider-error-ended": "status.agent.modelReturnedAfterError",
  "model-listed-again": "status.agent.modelReturnedWhenListed",
  "usage-limit-trial": "status.agent.modelTriedAfterLimit",
  "higher-backup": "status.agent.modelReturnedWhenListed",
  "low-usage-ended": "status.agent.modelReturnedWhenListed",
  "no-backup-ready": "status.agent.modelReturnedWithoutBackup",
} as const;

const MODEL_SWITCH_CAUSES = [
  ["error.provider.opencodeOutputLimit", "status.agent.modelSwitchCauseOutputLimit"],
  ["error.provider.opencodeOutputLimitNoLowerEffort", "status.agent.modelSwitchCauseOutputLimit"],
  ["error.provider.opencodeOutputLimitEndpoint", "status.agent.modelSwitchCauseOutputLimit"],
  ["error.provider.opencodeOutputLimitEndpointNoLowerEffort", "status.agent.modelSwitchCauseOutputLimit"],
  ["error.provider.opencodeContextFull", "status.agent.modelSwitchCauseContextFull"],
  ["error.agent.turnStalled", "status.agent.modelSwitchCauseStalled"],
  ["error.provider.acpServerLost", "status.agent.modelSwitchCauseConnectionLost"],
  ["error.provider.serviceUnreachableTryAgain", "status.agent.modelSwitchCauseConnectionLost"],
  ["error.provider.antigravityNetwork", "status.agent.modelSwitchCauseConnectionLost"],
  ["error.provider.antigravityConnectionLost", "status.agent.modelSwitchCauseConnectionLost"],
  ["error.provider.antigravityRateLimited", "status.agent.modelSwitchCauseGeminiLimit"],
  ["error.provider.geminiKeyRateLimited", "status.agent.modelSwitchCauseGeminiKeyLimit"],
  ["error.provider.geminiKeyQuotaZero", "status.agent.modelSwitchCauseGeminiKeyLimit"],
  ["error.provider.antigravityModelAtCapacity", "status.agent.modelSwitchCauseGeminiCapacity"],
  ["error.provider.antigravityModelUnavailable", "status.agent.modelSwitchCauseGeminiModelUnavailable"],
  ["error.provider.antigravityServiceFailure", "status.agent.modelSwitchCauseGeminiServiceFailure"],
  ["error.provider.antigravitySignInRefused", "status.agent.modelSwitchCauseGeminiSignInRefused"],
  ["error.provider.geminiKeyRefused", "status.agent.modelSwitchCauseGeminiKeyRefused"],
  ["error.provider.geminiVerificationRequired", "status.agent.modelSwitchCauseGeminiVerification"],
  ["error.provider.antigravityLocationUnsupported", "status.agent.modelSwitchCauseGeminiLocation"],
] as const satisfies readonly (readonly [keyof SourceMessages, keyof SourceMessages])[];

function modelSwitchCause(failure: string, failedProvider: string): string | null {
  for (const [failureKey, causeKey] of MODEL_SWITCH_CAUSES) {
    const values = sourceTextValues(failure, failureKey);
    if (values) return sourceText(causeKey, { provider: values.provider ?? failedProvider });
  }
  return null;
}

const MODEL_SWITCH_NOTE_REASONS = {
  "usage-limit": "usage-limit",
  "usage-limit-ended": "usage-limit-ended",
  "provider-error": "provider-error",
  "provider-error-ended": "provider-error-ended",
  "model-removed": "model-removed",
  "model-listed-again": "model-removed",
  "usage-limit-trial": "usage-limit-ended",
  "higher-backup": "provider-error-ended",
  "low-usage": "usage-limit",
  "low-usage-ended": "usage-limit-ended",
  "no-backup-ready": "usage-limit-ended",
} as const satisfies Record<ModelSwitchNote, ModelSwitchReason>;

function modelSwitchRow(reason: ModelSwitchNote, text: string, turnId?: string): ConversationMessage {
  return {
    id: `model-switch-${randomUUID()}`,
    ...(turnId ? { turnId } : {}),
    author: "system",
    source: "system",
    text,
    createdAt: new Date().toISOString(),
    status: "completed",
    itemType: MODEL_SWITCH_ITEM_TYPES[MODEL_SWITCH_NOTE_REASONS[reason]],
  };
}

function agentModelChoice(agent: AgentSummary | AgentBackupModelChoice): AgentModelChoice {
  return {
    provider: agent.provider,
    model: agent.model,
    ...(agent.providerAccountId ? { providerAccountId: agent.providerAccountId } : {}),
  };
}

function logUnlistedEndpoints(
  harness: CustomProviderHarness,
  endpoints: readonly CustomProviderConfig[],
  catalog: readonly AgentModelOption[],
): void {
  const unlisted = endpoints
    .filter(
      (endpoint) => (endpoint.harness ?? DEFAULT_CUSTOM_PROVIDER_HARNESS) === harness && endpoint.models.length > 0,
    )
    .filter(
      (endpoint) => !catalog.some((option) => option.provider === harness && option.id.startsWith(`${endpoint.id}/`)),
    )
    .map((endpoint) => endpoint.id);
  if (unlisted.length === 0) return;
  logger.warn("The provider lists no model of a saved custom endpoint. Its own config can deny the endpoint id.", {
    provider: harness,
    endpointIds: unlisted,
  });
}

function backupEffort(agent: AgentSummary, choice: AgentBackupModelChoice): AgentReasoningEffort {
  return choice.reasoningEffort ?? agent.usageLimitReturn?.reasoningEffort ?? agent.reasoningEffort;
}

function claudeSettingsFolder(agent: AgentSummary): string | null {
  return agent.provider === "claude" && !workspaceAccessEnforced(agent) ? agent.workspacePath : null;
}

function usageLimitOf(choice: AgentModelChoice): UsageLimitKey {
  return { provider: choice.provider, accountId: agentProviderAccount(choice), model: choice.model };
}

function stopKey(agentId: string, taskId: string | null): string {
  return taskId === null ? agentId : `${agentId}\u0000${taskId}`;
}

function channelCompactStartRefusal(starts: readonly CompactionStart[]): string {
  if (starts.includes("sessionUnavailable")) return sourceText("error.backend.channelCompactSessionUnavailable");
  if (starts.includes("providerUnavailable")) return sourceText("error.backend.channelCompactProviderUnavailable");
  return sourceText("error.backend.channelCompactStartFailed");
}

function lifecycleStep<A>(operation: string, run: () => A): Effect.Effect<A, AgentLifecycleFailed> {
  return Effect.try({ try: run, catch: (cause) => new AgentLifecycleFailed({ operation, cause }) });
}

function toLifecycleFailed(operation: string) {
  return Effect.mapError(
    (failure: { readonly cause: unknown }) => new AgentLifecycleFailed({ operation, cause: failure.cause }),
  );
}

function settleLifecycleTasks<A, E>(tasks: readonly Effect.Effect<A, E>[]): Effect.Effect<void> {
  return Effect.forEach(tasks, (task) => Effect.ignore(task), { concurrency: "unbounded", discard: true });
}

function failureMessages(error: unknown): string[] {
  const messages: string[] = [];
  for (let cause = error; cause !== undefined && cause !== null && messages.length < 4; ) {
    messages.push(cause instanceof Error ? cause.message : String(cause));
    cause = cause instanceof Error ? cause.cause : undefined;
  }
  return messages;
}

function localWorkspaceAccess(agent: AgentSummary): { allowOutside: boolean; allowedRoots: readonly string[] } {
  return { allowOutside: !workspaceAccessEnforced(agent), allowedRoots: effectiveAgentFolders(agent) };
}

function userViewAccess(agent: AgentSummary): { allowOutside: boolean; allowedRoots: readonly string[] } {
  return { ...localWorkspaceAccess(agent), allowOutside: true };
}

function codexCommandCertificates(
  credentials: ProviderClientContext,
  file: string,
): () => Readonly<{ SSL_CERT_FILE?: string }> {
  return () => {
    const variables = credentials.providerEnvironment?.("codex") ?? {};
    return "SSL_CERT_FILE" in variables || "SSL_CERT_DIR" in variables ? {} : { SSL_CERT_FILE: file };
  };
}

function savedModelOption(agent: AgentSummary): AgentModelOption {
  return {
    provider: agent.provider,
    id: agent.model,
    name: agent.model,
    description: "",
    defaultReasoningEffort: agent.reasoningEffort,
    supportedReasoningEfforts: [agent.reasoningEffort],
  };
}
