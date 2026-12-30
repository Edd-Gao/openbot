import { parseAccountDeletionStatus } from "@openbot/contracts/account-deletion";
import { isAgentTemplateId } from "@openbot/contracts/agent-template-links";
import { isAvatarMimeType } from "@openbot/contracts/avatar-images";
import { parseBillingPaymentDue, parseBillingPlanChangePreview, parseBillingState } from "@openbot/contracts/billing";
import { parseBillingDetails } from "@openbot/contracts/billing-details";
import { type ChatLink, chatLinkFromParts } from "@openbot/contracts/chat-links";
import { parseCreditMediaCatalog } from "@openbot/contracts/credit-media";
import { parseCreditActivity, parseCreditRedeemResult, parseCreditsState } from "@openbot/contracts/credits";
import { parseCustomServerCheckoutResult } from "@openbot/contracts/custom-server-plans";
import { type EmailLink, emailLinkFromParts } from "@openbot/contracts/email-links";
import { isFollowUpPreferences } from "@openbot/contracts/follow-up-preferences";
import {
  parseHostedServerCatalog,
  parseHostedServerList,
  parseHostedServerSummary,
  parseServerClaim,
} from "@openbot/contracts/hosted-servers";
import { parseHostedSiteList } from "@openbot/contracts/hosted-sites";
import {
  type AccountSession,
  AGENT_DEFAULT_KEYS,
  type AgentDefaults,
  type AgentMemoryLimitPreference,
  type AgentPictureRequest,
  type AnalyticsPreference,
  type AppAppearancePreference,
  type AppBehaviorPreference,
  type AppFontFamily,
  type AppInfo,
  type AppInterfaceSizePreference,
  type AppLanguagePreference,
  type AppLogoColorPreference,
  type ApprovalAutomationPreference,
  type AppSetupState,
  type AppThemePalette,
  AUTOMATIC_UPDATE_REFUSALS,
  type AvatarImageInput,
  type BitwardenConnectorStatus,
  type BusyMessageModePreference,
  type CentralAuthIssue,
  type CentralAuthState,
  type CentralAuthUser,
  type ChatBackgroundColor,
  type ChatWindowTarget,
  CUSTOM_AGENT_LIMITS,
  type CustomAgentUsage,
  DEFAULT_AGENT_DEFAULTS,
  decodeExternalLinkTarget,
  decodePreferredLanAddresses,
  decodeScheduledUpdateRestart,
  type ExportResult,
  type ExternalLinkBrowser,
  type ExternalLinkBrowsers,
  type ExternalLinkFallback,
  type ExternalLinkPreference,
  type GeminiLiveEvent,
  type GeminiLiveSession,
  type GeminiLiveStatus,
  IDLE_RESTART_TARGETS,
  type IdleRestart,
  type IncomingDeviceConnection,
  isAgentMemoryLimit,
  isAgentModel,
  isAgentProvider,
  isAppAppearance,
  isAppFontFamily,
  isAppInterfaceSize,
  isAppLanguage,
  isAppLogoColor,
  isApprovalAutomationPreference,
  isAppThemePalette,
  isAppThemePaletteId,
  isAutomationRunsPerHour,
  isAvatarColor,
  isAvatarHue,
  isAvatarSeed,
  isBusyMessageMode,
  isChatBackgroundColor,
  isCodexLiveModel,
  isCodexLiveVoice,
  isCustomAgentCheckResult,
  isCustomAgentResult,
  isCustomAgentSummary,
  isCustomAgentUsage,
  isCustomProviderResult,
  isCustomProviderSummary,
  isDetectedAcpAgent,
  isDetectedModelServer,
  isDiscoverModelsResult,
  isElevenLabsSpeechVoice,
  isPlanStartAfterMs,
  isPreferredVoiceLanguages,
  isProviderDetectionSettings,
  isRemoteDesktopSetupStatus,
  isRemoteDesktopTestStatus,
  isRemoteNetworkRoute,
  isSpeechModelId,
  isSpeechSpeed,
  isSpeechVoice,
  isUnreadableCustomProvider,
  isVoiceLanguage,
  isVoiceModelId,
  isVoiceServerProbe,
  isVoiceServerSettings,
  isVoiceTurnPause,
  isXaiSpeechVoice,
  type MobileConnectedDevice,
  type MobileConnectLink,
  type MobileConnectTicket,
  type NavigationSwipeDirection,
  type NotificationOpenedEvent,
  type NotificationPreference,
  type PreferredLanApplyStatus,
  parseGitHubConnectorRepositories,
  parseGitHubConnectorStatus,
  parseLinkAccountStatus,
  parseNearDepositAddress,
  parseNearWalletStatus,
  parseOnePasswordConnectorStatus,
  QUIT_GUARDS,
  type RemoteNetworkRouteState,
  type RemoteSessionReusePreference,
  type SavedAccount,
  type SavedAccountsState,
  SETUP_AGENT_LIMITS,
  SETUP_AGENT_ROLES,
  SETUP_HISTORY_LIMIT,
  SETUP_HISTORY_ROLES,
  SETUP_HISTORY_TOOLS,
  type SentMessageStats,
  type SetupAgentSuggestions,
  type SetupHistorySummary,
  type SpeechAudio,
  type SpeechModelStatus,
  type SpeechSettings,
  type TelemetryPreference,
  UPDATE_PHASES,
  type UpdatePreference,
  type UpdateStatus,
  type VoiceLiveEvent,
  type VoiceLiveSession,
  type VoiceModelStatus,
  type VoiceServerProbe,
  type VoiceServerSettings,
  type VoiceSettings,
  type VoiceSettingsState,
  type VoiceStream,
  type VoiceStreamTranscript,
  type VoiceTranscriptionResult,
  type WorkflowNotificationOpenedEvent,
} from "@openbot/contracts/ipc";
import {
  decodeList,
  decodeRecord,
  emptyDecoder,
  guardedDecoder,
  guardedListDecoder,
  nullableBoolean,
  nullableNumber,
  nullableString,
  parsedDecoder,
  requiredBoolean,
  requiredNumber,
  requiredString,
} from "@openbot/contracts/ipc-decoding";
import { parseLicenseState } from "@openbot/contracts/license";
import {
  isMarketplaceAgentId,
  isMarketplaceSkillSlug,
  type MarketplaceListingLink,
} from "@openbot/contracts/marketplace-links";
import { isMcpInstallRequest, type McpInstallRequest } from "@openbot/contracts/mcp-install-links";
import { decodeOwnerTransfer, type OwnerTransfer } from "@openbot/contracts/owner-transfer";
import { isPluginSlug } from "@openbot/contracts/plugin-links";
import { parseReferralState } from "@openbot/contracts/referral";
import {
  type DynamicRecord,
  isBoolean,
  isDynamicRecord,
  isNumber,
  isOneOf,
  isString,
  isValueArray,
} from "@openbot/contracts/runtime-values";
import { preferredEffort } from "./agent-decoding";

export function decodeAppInfo(value: unknown): AppInfo {
  const info = decodeRecord(value, "app info");
  const {
    platform,
    variant,
    analyticsCaptureUrl,
    analyticsInstallId,
    telemetryOff,
    softwareRendering,
    meetEnabled,
    hourCycle,
    aboveAppsSupport,
    dynamicIslandUnavailable,
  } = info;
  if (!isOneOf(["darwin", "win32", "linux"] as const, platform)) throw new Error("Invalid platform.");
  if (!isOneOf(["production", "dev", "preview"] as const, variant)) throw new Error("Invalid variant.");
  if (analyticsCaptureUrl !== undefined && !isString(analyticsCaptureUrl))
    throw new Error("Invalid analytics capture URL.");
  if (analyticsInstallId !== undefined && !isString(analyticsInstallId))
    throw new Error("Invalid analytics install ID.");
  if (telemetryOff !== undefined && telemetryOff !== true) throw new Error("Invalid telemetry switch.");
  if (meetEnabled !== undefined && !isBoolean(meetEnabled)) throw new Error("Invalid Meet availability.");
  if (softwareRendering !== undefined && !isBoolean(softwareRendering))
    throw new Error("Invalid software rendering flag.");
  if (hourCycle !== undefined && !isOneOf(["h12", "h23"] as const, hourCycle)) throw new Error("Invalid hour cycle.");
  if (
    aboveAppsSupport !== undefined &&
    !isOneOf(["restart", "unsupported", "no-compositor"] as const, aboveAppsSupport)
  )
    throw new Error("Invalid agent dock screen support.");
  if (dynamicIslandUnavailable !== undefined && !isBoolean(dynamicIslandUnavailable))
    throw new Error("Invalid Dynamic Island availability.");
  return {
    name: requiredString(info, "name"),
    version: requiredString(info, "version"),
    platform,
    variant,
    ...(analyticsCaptureUrl === undefined ? {} : { analyticsCaptureUrl }),
    ...(analyticsInstallId === undefined ? {} : { analyticsInstallId }),
    ...(telemetryOff === undefined ? {} : { telemetryOff }),
    ...(meetEnabled === undefined ? {} : { meetEnabled }),
    ...(softwareRendering === undefined ? {} : { softwareRendering }),
    ...(hourCycle === undefined ? {} : { hourCycle }),
    ...(aboveAppsSupport === undefined ? {} : { aboveAppsSupport }),
    ...(dynamicIslandUnavailable === undefined ? {} : { dynamicIslandUnavailable }),
  };
}

export function decodeSentMessageStats(value: unknown): SentMessageStats {
  const stats = decodeRecord(value, "sent message stats");
  const sentCount = requiredNumber(stats, "sentCount");
  if (!Number.isSafeInteger(sentCount) || sentCount < 0) throw new Error("Invalid sentCount.");
  return { firstSentAt: nullableString(stats, "firstSentAt"), sentCount };
}

export function decodeAppSetupState(value: unknown): AppSetupState {
  const state = decodeRecord(value, "setup state");
  const { preferredProvider, preferredModel } = state;
  if (preferredProvider !== null && !isAgentProvider(preferredProvider)) throw new Error("Invalid preferredProvider.");
  if (preferredModel !== null && !isAgentModel(preferredModel)) throw new Error("Invalid preferredModel.");
  return {
    completed: requiredBoolean(state, "completed"),
    preferredProvider,
    preferredModel,
    ...preferredEffort(state.preferredReasoningEffort),
  };
}

export function decodeSetupHistory(value: unknown): SetupHistorySummary | null {
  if (value === null) return null;
  const summary = decodeRecord(value, "setup history");
  const requests = requiredNumber(summary, "requests");
  if (!Number.isInteger(requests) || requests < 0 || requests > SETUP_HISTORY_LIMIT)
    throw new Error("Invalid setup history count.");
  if (!isValueArray(summary.matches) || summary.matches.length > 3) throw new Error("Invalid setup history matches.");
  const matches = decodeList(summary.matches, "setup history matches", (match) => {
    const { role, tools } = match;
    const count = requiredNumber(match, "count");
    if (!isOneOf(SETUP_HISTORY_ROLES, role) || !Number.isInteger(count) || count < 1 || count > requests)
      throw new Error("Invalid setup history match.");
    if (!isValueArray(tools) || tools.length > 2 || !tools.every((tool) => isOneOf(SETUP_HISTORY_TOOLS, tool)))
      throw new Error("Invalid setup history tools.");
    return { role, count, tools };
  });
  if (new Set(matches.map((item) => item.role)).size !== matches.length) throw new Error("Duplicate setup role.");
  return { requests, matches };
}

function setupAgentText(agent: DynamicRecord, field: "name" | "job" | "intro" | "instruction") {
  const text = requiredString(agent, field);
  if (!text.trim() || text.length > SETUP_AGENT_LIMITS[field]) throw new Error(`Invalid setup agent ${field}.`);
  return text;
}

export function decodeSetupAgents(value: unknown): SetupAgentSuggestions | null {
  if (value === null) return null;
  const result = decodeRecord(value, "setup agents");
  const requests = requiredNumber(result, "requests");
  if (!Number.isInteger(requests) || requests < 0 || requests > SETUP_HISTORY_LIMIT)
    throw new Error("Invalid setup agent request count.");
  if (!isValueArray(result.agents) || result.agents.length > SETUP_AGENT_LIMITS.agents)
    throw new Error("Invalid setup agents.");
  const agents = decodeList(result.agents, "setup agents", (agent) => {
    const { role } = agent;
    const count = requiredNumber(agent, "count");
    if (!isOneOf(SETUP_AGENT_ROLES, role) || !Number.isInteger(count) || count < 1 || count > requests)
      throw new Error("Invalid setup agent.");
    return {
      role,
      name: setupAgentText(agent, "name"),
      job: setupAgentText(agent, "job"),
      intro: setupAgentText(agent, "intro"),
      instruction: setupAgentText(agent, "instruction"),
      count,
    };
  });
  if (new Set(agents.map((agent) => agent.name.toLowerCase())).size !== agents.length)
    throw new Error("Duplicate setup agent.");
  return { requests, agents };
}

export function decodeAnalyticsPreference(value: unknown): AnalyticsPreference {
  return { enabled: requiredBoolean(decodeRecord(value, "analytics preference"), "enabled") };
}

export function decodeTelemetryPreference(value: unknown): TelemetryPreference {
  return { off: requiredBoolean(decodeRecord(value, "telemetry preference"), "off") };
}

export const decodeApprovalAutomationPreference: (value: unknown) => ApprovalAutomationPreference = guardedDecoder(
  isApprovalAutomationPreference,
  "approval automation preference",
);

export function decodeBusyMessageModePreference(value: unknown): BusyMessageModePreference {
  const preference = decodeRecord(value, "busy message mode preference");
  if (!isBusyMessageMode(preference.mode)) throw new Error("Invalid busy message mode.");
  return { mode: preference.mode };
}

export function decodeAgentDefaults(value: unknown): AgentDefaults {
  const defaults = decodeRecord(value, "agent defaults");
  const decoded = { ...DEFAULT_AGENT_DEFAULTS };
  for (const key of AGENT_DEFAULT_KEYS) decoded[key] = requiredBoolean(defaults, key);
  if (!isPlanStartAfterMs(defaults.planStartAfterMs)) throw new Error("Invalid plan start time.");
  decoded.planStartAfterMs = defaults.planStartAfterMs;
  if (!isAutomationRunsPerHour(defaults.automationRunsPerHour)) throw new Error("Invalid local script limit.");
  decoded.automationRunsPerHour = defaults.automationRunsPerHour;
  decoded.commitCoAuthor = requiredBoolean(defaults, "commitCoAuthor");
  return decoded;
}

export function decodeAgentMemoryLimitPreference(value: unknown): AgentMemoryLimitPreference {
  const preference = decodeRecord(value, "agent memory limit preference");
  if (!isAgentMemoryLimit(preference.limit)) throw new Error("Invalid agent memory limit.");
  return { limit: preference.limit };
}

export function decodeAppLanguagePreference(value: unknown): AppLanguagePreference {
  const preference = decodeRecord(value, "language preference");
  if (!isAppLanguage(preference.language)) throw new Error("Invalid language.");
  return { language: preference.language };
}

export function decodeAppLogoColorPreference(value: unknown): AppLogoColorPreference {
  const preference = decodeRecord(value, "logo color preference");
  if (!isAppLogoColor(preference.color)) throw new Error("Invalid logo color.");
  return { color: preference.color };
}

function decodeThemePalette(palette: DynamicRecord): AppThemePalette {
  if (!isAppThemePalette(palette)) throw new Error("Invalid theme palette.");
  return { id: palette.id, name: palette.name, scheme: palette.scheme, colors: { ...palette.colors } };
}

function decodeChatBackground(value: unknown): ChatBackgroundColor | null {
  if (value !== null && !isChatBackgroundColor(value)) throw new Error("Invalid chat background.");
  return value;
}

function decodeFontFamily(value: unknown): AppFontFamily | null {
  if (value !== null && !isAppFontFamily(value)) throw new Error("Invalid font.");
  return value;
}

export function decodeInstalledFonts(value: unknown): AppFontFamily[] {
  if (!Array.isArray(value) || !value.every(isAppFontFamily)) throw new Error("Invalid installed fonts.");
  return [...value];
}

export function decodeAppAppearancePreference(value: unknown): AppAppearancePreference {
  const preference = decodeRecord(value, "appearance preference");
  if (!isAppAppearance(preference.appearance)) throw new Error("Invalid appearance.");
  if (typeof preference.transparentWindow !== "boolean") throw new Error("Invalid transparent window.");
  if (preference.palette !== null && !isAppThemePaletteId(preference.palette))
    throw new Error("Invalid theme palette.");
  const palettes = decodeList(preference.palettes, "theme palettes", decodeThemePalette);
  return {
    appearance: preference.appearance,
    transparentWindow: preference.transparentWindow,
    palette: preference.palette,
    palettes,
    chatBackgroundLight: decodeChatBackground(preference.chatBackgroundLight),
    chatBackgroundDark: decodeChatBackground(preference.chatBackgroundDark),
    interfaceFont: decodeFontFamily(preference.interfaceFont),
    codeFont: decodeFontFamily(preference.codeFont),
  };
}

export function decodeAppInterfaceSizePreference(value: unknown): AppInterfaceSizePreference {
  const preference = decodeRecord(value, "interface size preference");
  if (!isAppInterfaceSize(preference.percent)) throw new Error("Invalid interface size.");
  return { percent: preference.percent };
}

export function decodeChatWindowTargets(value: unknown): ChatWindowTarget[] {
  if (!Array.isArray(value)) throw new Error("Invalid chat windows.");
  return value.map((item) => {
    const target = decodeRecord(item, "chat window");
    if (!isString(target.serverId) || !isString(target.agentId)) throw new Error("Invalid chat window.");
    return { serverId: target.serverId, agentId: target.agentId };
  });
}

export function decodeNavigationSwipe(value: unknown): NavigationSwipeDirection {
  if (!isOneOf(["back", "forward"] as const, value)) throw new Error("Invalid navigation swipe.");
  return value;
}

export function decodeCentralAuthState(value: unknown): CentralAuthState {
  const state = decodeRecord(value, "account state");
  switch (state.status) {
    case "loading":
    case "signing_in":
      return { status: state.status };
    case "signed_out":
      if (state.reason === undefined) return { status: "signed_out" };
      if (state.reason !== "keyring_changed") throw new Error("Invalid signed-out reason.");
      return { status: "signed_out", reason: state.reason };
    case "code_sent": {
      const { developmentCode, issue } = state;
      if (developmentCode !== undefined && !isString(developmentCode)) throw new Error("Invalid developmentCode.");
      return {
        status: "code_sent",
        challengeId: requiredString(state, "challengeId"),
        email: requiredString(state, "email"),
        expiresAt: requiredNumber(state, "expiresAt"),
        resendAvailableAt: requiredNumber(state, "resendAvailableAt"),
        ...(developmentCode === undefined ? {} : { developmentCode }),
        ...(issue === undefined ? {} : { issue: decodeCentralAuthIssue(issue) }),
      };
    }
    case "company_sign_in": {
      const { issue } = state;
      return {
        status: "company_sign_in",
        email: requiredString(state, "email"),
        ...(issue === undefined ? {} : { issue: decodeCentralAuthIssue(issue) }),
      };
    }
    case "signed_in":
      return { status: "signed_in", user: decodeCentralAuthUser(state.user) };
    case "error":
      return { status: "error", issue: decodeCentralAuthIssue(state.issue) };
    default:
      throw new Error("Invalid account status.");
  }
}

export function decodeSavedAccountsState(value: unknown): SavedAccountsState {
  const state = decodeRecord(value, "saved accounts");
  if (!Array.isArray(state.accounts) || !isBoolean(state.complete)) throw new Error("Invalid saved accounts.");
  return {
    accounts: state.accounts.map(decodeSavedAccount),
    complete: state.complete,
    adding: state.adding === null ? null : decodeCentralAuthState(state.adding),
  };
}

function decodeSavedAccount(value: unknown): SavedAccount {
  const account = decodeRecord(value, "saved account");
  if (!isBoolean(account.expired)) throw new Error("Invalid expired.");
  return {
    id: requiredString(account, "id"),
    email: requiredString(account, "email"),
    name: nullableString(account, "name"),
    avatarUrl: nullableString(account, "avatarUrl"),
    expired: account.expired,
  };
}

function decodeCentralAuthUser(value: unknown): CentralAuthUser {
  const user = decodeRecord(value, "account user");
  return {
    id: requiredString(user, "id"),
    email: requiredString(user, "email"),
    name: nullableString(user, "name"),
    avatarUrl: nullableString(user, "avatarUrl"),
    ...optionalAnalyticsEnabled(user),
    ...optionalFollowUpPreferences(user),
    ...optionalChatColor(user),
  };
}

function optionalFollowUpPreferences(user: DynamicRecord): Pick<CentralAuthUser, "followUpPreferences"> {
  const { followUpPreferences } = user;
  if (followUpPreferences === undefined) return {};
  if (followUpPreferences !== null && !isFollowUpPreferences(followUpPreferences))
    throw new Error("Invalid personal follow-up preferences.");
  return { followUpPreferences };
}

function optionalChatColor(user: DynamicRecord): Pick<CentralAuthUser, "chatColor"> {
  const { chatColor } = user;
  if (chatColor === undefined) return {};
  if (chatColor !== null && !isAvatarColor(chatColor)) throw new Error("Invalid chatColor.");
  return { chatColor };
}

function optionalAnalyticsEnabled(user: DynamicRecord): Pick<CentralAuthUser, "analyticsEnabled"> {
  const { analyticsEnabled } = user;
  if (analyticsEnabled === undefined) return {};
  if (analyticsEnabled !== null && !isBoolean(analyticsEnabled)) throw new Error("Invalid analyticsEnabled.");
  return { analyticsEnabled };
}

function decodeCentralAuthIssue(value: unknown): CentralAuthIssue {
  const issue = decodeRecord(value, "account issue");
  const { suggestion, retryAfterSeconds, reference, humanCheckUrl } = issue;
  if (suggestion !== undefined && !isString(suggestion)) throw new Error("Invalid suggestion.");
  if (humanCheckUrl !== undefined && !(isString(humanCheckUrl) && isWebAddress(humanCheckUrl))) {
    throw new Error("Invalid humanCheckUrl.");
  }
  if (retryAfterSeconds !== undefined && !isNumber(retryAfterSeconds)) throw new Error("Invalid retryAfterSeconds.");
  if (reference !== undefined && !isString(reference)) throw new Error("Invalid reference.");
  return {
    code: requiredString(issue, "code"),
    message: requiredString(issue, "message"),
    ...(suggestion === undefined ? {} : { suggestion }),
    ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
    ...(reference === undefined ? {} : { reference }),
    ...(humanCheckUrl === undefined ? {} : { humanCheckUrl }),
  };
}

function isWebAddress(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const { protocol } = new URL(value);
  return protocol === "https:" || protocol === "http:";
}

export function decodeMobileConnectTicket(value: unknown): MobileConnectTicket {
  const ticket = decodeRecord(value, "Mobile Connect ticket");
  return { qrData: requiredString(ticket, "qrData"), expiresAt: requiredNumber(ticket, "expiresAt") };
}

export function decodeMobileConnectLink(value: unknown): MobileConnectLink {
  const link = decodeRecord(value, "Mobile Connect link");
  return { url: requiredString(link, "url"), createdAt: requiredNumber(link, "createdAt") };
}

export function decodeOwnerTransferOrNull(value: unknown): OwnerTransfer | null {
  return value === null ? null : decodeOwnerTransfer(value);
}

export function decodeOwnerTransferList(value: unknown): OwnerTransfer[] {
  if (!Array.isArray(value)) throw new Error("Invalid ownership transfers.");
  return value.map(decodeOwnerTransfer);
}

export function decodeMobileConnectedDevices(value: unknown): MobileConnectedDevice[] {
  return decodeList(value, "connected device list", (device) => {
    const { platform } = device;
    if (!isOneOf(["ios", "android", "unknown"] as const, platform)) throw new Error("Invalid platform.");
    return {
      sessionId: requiredString(device, "sessionId"),
      name: requiredString(device, "name"),
      platform,
      connectedAt: requiredNumber(device, "connectedAt"),
      lastActiveAt: requiredNumber(device, "lastActiveAt"),
      via: device.via === "link" ? "link" : "code",
      ...(device.connectLinkHostId === undefined
        ? {}
        : { connectLinkHostId: requiredString(device, "connectLinkHostId") }),
    };
  });
}

export function decodeAccountSessions(value: unknown): AccountSession[] {
  return decodeList(value, "account session list", (session) => {
    const { kind, hostedServer, revocable } = session;
    if (!isOneOf(["desktop", "mobile"] as const, kind)) throw new Error("Invalid kind.");
    if (hostedServer !== undefined && !isBoolean(hostedServer)) throw new Error("Invalid hostedServer.");
    if (revocable !== undefined && !isBoolean(revocable)) throw new Error("Invalid revocable.");
    return {
      sessionId: requiredString(session, "sessionId"),
      name: requiredString(session, "name"),
      kind,
      current: requiredBoolean(session, "current"),
      connectedAt: requiredNumber(session, "connectedAt"),
      lastActiveAt: requiredNumber(session, "lastActiveAt"),
      ...(hostedServer === undefined ? {} : { hostedServer }),
      ...(revocable === undefined ? {} : { revocable }),
    };
  });
}

export function decodeUpdateStatus(value: unknown): UpdateStatus {
  const status = decodeRecord(value, "update status");
  const { phase, errorCode, managedByHost, scheduledRestart, idleRestart, stagedVersion, requiredVersion } = status;
  const { installedAutomatically, installingAutomatically, automaticRefusal } = status;
  if (!isOneOf(UPDATE_PHASES, phase)) throw new Error("Invalid phase.");
  if (errorCode !== null && !isOneOf(["check_failed", "download_failed", "install_failed"] as const, errorCode)) {
    throw new Error("Invalid errorCode.");
  }
  if (managedByHost !== undefined && !isBoolean(managedByHost)) throw new Error("Invalid managedByHost.");
  if (stagedVersion !== undefined && !isString(stagedVersion)) throw new Error("Invalid stagedVersion.");
  if (requiredVersion !== undefined && !isString(requiredVersion)) throw new Error("Invalid requiredVersion.");
  if (installedAutomatically !== undefined && !isBoolean(installedAutomatically))
    throw new Error("Invalid installedAutomatically.");
  if (installingAutomatically !== undefined && !isBoolean(installingAutomatically))
    throw new Error("Invalid installingAutomatically.");
  if (automaticRefusal !== undefined && !isOneOf(AUTOMATIC_UPDATE_REFUSALS, automaticRefusal))
    throw new Error("Invalid automaticRefusal.");
  return {
    phase,
    currentVersion: requiredString(status, "currentVersion"),
    availableVersion: nullableString(status, "availableVersion"),
    progress: nullableNumber(status, "progress"),
    checkedAt: nullableString(status, "checkedAt"),
    message: nullableString(status, "message"),
    errorCode,
    ...(managedByHost === undefined ? {} : { managedByHost }),
    ...(scheduledRestart === undefined ? {} : { scheduledRestart: decodeScheduledUpdateRestart(scheduledRestart) }),
    ...(idleRestart === undefined ? {} : { idleRestart: decodeIdleRestart(idleRestart) }),
    ...(stagedVersion === undefined ? {} : { stagedVersion }),
    ...(requiredVersion === undefined ? {} : { requiredVersion }),
    ...(installedAutomatically === undefined ? {} : { installedAutomatically }),
    ...(installingAutomatically === undefined ? {} : { installingAutomatically }),
    ...(automaticRefusal === undefined ? {} : { automaticRefusal }),
  };
}

function decodeIdleRestart(value: unknown): IdleRestart {
  const restart = decodeRecord(value, "idle restart");
  const { target, waitingFor, error } = restart;
  if (!isOneOf(IDLE_RESTART_TARGETS, target)) throw new Error("Invalid target.");
  if (!Array.isArray(waitingFor) || !waitingFor.every(isString)) throw new Error("Invalid waitingFor.");
  if (error !== undefined && !isString(error)) throw new Error("Invalid error.");
  return { target, waitingFor: [...waitingFor], ...(error === undefined ? {} : { error }) };
}

export function decodeUpdatePreference(value: unknown): UpdatePreference {
  const preference = decodeRecord(value, "update preference");
  const { autoInstallIsDefault } = preference;
  if (autoInstallIsDefault !== undefined && !isBoolean(autoInstallIsDefault))
    throw new Error("Invalid autoInstallIsDefault.");
  return {
    autoDownload: requiredBoolean(preference, "autoDownload"),
    allowRemoteUpdates: requiredBoolean(preference, "allowRemoteUpdates"),
    autoInstall: requiredBoolean(preference, "autoInstall"),
    earlyAccess: requiredBoolean(preference, "earlyAccess"),
    ...(autoInstallIsDefault === undefined ? {} : { autoInstallIsDefault }),
  };
}

export function decodeAppBehaviorPreference(value: unknown): AppBehaviorPreference {
  const preference = decodeRecord(value, "app behavior preference");
  return {
    launchAtLogin: nullableBoolean(preference, "launchAtLogin"),
    keepRunningInBackground: nullableBoolean(preference, "keepRunningInBackground"),
    showInDock: nullableBoolean(preference, "showInDock"),
    keepAwake: nullableBoolean(preference, "keepAwake"),
    keepAwakeOnBattery: nullableBoolean(preference, "keepAwakeOnBattery"),
    keepAwakeOfferAnswered: nullableBoolean(preference, "keepAwakeOfferAnswered"),
    quitGuard: decodeQuitGuard(preference.quitGuard),
    useGpu: nullableBoolean(preference, "useGpu"),
    useGpuAtStart: nullableBoolean(preference, "useGpuAtStart"),
  };
}

function decodeQuitGuard(value: unknown): AppBehaviorPreference["quitGuard"] {
  if (value === null) return null;
  if (!isOneOf(QUIT_GUARDS, value)) throw new Error("Invalid quitGuard.");
  return value;
}

export function decodeExternalLinkPreference(value: unknown): ExternalLinkPreference {
  const target = decodeExternalLinkTarget(decodeRecord(value, "external link preference").target);
  if (!target) throw new Error("Invalid external link target.");
  return { target };
}

function decodeExternalLinkBrowser(value: unknown): ExternalLinkBrowser {
  const browser = decodeRecord(value, "browser");
  return { name: requiredString(browser, "name"), path: requiredString(browser, "path") };
}

export function decodeExternalLinkBrowserOrNull(value: unknown): ExternalLinkBrowser | null {
  return value === null ? null : decodeExternalLinkBrowser(value);
}

export function decodeExternalLinkBrowsers(value: unknown): ExternalLinkBrowsers {
  const list = decodeRecord(value, "browser list");
  if (!Array.isArray(list.browsers)) throw new Error("Invalid browser list.");
  return {
    defaultBrowser: decodeExternalLinkBrowserOrNull(list.defaultBrowser),
    browsers: list.browsers.map(decodeExternalLinkBrowser),
  };
}

export function decodeExternalLinkFallback(value: unknown): ExternalLinkFallback {
  return { name: requiredString(decodeRecord(value, "external link fallback"), "name") };
}

export function decodeRemoteSessionReusePreference(value: unknown): RemoteSessionReusePreference {
  const preference = decodeRecord(value, "remote session preference");
  return { keepBetweenRuns: requiredBoolean(preference, "keepBetweenRuns") };
}

export function decodeRemoteNetworkRouteState(value: unknown): RemoteNetworkRouteState {
  const state = decodeRecord(value, "remote network route");
  if (!isRemoteNetworkRoute(state.route)) throw new Error("Invalid remote network route.");
  const addresses = decodePreferredLanAddresses(state.preferredLanAddresses ?? []);
  const connections = state.incomingConnections ?? [];
  if (!Array.isArray(connections)) throw new Error("Invalid incoming connections.");
  const incomingConnections = connections.map((item: unknown): IncomingDeviceConnection => {
    const peer = decodeRecord(item, "incoming connection");
    const { path, hostAddress, deviceAddress, deviceName } = peer;
    if (
      (path !== "p2p" && path !== "relay") ||
      (hostAddress !== null && !isString(hostAddress)) ||
      (deviceAddress !== null && !isString(deviceAddress)) ||
      (deviceName !== undefined && deviceName !== null && !isString(deviceName))
    )
      throw new Error("Invalid incoming connection.");
    return {
      id: requiredString(peer, "id"),
      sessionId: requiredString(peer, "sessionId"),
      path,
      hostAddress,
      deviceAddress,
      preferred: requiredBoolean(peer, "preferred"),
      ...(deviceName !== undefined ? { deviceName } : {}),
    };
  });
  if (!addresses) throw new Error("Invalid preferred LAN addresses.");
  let applyStatus: PreferredLanApplyStatus | undefined;
  if (state.applyStatus !== undefined) {
    const raw = decodeRecord(state.applyStatus, "preferred LAN apply status");
    const { state: applyState, version, error, updatedAt } = raw;
    if (applyState !== "idle" && applyState !== "pending" && applyState !== "applied" && applyState !== "failed") {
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
    applyStatus = {
      state: applyState,
      version,
      error,
      ...(updatedAt !== undefined ? { updatedAt } : {}),
    };
  }
  return {
    route: state.route,
    preferredLanAddresses: addresses,
    incomingConnections,
    preferredLanOnly: state.preferredLanOnly === undefined ? false : requiredBoolean(state, "preferredLanOnly"),
    tailscaleConnected: requiredBoolean(state, "tailscaleConnected"),
    ...(applyStatus ? { applyStatus } : {}),
  };
}

export function decodeNotificationPreference(value: unknown): NotificationPreference {
  const preference = decodeRecord(value, "notification preference");
  return {
    desktopNotifications: requiredBoolean(preference, "desktopNotifications"),
    messagePreview: requiredBoolean(preference, "messagePreview"),
  };
}

export function decodeNotificationOpenedEvent(value: unknown): NotificationOpenedEvent {
  const opened = decodeRecord(value, "opened notification");
  return {
    serverId: requiredString(opened, "serverId"),
    agentId: requiredString(opened, "agentId"),
    threadId: nullableString(opened, "threadId"),
    ...(opened.channelId === undefined ? {} : { channelId: requiredString(opened, "channelId") }),
  };
}

export function decodeAgentPictureRequest(value: unknown): AgentPictureRequest {
  const request = decodeRecord(value, "agent picture request");
  const { avatarSeed, avatarHue, avatarColor, photo } = request;
  if (
    !isAvatarSeed(avatarSeed) ||
    (avatarHue !== null && !isAvatarHue(avatarHue)) ||
    (avatarColor !== null && !isAvatarColor(avatarColor))
  )
    throw new Error("Invalid agent picture request.");
  return {
    requestId: requiredString(request, "requestId"),
    avatarSeed,
    avatarHue,
    avatarColor,
    photo: photo === null ? null : decodeAgentPhoto(photo),
  };
}

function decodeAgentPhoto(value: unknown): AvatarImageInput {
  const photo = decodeRecord(value, "agent photo");
  const mimeType = requiredString(photo, "mimeType");
  if (!isAvatarMimeType(mimeType) || !(photo.bytes instanceof Uint8Array)) throw new Error("Invalid agent photo.");
  return { mimeType, bytes: photo.bytes };
}

export function decodeFollowUpsOpenedEvent(value: unknown): { serverId: string } {
  return { serverId: requiredString(decodeRecord(value, "opened follow-up notification"), "serverId") };
}

export function decodeWorkflowNotificationOpenedEvent(value: unknown): WorkflowNotificationOpenedEvent {
  const opened = decodeRecord(value, "opened workflow notification");
  return { serverId: requiredString(opened, "serverId"), workflowId: requiredString(opened, "workflowId") };
}

const VOICE_MODEL_PHASES: readonly VoiceModelStatus["phase"][] = ["missing", "downloading", "ready", "error"];

export function decodeVoiceModelStatus(value: unknown): VoiceModelStatus {
  const status = decodeRecord(value, "voice model status");
  const { modelId, phase, progress } = status;
  if (!isVoiceModelId(modelId) || !isOneOf(VOICE_MODEL_PHASES, phase) || (progress !== null && !isNumber(progress))) {
    throw new Error("Invalid voice model status.");
  }
  return { modelId, phase, progress, message: nullableString(status, "message") };
}

export function decodeVoiceModelStatuses(value: unknown): VoiceModelStatus[] {
  return decodeList(value, "voice model status list", decodeVoiceModelStatus);
}

export function decodeVoiceSettings(value: unknown): VoiceSettings {
  const { modelId, language, preferredLanguages } = decodeRecord(value, "voice settings");
  if (!isVoiceModelId(modelId) || !isVoiceLanguage(language)) throw new Error("Invalid voice settings.");
  if (preferredLanguages === undefined || preferredLanguages === null)
    return { modelId, language, preferredLanguages: null };
  if (!isPreferredVoiceLanguages(preferredLanguages)) throw new Error("Invalid voice settings.");
  return { modelId, language, preferredLanguages: [...preferredLanguages] };
}

export function decodeVoiceSettingsState(value: unknown): VoiceSettingsState {
  return { ...decodeVoiceSettings(value), saved: requiredBoolean(decodeRecord(value, "voice settings"), "saved") };
}

export function decodeVoiceTranscriptionResult(value: unknown): VoiceTranscriptionResult {
  return { text: requiredString(decodeRecord(value, "voice transcription"), "text") };
}

export function decodeVoiceHasSpeech(value: unknown): boolean {
  if (isBoolean(value)) return value;
  throw new Error("Invalid speech check response.");
}

export function decodeVoiceStream(value: unknown): VoiceStream {
  return { streamId: requiredString(decodeRecord(value, "voice stream"), "streamId") };
}

export function decodeVoiceStreamTranscript(value: unknown): VoiceStreamTranscript {
  const transcript = decodeRecord(value, "voice stream transcript");
  return { streamId: requiredString(transcript, "streamId"), text: requiredString(transcript, "text") };
}

export function decodeSpeechModelStatus(value: unknown): SpeechModelStatus {
  const status = decodeRecord(value, "speech model status");
  const { modelId, phase, progress } = status;
  if (!isSpeechModelId(modelId) || !isOneOf(VOICE_MODEL_PHASES, phase) || (progress !== null && !isNumber(progress))) {
    throw new Error("Invalid speech model status.");
  }
  return { modelId, phase, progress, message: nullableString(status, "message") };
}

export function decodeSpeechSettings(value: unknown): SpeechSettings {
  const settings = decodeRecord(value, "speech settings");
  const { modelId, voice, elevenLabsVoice, xaiVoice, speed, codexLiveVoice, codexLiveModel, turnPauseMs } = settings;
  if (
    !isSpeechModelId(modelId) ||
    !isSpeechVoice(voice) ||
    !isElevenLabsSpeechVoice(elevenLabsVoice) ||
    !isXaiSpeechVoice(xaiVoice) ||
    !isSpeechSpeed(speed) ||
    !(codexLiveVoice === null || isCodexLiveVoice(codexLiveVoice)) ||
    !(codexLiveModel === null || isCodexLiveModel(codexLiveModel)) ||
    !isVoiceTurnPause(turnPauseMs)
  )
    throw new Error("Invalid speech settings.");
  return {
    readReplies: requiredBoolean(settings, "readReplies"),
    modelId,
    voice,
    elevenLabsVoice,
    xaiVoice,
    speed,
    codexLive: requiredBoolean(settings, "codexLive"),
    codexLiveVoice,
    codexLiveModel,
    geminiLive: requiredBoolean(settings, "geminiLive"),
    turnPauseMs,
  };
}

export function decodeVoiceLiveSession(value: unknown): VoiceLiveSession {
  const session = decodeRecord(value, "live voice session");
  return { sessionId: requiredString(session, "sessionId"), sdp: requiredString(session, "sdp") };
}

export function decodeUnsentVoiceWords(value: unknown): string | undefined {
  if (value === undefined || isString(value)) return value;
  throw new Error("Invalid unsent voice words.");
}

export function decodeGeminiLiveStatus(value: unknown): GeminiLiveStatus {
  const status = decodeRecord(value, "Gemini live voice status");
  return { available: requiredBoolean(status, "available") };
}

export function decodeGeminiLiveSession(value: unknown): GeminiLiveSession {
  const session = decodeRecord(value, "Gemini live voice session");
  return {
    sessionId: requiredString(session, "sessionId"),
    token: requiredString(session, "token"),
    setup: requiredString(session, "setup"),
  };
}

export function decodeGeminiLiveEvent(value: unknown): GeminiLiveEvent {
  const event = decodeRecord(value, "Gemini live voice event");
  const sessionId = requiredString(event, "sessionId");
  if (event.type === "ended") return { type: "ended", sessionId, error: nullableString(event, "error") };
  if (event.type !== "answer") throw new Error("Invalid Gemini live voice event.");
  return {
    type: "answer",
    sessionId,
    callId: requiredString(event, "callId"),
    success: requiredBoolean(event, "success"),
    text: requiredString(event, "text"),
    ...(event.more === undefined ? {} : { more: requiredBoolean(event, "more") }),
  };
}

export function decodeVoiceLiveEvent(value: unknown): VoiceLiveEvent {
  const event = decodeRecord(value, "live voice event");
  const sessionId = requiredString(event, "sessionId");
  if (event.type === "ended") return { type: "ended", sessionId, error: nullableString(event, "error") };
  const { role } = event;
  if (event.type !== "transcript" || (role !== "user" && role !== "assistant"))
    throw new Error("Invalid live voice event.");
  return {
    type: "transcript",
    sessionId,
    role,
    text: requiredString(event, "text"),
    final: requiredBoolean(event, "final"),
  };
}

export function decodeSpeechAudio(value: unknown): SpeechAudio {
  const audio = decodeRecord(value, "speech audio");
  const { pcm, sampleRate } = audio;
  if (!(pcm instanceof Uint8Array) || pcm.byteLength % 2 !== 0 || !isNumber(sampleRate) || sampleRate <= 0) {
    throw new Error("Invalid speech audio.");
  }
  return { pcm, sampleRate };
}

export function decodeVoiceServerSettings(value: unknown): VoiceServerSettings | null {
  if (value === null) return null;
  if (!isVoiceServerSettings(value)) throw new Error("Invalid voice server settings.");
  const { address, hasApiKey, routes } = value;
  const { dictation, speech, transcriptionModel, speechModel, voice } = routes;
  return { address, hasApiKey, routes: { dictation, speech, transcriptionModel, speechModel, voice } };
}

export function decodeVoiceServerProbe(value: unknown): VoiceServerProbe {
  if (!isVoiceServerProbe(value)) throw new Error("Invalid voice server test result.");
  if (!value.ok) return { ok: false, field: value.field, message: value.message };
  const { transcription, speech, other, voices } = value.models;
  return {
    ok: true,
    models: { transcription: [...transcription], speech: [...speech], other: [...other], voices: [...voices] },
  };
}

export function decodeExportResult(value: unknown): ExportResult {
  return { saved: requiredBoolean(decodeRecord(value, "export result"), "saved") };
}

export function decodePendingListing(value: unknown): string | null {
  return typeof value === "string" && isPluginSlug(value) ? value : null;
}

export function decodePendingAgentTemplate(value: unknown): string | null {
  return typeof value === "string" && isAgentTemplateId(value) ? value : null;
}

export function decodePendingEmailLink(value: unknown): EmailLink | null {
  if (!isDynamicRecord(value) || !isString(value.serverId) || !isString(value.accountId) || !isString(value.messageId))
    return null;
  return emailLinkFromParts(value.serverId, value.accountId, value.messageId);
}

export function decodePendingChatLink(value: unknown): ChatLink | null {
  if (!isDynamicRecord(value) || !isString(value.serverId) || !isString(value.agentId)) return null;
  if (value.threadId !== null && !isString(value.threadId)) return null;
  return chatLinkFromParts(value.serverId, value.agentId, value.threadId);
}

export function decodePendingMarketplaceListing(value: unknown): MarketplaceListingLink | null {
  if (!isDynamicRecord(value) || !isString(value.id)) return null;
  if (value.kind === "agent" && isMarketplaceAgentId(value.id)) return { kind: "agent", id: value.id };
  if (value.kind === "skill" && isMarketplaceSkillSlug(value.id)) return { kind: "skill", id: value.id };
  return null;
}

export function decodePendingMcpInstall(value: unknown): McpInstallRequest | null {
  if (!isMcpInstallRequest(value)) return null;
  return value.status === "ready"
    ? { status: "ready", server: { name: value.server.name, url: value.server.url } }
    : { status: "refused", reason: value.reason, name: value.name };
}

export function decodeAgentImportSkill(value: unknown): string {
  if (!isString(value) || !value) throw new Error("Invalid export skill response.");
  return value;
}

export const decodeVoid = emptyDecoder("IPC returned unexpected data.");

export function decodeAccountConfirmed(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  throw new Error("Invalid account confirmation.");
}

export function decodeHumanCheckPassed(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  throw new Error("Invalid human check response.");
}

export function decodeFileWindowsWork(value: unknown): boolean {
  if (isBoolean(value)) return value;
  throw new Error("Invalid file window response.");
}

export const decodeHostedSiteList = parsedDecoder(parseHostedSiteList, "hosted site list response");
export const decodeGitHubConnectorStatus = parsedDecoder(parseGitHubConnectorStatus, "GitHub connector response");
export const decodeGitHubConnectorRepositories = parsedDecoder(
  parseGitHubConnectorRepositories,
  "GitHub repository list response",
);
export const decodeLinkAccountStatus = parsedDecoder(parseLinkAccountStatus, "Link account response");
export const decodeNearWalletStatus = parsedDecoder(parseNearWalletStatus, "NEAR wallet response");
export const decodeNearDepositAddress = parsedDecoder(parseNearDepositAddress, "NEAR deposit address response");
export const decodeOnePasswordConnectorStatus = parsedDecoder(
  parseOnePasswordConnectorStatus,
  "1Password connector response",
);
export const decodeBillingState = parsedDecoder(parseBillingState, "billing state response");
export const decodeBillingPaymentDue = parsedDecoder(parseBillingPaymentDue, "payment status response");
export const decodeBillingPlanChangePreview = parsedDecoder(parseBillingPlanChangePreview, "plan change response");
export const decodeBillingDetails = parsedDecoder(parseBillingDetails, "billing details response");
export const decodeAccountDeletionStatus = parsedDecoder(parseAccountDeletionStatus, "account deletion response");
export const decodeReferralState = parsedDecoder(parseReferralState, "referral state response");
export const decodeCreditsState = parsedDecoder(parseCreditsState, "credits state response");
export const decodeCreditRedeemResult = parsedDecoder(parseCreditRedeemResult, "credit redeem response");
export const decodeCreditActivity = parsedDecoder(parseCreditActivity, "credit activity response");
export const decodeCreditMediaCatalog = parsedDecoder(parseCreditMediaCatalog, "credit media catalog response");
export const decodeClientDirectOnly = guardedDecoder(
  (value: unknown): value is boolean | null => value === null || isBoolean(value),
  "direct connection setting",
);

export const decodeLicenseReminderClaim = guardedDecoder(isBoolean, "license reminder claim");
export const decodeLicenseState = parsedDecoder(parseLicenseState, "license state response");
export const decodeHostedServer = parsedDecoder(parseHostedServerSummary, "hosted server response");
export const decodeCustomServerCheckoutResult = parsedDecoder(
  parseCustomServerCheckoutResult,
  "custom server checkout response",
);
export const decodeServerClaim = parsedDecoder(parseServerClaim, "server claim response");

export function decodeHostedServerLatency(value: unknown): number | null {
  if (value === null || (isNumber(value) && Number.isSafeInteger(value) && value >= 1 && value <= 6000)) return value;
  throw new Error("Invalid server latency.");
}

export const decodeHostedServerCatalog = parsedDecoder(parseHostedServerCatalog, "hosted server plans response");
export const decodeHostedServerList = parsedDecoder(parseHostedServerList, "hosted server list response");
export const decodeCustomProviders = guardedListDecoder(isCustomProviderSummary, "custom provider list response");
export const decodeUnreadableCustomProviders = guardedListDecoder(
  isUnreadableCustomProvider,
  "unreadable custom provider list response",
);
export const decodeCustomProviderResult = guardedDecoder(isCustomProviderResult, "custom provider response");
export const decodeDetectedModelServers = guardedListDecoder(isDetectedModelServer, "model server list response");
export const decodeDetectedAcpAgents = guardedListDecoder(isDetectedAcpAgent, "agent list response");
export const decodeCustomAgents = guardedListDecoder(isCustomAgentSummary, "custom agent list response");
export const decodeCustomAgentResult = guardedDecoder(isCustomAgentResult, "custom agent response");

export function decodeCustomAgentUsage(value: unknown): CustomAgentUsage[] {
  if (!Array.isArray(value) || value.length > CUSTOM_AGENT_LIMITS.agents || !value.every(isCustomAgentUsage)) {
    throw new Error("Invalid custom agent usage response.");
  }
  return value;
}

export const decodeCustomAgentCheckResult = guardedDecoder(isCustomAgentCheckResult, "agent check response");
export const decodeDiscoverModelsResult = guardedDecoder(isDiscoverModelsResult, "model list response");
export const decodeProviderDetectionSettings = guardedDecoder(
  isProviderDetectionSettings,
  "detection settings response",
);
export const decodeRemoteDesktopSetupFromMain = guardedDecoder(
  isRemoteDesktopSetupStatus,
  "remote desktop setup response",
);
export const decodeRemoteDesktopTestFromMain = guardedDecoder(
  isRemoteDesktopTestStatus,
  "remote desktop test response",
);

export function decodeBitwardenConnectorStatus(value: unknown): BitwardenConnectorStatus {
  if (
    !value ||
    typeof value !== "object" ||
    !("connected" in value) ||
    !isBoolean(value.connected) ||
    !("connecting" in value) ||
    !isBoolean(value.connecting) ||
    !("serverUrl" in value) ||
    !(value.serverUrl === null || isString(value.serverUrl)) ||
    !("error" in value) ||
    !(value.error === null || isString(value.error))
  )
    throw new Error("Invalid Bitwarden connector response.");
  return { connected: value.connected, connecting: value.connecting, serverUrl: value.serverUrl, error: value.error };
}
