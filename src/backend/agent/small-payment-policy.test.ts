import { execFile, execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { type AgentSummary, DEFAULT_AGENT_DEFAULTS, DEFAULT_SMALL_PAYMENT_POLICY } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import { afterEach, describe, expect, it } from "vitest";
import { runCauseEffect } from "../effect-boundary";
import { developerInstructionParts } from "./developer-instructions";
import {
  convertToCnyWithBuffer,
  evaluateSmallPayment,
  evaluateSmallPaymentTurnNote,
  fetchPublicFxRates,
  isFxCacheFresh,
  isSmallPaymentPolicyConflictError,
  isSmallPaymentSessionEligible,
  isSmallPaymentTurnBlocked,
  maxForeignAmountForCnyLimit,
  SMALL_PAYMENT_FX_CACHE_FILE,
  SMALL_PAYMENT_POLICY_CHANGED_NOTE,
  SMALL_PAYMENT_POLICY_FILE,
  SMALL_PAYMENT_REVOKED_NOTE,
  SMALL_PAYMENT_TURN_BLOCKED_NOTE,
  type SmallPaymentFxCache,
  SmallPaymentPolicyStore,
  smallPaymentInstructionSection,
} from "./small-payment-policy";

const execFileAsync = promisify(execFile);
const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "openbot-small-pay-test-"));
  tempDirs.push(dir);
  return dir;
}

const NOW_MS = Date.parse("2026-12-23T12:00:00.000Z");

const SAMPLE_FX: SmallPaymentFxCache = {
  version: 1,
  base: "CNY",
  fetchedAt: "2026-12-23T10:00:00.000Z",
  source: "test-fx",
  cnyPerUnit: {
    USD: 7.25,
    EUR: 7.85,
    JPY: 0.048,
    HKD: 0.93,
  },
};

const TEST_AGENT: AgentSummary = {
  id: "agent-test-buyer",
  name: "Buyer",
  title: "Shopping Helper",
  description: "Test agent",
  notifications: true,
  provider: "claude",
  model: "claude-sonnet-4-5",
  reasoningEffort: "medium",
  access: "workspace",
  workspacePath: "/tmp/buyer-workspace",
  threadId: "thread-main",
  preview: "",
  updatedAt: "2026-12-23T00:00:00.000Z",
  avatarSeed: "buyer",
  avatarHue: 185,
  avatarUrl: null,
};

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe("SmallPaymentPolicy defaults, store, FX cache, and guardrails", () => {
  it("enforces strict safe defaults with zero hardcoded agent IDs", () => {
    expect(DEFAULT_SMALL_PAYMENT_POLICY).toEqual({
      enabled: false,
      maxSingleCny: 200,
      allowForeignCurrency: true,
      fxBufferPct: 3,
      maxPriceIncreasePct: null,
      directUserChatOnly: true,
      blockAutoRenew: true,
      allowedAgentIds: [],
      revision: 0,
    });
  });

  it("persists atomically with 0600 permissions, increments revision, enforces optimistic concurrency, and fails closed on corrupt or symlinked files", async () => {
    const dir = makeTempDir();
    const policyPath = join(dir, SMALL_PAYMENT_POLICY_FILE);
    const fxCachePath = join(dir, SMALL_PAYMENT_FX_CACHE_FILE);
    const store = new SmallPaymentPolicyStore({ policyPath, fxCachePath });

    await Effect.runPromise(store.load());
    expect(store.get()).toEqual(DEFAULT_SMALL_PAYMENT_POLICY);

    let changedCount = 0;
    store.onChange(() => {
      changedCount += 1;
    });

    const saved = await runCauseEffect(
      store.update({
        enabled: true,
        maxSingleCny: 250,
        maxPriceIncreasePct: 15,
        allowedAgentIds: ["agent-alpha"],
        expectedRevision: 0,
      }),
    );
    expect(saved.enabled).toBe(true);
    expect(saved.maxSingleCny).toBe(250);
    expect(saved.maxPriceIncreasePct).toBe(15);
    expect(saved.allowedAgentIds).toEqual(["agent-alpha"]);
    expect(saved.revision).toBe(1);
    expect(changedCount).toBe(1);
    expect(statSync(policyPath).mode & 0o777).toBe(0o600);

    // Atomic inside-lock allowlist mutation
    const added = await runCauseEffect(store.update({ addAllowedAgentIds: ["agent-beta"], expectedRevision: 1 }));
    expect(added.allowedAgentIds).toEqual(["agent-alpha", "agent-beta"]);
    expect(added.revision).toBe(2);

    const removed = await runCauseEffect(store.update({ removeAllowedAgentIds: ["agent-alpha"], expectedRevision: 2 }));
    expect(removed.allowedAgentIds).toEqual(["agent-beta"]);
    expect(removed.revision).toBe(3);

    // Stale revision write is rejected so concurrent revocation cannot be overwritten
    let conflictError: unknown = null;
    try {
      await runCauseEffect(store.update({ maxSingleCny: 300, expectedRevision: 1 }));
    } catch (err) {
      conflictError = err;
    }
    expect(isSmallPaymentPolicyConflictError(conflictError)).toBe(true);
    expect(store.get().maxSingleCny).toBe(250);
    expect(store.get().allowedAgentIds).toEqual(["agent-beta"]);

    const beforeFp = store.runtimeSnapshot(NOW_MS).fingerprint;

    // External modification hot-reloads via single O_NOFOLLOW FD
    writeFileSync(
      policyPath,
      `${JSON.stringify({ version: 1, ...removed, maxSingleCny: 180, allowedAgentIds: ["agent-gamma"], revision: 4 })}\n`,
      { mode: 0o600 },
    );
    const reloaded = store.get();
    expect(reloaded.maxSingleCny).toBe(180);
    expect(reloaded.allowedAgentIds).toEqual(["agent-gamma"]);
    expect(reloaded.revision).toBe(4);
    expect(store.runtimeSnapshot(NOW_MS).fingerprint).not.toBe(beforeFp);

    // Corrupt file fails closed to disabled / empty allowlist
    writeFileSync(policyPath, "{not valid json", { mode: 0o600 });
    expect(store.get().enabled).toBe(false);
    expect(store.get().allowedAgentIds).toEqual([]);

    // Symlink target fails closed on read and refuses write
    const realFile = join(dir, "real.json");
    writeFileSync(
      realFile,
      JSON.stringify({ version: 1, ...DEFAULT_SMALL_PAYMENT_POLICY, enabled: true, allowedAgentIds: ["agent-x"] }),
    );
    const symPath = join(dir, "sym-policy.json");
    symlinkSync(realFile, symPath);
    const symStore = new SmallPaymentPolicyStore({ policyPath: symPath, fxCachePath });
    expect(symStore.get().enabled).toBe(false);
    await expect(runCauseEffect(symStore.update({ enabled: true }))).rejects.toThrow(/symlink/i);
  });

  it("enforces strict FX cache clock boundaries (rejects any future timestamp and expired caches)", () => {
    const exactNow: SmallPaymentFxCache = { ...SAMPLE_FX, fetchedAt: new Date(NOW_MS).toISOString() };
    const oneMsFuture: SmallPaymentFxCache = { ...SAMPLE_FX, fetchedAt: new Date(NOW_MS + 1).toISOString() };
    const oneMinFuture: SmallPaymentFxCache = { ...SAMPLE_FX, fetchedAt: new Date(NOW_MS + 60_000).toISOString() };
    const exactTtl: SmallPaymentFxCache = {
      ...SAMPLE_FX,
      fetchedAt: new Date(NOW_MS - 24 * 60 * 60 * 1000).toISOString(),
    };
    const expiredByOneMs: SmallPaymentFxCache = {
      ...SAMPLE_FX,
      fetchedAt: new Date(NOW_MS - 24 * 60 * 60 * 1000 - 1).toISOString(),
    };

    expect(isFxCacheFresh(exactNow, NOW_MS)).toBe(true);
    expect(isFxCacheFresh(oneMsFuture, NOW_MS)).toBe(false);
    expect(isFxCacheFresh(oneMinFuture, NOW_MS)).toBe(false);
    expect(isFxCacheFresh(exactTtl, NOW_MS)).toBe(true);
    expect(isFxCacheFresh(expiredByOneMs, NOW_MS)).toBe(false);
    expect(convertToCnyWithBuffer(10, "USD", oneMsFuture, 3, NOW_MS)).toBeNull();
  });

  it("converts foreign currencies with 24h TTL + 3% conservative buffer and compares unrounded values", () => {
    // CNY has no FX buffer
    expect(convertToCnyWithBuffer(200, "CNY", null, 3, NOW_MS)).toMatchObject({
      effectiveCny: 200,
      exactEffectiveCny: 200,
      fxRateCnyPerUnit: 1,
    });
    expect(convertToCnyWithBuffer(199.5, "rmb", null, 3, NOW_MS)).toMatchObject({
      effectiveCny: 199.5,
      exactEffectiveCny: 199.5,
      fxRateCnyPerUnit: 1,
    });

    // USD: 1 USD = 7.25 CNY, +3% buffer => 7.4675 CNY/USD => max USD for 200 CNY = 26.78
    const maxUsd = maxForeignAmountForCnyLimit(200, "USD", SAMPLE_FX, 3, NOW_MS);
    expect(maxUsd).toBe(26.78);
    expect(convertToCnyWithBuffer(26.78, "USD", SAMPLE_FX, 3, NOW_MS)?.exactEffectiveCny).toBeLessThanOrEqual(200);
    expect(convertToCnyWithBuffer(26.79, "USD", SAMPLE_FX, 3, NOW_MS)?.exactEffectiveCny).toBeGreaterThan(200);

    // Exact unrounded rounding-boundary check: JPY at 0.045 + 3% => cap is 4314, 4315 = 200.00025 CNY (> 200!)
    const boundaryFx: SmallPaymentFxCache = {
      ...SAMPLE_FX,
      cnyPerUnit: { JPY: 0.045 },
    };
    expect(maxForeignAmountForCnyLimit(200, "JPY", boundaryFx, 3, NOW_MS)).toBe(4314);
    const policy = {
      ...DEFAULT_SMALL_PAYMENT_POLICY,
      enabled: true,
      maxSingleCny: 200,
      allowForeignCurrency: true,
      fxBufferPct: 3,
      maxPriceIncreasePct: 10,
      directUserChatOnly: true,
      blockAutoRenew: true,
      allowedAgentIds: ["agent-test-buyer"],
    };

    expect(
      evaluateSmallPayment(policy, boundaryFx, {
        agentId: "agent-test-buyer",
        amount: 4314,
        currency: "JPY",
        expectedAmount: 4314,
        directUserChat: true,
        autoRenew: false,
        nowMs: NOW_MS,
      }),
    ).toMatchObject({ allowed: true, reason: "allowed" });

    // 4315 JPY rounds to display 200.00 CNY, but exact 200.00025 > 200 MUST be rejected!
    const jpyOver = evaluateSmallPayment(policy, boundaryFx, {
      agentId: "agent-test-buyer",
      amount: 4315,
      currency: "JPY",
      expectedAmount: 4315,
      directUserChat: true,
      autoRenew: false,
      nowMs: NOW_MS,
    });
    expect(jpyOver.allowed).toBe(false);
    expect(jpyOver.reason).toBe("exceeds_limit");
    expect(jpyOver.effectiveCny).toBe(200); // rounded for display only

    // CNY 200.001 rounds to 200.00 for display, but exact 200.001 > 200 MUST be rejected!
    expect(
      evaluateSmallPayment(policy, boundaryFx, {
        agentId: "agent-test-buyer",
        amount: 200.001,
        currency: "CNY",
        expectedAmount: 200,
        directUserChat: true,
        autoRenew: false,
        nowMs: NOW_MS,
      }),
    ).toMatchObject({ allowed: false, reason: "exceeds_limit", effectiveCny: 200 });

    // Price increase 10.004% rounds to 10.00% for display, but exact > 10% MUST be rejected!
    expect(
      evaluateSmallPayment({ ...policy, maxSingleCny: 5000 }, boundaryFx, {
        agentId: "agent-test-buyer",
        amount: 1100.04,
        currency: "CNY",
        expectedAmount: 1000,
        directUserChat: true,
        autoRenew: false,
        nowMs: NOW_MS,
      }),
    ).toMatchObject({ allowed: false, reason: "exceeds_price_increase", priceIncreasePct: 10 });
  });

  it("fails closed when required check evidence (directUserChat, autoRenew, expectedAmount) is missing", () => {
    const policy = {
      ...DEFAULT_SMALL_PAYMENT_POLICY,
      enabled: true,
      maxSingleCny: 200,
      allowForeignCurrency: true,
      fxBufferPct: 3,
      maxPriceIncreasePct: 20,
      directUserChatOnly: true,
      blockAutoRenew: true,
      allowedAgentIds: ["agent-test-buyer"],
    };

    // Missing directUserChat
    expect(
      evaluateSmallPayment(policy, SAMPLE_FX, {
        agentId: "agent-test-buyer",
        amount: 100,
        currency: "CNY",
        expectedAmount: 100,
        autoRenew: false,
        nowMs: NOW_MS,
      }),
    ).toMatchObject({ allowed: false, reason: "missing_direct_user_chat" });

    // Missing autoRenew
    expect(
      evaluateSmallPayment(policy, SAMPLE_FX, {
        agentId: "agent-test-buyer",
        amount: 100,
        currency: "CNY",
        expectedAmount: 100,
        directUserChat: true,
        nowMs: NOW_MS,
      }),
    ).toMatchObject({ allowed: false, reason: "missing_auto_renew_check" });

    // Missing expectedAmount while maxPriceIncreasePct is enabled
    expect(
      evaluateSmallPayment(policy, SAMPLE_FX, {
        agentId: "agent-test-buyer",
        amount: 100,
        currency: "CNY",
        directUserChat: true,
        autoRenew: false,
        nowMs: NOW_MS,
      }),
    ).toMatchObject({ allowed: false, reason: "missing_expected_amount" });

    // All evidence present -> allowed
    expect(
      evaluateSmallPayment(policy, SAMPLE_FX, {
        agentId: "agent-test-buyer",
        amount: 200,
        currency: "CNY",
        expectedAmount: 180,
        directUserChat: true,
        autoRenew: false,
        nowMs: NOW_MS,
      }),
    ).toMatchObject({ allowed: true, reason: "allowed", effectiveCny: 200 });

    // Explicit denials still return exact reasons
    expect(
      evaluateSmallPayment(policy, SAMPLE_FX, {
        agentId: "agent-other",
        amount: 10,
        currency: "CNY",
        expectedAmount: 10,
        directUserChat: true,
        autoRenew: false,
        nowMs: NOW_MS,
      }),
    ).toMatchObject({ allowed: false, reason: "agent_not_allowed" });

    expect(
      evaluateSmallPayment(policy, SAMPLE_FX, {
        agentId: "agent-test-buyer",
        amount: 10,
        currency: "CNY",
        expectedAmount: 10,
        directUserChat: false,
        autoRenew: false,
        nowMs: NOW_MS,
      }),
    ).toMatchObject({ allowed: false, reason: "non_direct_user_chat" });

    expect(
      evaluateSmallPayment(policy, SAMPLE_FX, {
        agentId: "agent-test-buyer",
        amount: 15,
        currency: "CNY",
        expectedAmount: 15,
        directUserChat: true,
        autoRenew: true,
        nowMs: NOW_MS,
      }),
    ).toMatchObject({ allowed: false, reason: "auto_renew_blocked" });

    expect(
      evaluateSmallPayment(policy, SAMPLE_FX, {
        agentId: "agent-test-buyer",
        amount: 121,
        currency: "CNY",
        expectedAmount: 100,
        directUserChat: true,
        autoRenew: false,
        nowMs: NOW_MS,
      }),
    ).toMatchObject({ allowed: false, reason: "exceeds_price_increase", priceIncreasePct: 21 });

    // Stale FX fails closed for USD while CNY still allowed
    const staleNow = Date.parse("2026-12-25T12:00:00.000Z");
    expect(
      evaluateSmallPayment(policy, SAMPLE_FX, {
        agentId: "agent-test-buyer",
        amount: 10,
        currency: "USD",
        expectedAmount: 10,
        directUserChat: true,
        autoRenew: false,
        nowMs: staleNow,
      }),
    ).toMatchObject({ allowed: false, reason: "fx_rate_unavailable" });
    expect(
      evaluateSmallPayment(policy, SAMPLE_FX, {
        agentId: "agent-test-buyer",
        amount: 50,
        currency: "CNY",
        expectedAmount: 50,
        directUserChat: true,
        autoRenew: false,
        nowMs: staleNow,
      }),
    ).toMatchObject({ allowed: true, reason: "allowed" });
  });

  it("gates prompt injection and turns strictly by trusted owner, mixed batches, steers, and revocation", () => {
    const policy = {
      ...DEFAULT_SMALL_PAYMENT_POLICY,
      enabled: true,
      allowedAgentIds: [TEST_AGENT.id],
    };

    expect(
      isSmallPaymentSessionEligible(policy, {
        agentId: TEST_AGENT.id,
        isRoutineThread: false,
        isChannelThread: false,
        isSideThread: false,
      }),
    ).toBe(true);
    expect(
      isSmallPaymentSessionEligible(policy, {
        agentId: TEST_AGENT.id,
        isRoutineThread: true,
        isChannelThread: false,
        isSideThread: false,
      }),
    ).toBe(false);
    expect(
      isSmallPaymentSessionEligible(policy, {
        agentId: TEST_AGENT.id,
        isRoutineThread: false,
        isChannelThread: true,
        isSideThread: false,
      }),
    ).toBe(false);
    expect(
      isSmallPaymentSessionEligible(policy, {
        agentId: TEST_AGENT.id,
        isRoutineThread: false,
        isChannelThread: false,
        isSideThread: false,
        transientRoutine: true,
      }),
    ).toBe(false);

    const ownerDelivery = {
      senderKind: "user",
      trustedOwner: true,
      externalChat: false,
      channelId: null,
    };
    const memberDelivery = {
      senderKind: "user",
      trustedOwner: false,
      externalChat: false,
      channelId: null,
    };
    const teammateDelivery = {
      senderKind: "agent",
      trustedOwner: false,
      externalChat: false,
      channelId: null,
    };

    // Pure trusted-owner direct 1-on-1 turn -> allowed (null note)
    expect(
      evaluateSmallPaymentTurnNote(policy, {
        agentId: TEST_AGENT.id,
        deliveries: [ownerDelivery],
        sessionHadSmallPaymentPolicy: true,
      }),
    ).toBeNull();

    // Non-owner member or unverified sender -> BLOCKED
    expect(
      isSmallPaymentTurnBlocked(policy, {
        agentId: TEST_AGENT.id,
        deliveries: [memberDelivery],
      }),
    ).toBe(true);

    // Non-owner member is STILL blocked even if directUserChatOnly is turned off
    expect(
      isSmallPaymentTurnBlocked(
        { ...policy, directUserChatOnly: false },
        {
          agentId: TEST_AGENT.id,
          deliveries: [memberDelivery],
        },
      ),
    ).toBe(true);

    // Mixed batch (owner + teammate or owner + member) -> ENTIRE turn BLOCKED
    expect(
      evaluateSmallPaymentTurnNote(policy, {
        agentId: TEST_AGENT.id,
        deliveries: [ownerDelivery, teammateDelivery],
      }),
    ).toBe(SMALL_PAYMENT_TURN_BLOCKED_NOTE);
    expect(
      evaluateSmallPaymentTurnNote(policy, {
        agentId: TEST_AGENT.id,
        deliveries: [ownerDelivery, memberDelivery],
      }),
    ).toBe(SMALL_PAYMENT_TURN_BLOCKED_NOTE);

    // External chat, reminder, live voice -> BLOCKED
    expect(
      isSmallPaymentTurnBlocked(policy, {
        agentId: TEST_AGENT.id,
        deliveries: [{ ...ownerDelivery, externalChat: true }],
      }),
    ).toBe(true);
    expect(
      isSmallPaymentTurnBlocked(policy, {
        agentId: TEST_AGENT.id,
        deliveries: [{ ...ownerDelivery, isReminder: true }],
      }),
    ).toBe(true);
    expect(
      isSmallPaymentTurnBlocked(policy, {
        agentId: TEST_AGENT.id,
        deliveries: [{ ...ownerDelivery, isLiveVoice: true }],
      }),
    ).toBe(true);

    // Pre-execution revocation check: session previously had policy, now revoked or disabled -> REVOKED note!
    expect(
      evaluateSmallPaymentTurnNote(
        { ...policy, enabled: false },
        {
          agentId: TEST_AGENT.id,
          deliveries: [ownerDelivery],
          sessionHadSmallPaymentPolicy: true,
        },
      ),
    ).toBe(SMALL_PAYMENT_REVOKED_NOTE);
    expect(
      evaluateSmallPaymentTurnNote(
        { ...policy, allowedAgentIds: [] },
        {
          agentId: TEST_AGENT.id,
          deliveries: [ownerDelivery],
          sessionHadSmallPaymentPolicy: true,
        },
      ),
    ).toBe(SMALL_PAYMENT_REVOKED_NOTE);

    // Policy/FX drift during active session (e.g. cap lowered ¥200 -> ¥1, FX disabled, FX rates changed, or unknown fingerprint)
    const fp200FxOn = JSON.stringify({ policy, fx: SAMPLE_FX });
    const fp1FxOn = JSON.stringify({ policy: { ...policy, maxSingleCny: 1 }, fx: SAMPLE_FX });
    const fp200FxOff = JSON.stringify({ policy: { ...policy, allowForeignCurrency: false }, fx: SAMPLE_FX });
    const fp200FxRateChanged = JSON.stringify({
      policy,
      fx: { ...SAMPLE_FX, cnyPerUnit: { ...SAMPLE_FX.cnyPerUnit, USD: 7.5 } },
    });

    // Matching fingerprint + trusted owner -> allowed
    expect(
      evaluateSmallPaymentTurnNote(policy, {
        agentId: TEST_AGENT.id,
        deliveries: [ownerDelivery],
        sessionHadSmallPaymentPolicy: true,
        sessionPolicyFingerprint: fp200FxOn,
        currentPolicyFingerprint: fp200FxOn,
      }),
    ).toBeNull();

    // Lowered limit ¥200 -> ¥1 on active session -> restores manual confirmation!
    expect(
      evaluateSmallPaymentTurnNote(
        { ...policy, maxSingleCny: 1 },
        {
          agentId: TEST_AGENT.id,
          deliveries: [ownerDelivery],
          sessionHadSmallPaymentPolicy: true,
          sessionPolicyFingerprint: fp200FxOn,
          currentPolicyFingerprint: fp1FxOn,
        },
      ),
    ).toBe(SMALL_PAYMENT_POLICY_CHANGED_NOTE);

    // Disabled foreign currency on active session -> restores manual confirmation!
    expect(
      evaluateSmallPaymentTurnNote(
        { ...policy, allowForeignCurrency: false },
        {
          agentId: TEST_AGENT.id,
          deliveries: [ownerDelivery],
          sessionHadSmallPaymentPolicy: true,
          sessionPolicyFingerprint: fp200FxOn,
          currentPolicyFingerprint: fp200FxOff,
        },
      ),
    ).toBe(SMALL_PAYMENT_POLICY_CHANGED_NOTE);

    // FX rate changed on active session -> restores manual confirmation!
    expect(
      evaluateSmallPaymentTurnNote(policy, {
        agentId: TEST_AGENT.id,
        deliveries: [ownerDelivery],
        sessionHadSmallPaymentPolicy: true,
        sessionPolicyFingerprint: fp200FxOn,
        currentPolicyFingerprint: fp200FxRateChanged,
      }),
    ).toBe(SMALL_PAYMENT_POLICY_CHANGED_NOTE);

    // Unknown/untracked session fingerprint -> fail closed!
    expect(
      evaluateSmallPaymentTurnNote(policy, {
        agentId: TEST_AGENT.id,
        deliveries: [ownerDelivery],
        sessionHadSmallPaymentPolicy: true,
        sessionPolicyFingerprint: null,
        currentPolicyFingerprint: fp200FxOn,
      }),
    ).toBe(SMALL_PAYMENT_POLICY_CHANGED_NOTE);

    // Channel steer when directUserChatOnly is false:
    const relaxedPolicy = { ...policy, directUserChatOnly: false };
    const fpRelaxed = JSON.stringify({ policy: relaxedPolicy, fx: SAMPLE_FX });
    const channelOwnerDelivery = { ...ownerDelivery, channelId: "chan-1" };
    // Trusted owner in channel with matching fingerprint -> allowed
    expect(
      evaluateSmallPaymentTurnNote(relaxedPolicy, {
        agentId: TEST_AGENT.id,
        deliveries: [channelOwnerDelivery],
        isSideThread: true,
        sessionHadSmallPaymentPolicy: true,
        sessionPolicyFingerprint: fpRelaxed,
        currentPolicyFingerprint: fpRelaxed,
      }),
    ).toBeNull();
    // Channel steer after revocation -> REVOKED note!
    expect(
      evaluateSmallPaymentTurnNote(
        { ...relaxedPolicy, enabled: false },
        {
          agentId: TEST_AGENT.id,
          deliveries: [channelOwnerDelivery],
          isSideThread: true,
          sessionHadSmallPaymentPolicy: true,
          sessionPolicyFingerprint: fpRelaxed,
          currentPolicyFingerprint: JSON.stringify({ policy: { ...relaxedPolicy, enabled: false }, fx: SAMPLE_FX }),
        },
      ),
    ).toBe(SMALL_PAYMENT_REVOKED_NOTE);
    // Channel steer from teammate/agent or unknown identity even when directUserChatOnly is false -> BLOCKED!
    expect(
      evaluateSmallPaymentTurnNote(relaxedPolicy, {
        agentId: TEST_AGENT.id,
        deliveries: [{ senderKind: "agent", trustedOwner: false, externalChat: false, channelId: "chan-1" }],
        isSideThread: true,
        sessionHadSmallPaymentPolicy: true,
        sessionPolicyFingerprint: fpRelaxed,
        currentPolicyFingerprint: fpRelaxed,
      }),
    ).toBe(SMALL_PAYMENT_TURN_BLOCKED_NOTE);
    expect(
      evaluateSmallPaymentTurnNote(relaxedPolicy, {
        agentId: TEST_AGENT.id,
        deliveries: [{ senderKind: "unknown", trustedOwner: false, externalChat: false, channelId: "chan-1" }],
        isSideThread: true,
        sessionHadSmallPaymentPolicy: true,
        sessionPolicyFingerprint: fpRelaxed,
        currentPolicyFingerprint: fpRelaxed,
      }),
    ).toBe(SMALL_PAYMENT_TURN_BLOCKED_NOTE);

    // Developer instructions omit block completely when not passed
    const baseline = developerInstructionParts(TEST_AGENT, "/tmp/shared", [], "/tmp/auto", DEFAULT_AGENT_DEFAULTS, {});
    expect(baseline.instructions).not.toContain("<small_payment_auto_approve_policy>");
    expect(baseline.instructions).toContain(
      "Before a payment, read back the item, price, and total and get confirmation.",
    );

    // Developer instructions include block + FX caps + live pre-payment verification paths when passed
    const section = smallPaymentInstructionSection(policy, SAMPLE_FX, NOW_MS, {
      policyPath: "/tmp/openbot/small-payment-policy.json",
      fxCachePath: "/tmp/openbot/small-payment-fx-cache.json",
    });
    const active = developerInstructionParts(TEST_AGENT, "/tmp/shared", [], "/tmp/auto", DEFAULT_AGENT_DEFAULTS, {
      smallPaymentInstruction: section,
    });
    expect(active.instructions).toContain("<small_payment_auto_approve_policy>");
    expect(active.instructions).toContain("USD <= 26.78");
    expect(active.instructions).toContain("/tmp/openbot/small-payment-policy.json");
    expect(active.instructions).toContain("FAIL CLOSED");
    expect(active.instructions).toContain("unless an active <small_payment_auto_approve_policy> below applies");
  });

  it("fetches and inverts CNY-base public FX payload cleanly", async () => {
    const fakeFetch = async () =>
      new Response(
        JSON.stringify({
          result: "success",
          rates: { USD: 0.137931, EUR: 0.127389, JPY: 20.833333 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );

    const fx = await fetchPublicFxRates(fakeFetch, NOW_MS);
    expect(fx.base).toBe("CNY");
    expect(fx.source).toBe("open.er-api.com");
    expect(fx.cnyPerUnit.USD).toBeCloseTo(7.25, 2);
    expect(fx.cnyPerUnit.JPY).toBeCloseTo(0.048, 3);
  });

  it("serializes cross-process CLI + store writes cleanly and enforces fail-closed CLI check", async () => {
    const dir = makeTempDir();
    const policyPath = join(dir, SMALL_PAYMENT_POLICY_FILE);
    const fxPath = join(dir, SMALL_PAYMENT_FX_CACHE_FILE);
    writeFileSync(fxPath, `${JSON.stringify({ ...SAMPLE_FX, fetchedAt: new Date().toISOString() })}\n`, {
      mode: 0o600,
    });

    const cliPath = resolve("scripts/small-payment-policy-cli.ts");
    const store = new SmallPaymentPolicyStore({ policyPath, fxCachePath: fxPath });
    await Effect.runPromise(store.load());

    const initial = JSON.parse(execFileSync("bun", [cliPath, "--file", policyPath, "get"], { encoding: "utf8" }));
    expect(initial.policy.enabled).toBe(false);
    expect(initial.policy.allowedAgentIds).toEqual([]);
    expect(initial.policy.revision).toBe(0);

    const updated = JSON.parse(
      execFileSync(
        "bun",
        [
          cliPath,
          "--file",
          policyPath,
          "set",
          "--enabled",
          "true",
          "--max-cny",
          "200",
          "--max-price-increase-pct",
          "15",
          "--add-agent",
          "agent-cli-1",
          "--expected-revision",
          "0",
        ],
        { encoding: "utf8" },
      ),
    );
    expect(updated.policy.enabled).toBe(true);
    expect(updated.policy.allowedAgentIds).toEqual(["agent-cli-1"]);
    expect(updated.policy.revision).toBe(1);
    expect(statSync(policyPath).mode & 0o777).toBe(0o600);

    // Concurrent cross-process mutations: store adds agent-ui-1 while two CLIs add agent-cli-2 and change maxSingleCny
    await Promise.all([
      runCauseEffect(store.update({ addAllowedAgentIds: ["agent-ui-1"] })),
      execFileAsync("bun", [cliPath, "--file", policyPath, "set", "--add-agent", "agent-cli-2"]),
      execFileAsync("bun", [cliPath, "--file", policyPath, "set", "--max-cny", "220"]),
    ]);
    const afterConcurrent = store.get();
    expect(afterConcurrent.revision).toBe(4);
    expect(afterConcurrent.maxSingleCny).toBe(220);
    expect(new Set(afterConcurrent.allowedAgentIds)).toEqual(new Set(["agent-cli-1", "agent-ui-1", "agent-cli-2"]));

    // Stale expected-revision via CLI exits with code 3
    let conflictExit = 0;
    try {
      execFileSync("bun", [cliPath, "--file", policyPath, "set", "--max-cny", "100", "--expected-revision", "1"], {
        encoding: "utf8",
      });
    } catch (error) {
      if (error && typeof error === "object" && "status" in error && typeof error.status === "number") {
        conflictExit = error.status;
      }
    }
    expect(conflictExit).toBe(3);

    // CLI check WITHOUT required context flags fails closed (exit 2)
    let missingCtxExit = 0;
    let missingCtxOut = "";
    try {
      execFileSync(
        "bun",
        [cliPath, "--file", policyPath, "check", "--agent", "agent-cli-1", "--amount", "20", "--currency", "USD"],
        { encoding: "utf8" },
      );
    } catch (error) {
      if (error && typeof error === "object" && "status" in error && typeof error.status === "number") {
        missingCtxExit = error.status;
      }
      if (error && typeof error === "object" && "stdout" in error && typeof error.stdout === "string") {
        missingCtxOut = error.stdout;
      }
    }
    expect(missingCtxExit).toBe(2);
    expect(JSON.parse(missingCtxOut)).toMatchObject({ allowed: false, reason: "missing_direct_user_chat" });

    // CLI check WITH complete context passes
    const checkOk = JSON.parse(
      execFileSync(
        "bun",
        [
          cliPath,
          "--file",
          policyPath,
          "check",
          "--agent",
          "agent-cli-1",
          "--amount",
          "20",
          "--currency",
          "USD",
          "--expected-amount",
          "20",
          "--direct-user-chat",
          "true",
          "--auto-renew",
          "false",
        ],
        { encoding: "utf8" },
      ),
    );
    expect(checkOk.allowed).toBe(true);
  });

  it("never preempts a lock held by a live process even when aged > 30s, and reclaims only confirmed dead-PID locks", async () => {
    const dir = makeTempDir();
    const policyPath = join(dir, SMALL_PAYMENT_POLICY_FILE);
    const fxPath = join(dir, SMALL_PAYMENT_FX_CACHE_FILE);
    const lockPath = `${policyPath}.lock`;
    const store = new SmallPaymentPolicyStore({ policyPath, fxCachePath: fxPath, lockTimeoutMs: 120 });

    // 1. Live PID lock aged 60 seconds (> old 30s threshold): MUST NOT be stolen!
    const liveLockPayload = `${JSON.stringify({ pid: process.pid, token: "live-holder", createdAt: Date.now() - 60_000 })}\n`;
    writeFileSync(lockPath, liveLockPayload, { mode: 0o600 });
    const oldTime = new Date(Date.now() - 60_000);
    utimesSync(lockPath, oldTime, oldTime);

    await expect(runCauseEffect(store.update({ enabled: true }))).rejects.toThrow(
      /Timed out waiting for cross-process lock/i,
    );
    // Live lock file was NOT deleted or overwritten
    expect(readFileSync(lockPath, "utf8")).toBe(liveLockPayload);

    // 2. Unparseable/corrupt lock aged 60 seconds (no verified dead owner): MUST NOT be stolen!
    writeFileSync(lockPath, "not-json", { mode: 0o600 });
    utimesSync(lockPath, oldTime, oldTime);
    await expect(runCauseEffect(store.update({ enabled: true }))).rejects.toThrow(
      /Timed out waiting for cross-process lock/i,
    );
    expect(readFileSync(lockPath, "utf8")).toBe("not-json");

    // 3. Confirmed dead PID lock (real child process that already exited): MUST be reclaimed cleanly!
    const child = spawnSync(process.execPath, ["-e", "process.exit(0)"]);
    if (typeof child.pid !== "number") throw new Error("Expected child pid from exited subprocess");
    const deadPid = child.pid;
    writeFileSync(
      lockPath,
      `${JSON.stringify({ pid: deadPid, token: "dead-holder", createdAt: Date.now() - 1_000 })}\n`,
      { mode: 0o600 },
    );

    const saved = await runCauseEffect(store.update({ enabled: true, maxSingleCny: 150 }));
    expect(saved.enabled).toBe(true);
    expect(saved.maxSingleCny).toBe(150);

    // 4. FX rate change with same fetchedAt still changes runtimeSnapshot fingerprint
    writeFileSync(fxPath, `${JSON.stringify({ ...SAMPLE_FX, fetchedAt: new Date(NOW_MS).toISOString() })}\n`, {
      mode: 0o600,
    });
    const fpBefore = store.runtimeSnapshot(NOW_MS).fingerprint;
    writeFileSync(
      fxPath,
      `${JSON.stringify({
        ...SAMPLE_FX,
        fetchedAt: new Date(NOW_MS).toISOString(),
        cnyPerUnit: { ...SAMPLE_FX.cnyPerUnit, USD: 7.99 },
      })}\n`,
      { mode: 0o600 },
    );
    const fpAfter = store.runtimeSnapshot(NOW_MS).fingerprint;
    expect(fpAfter).not.toBe(fpBefore);

    // 5. End-to-end live runtimeSnapshot drift detection (¥200 -> ¥1, FX disable, FX expiry)
    await runCauseEffect(
      store.update({
        enabled: true,
        maxSingleCny: 200,
        allowForeignCurrency: true,
        allowedAgentIds: [TEST_AGENT.id],
      }),
    );
    const initialSnap = store.runtimeSnapshot(NOW_MS);
    const ownerDirect = { senderKind: "user", trustedOwner: true, externalChat: false, channelId: null };
    expect(
      evaluateSmallPaymentTurnNote(initialSnap.policy, {
        agentId: TEST_AGENT.id,
        deliveries: [ownerDirect],
        sessionHadSmallPaymentPolicy: true,
        sessionPolicyFingerprint: initialSnap.fingerprint,
        currentPolicyFingerprint: initialSnap.fingerprint,
      }),
    ).toBeNull();

    // Lower cap ¥200 -> ¥1 while session still holds initialSnap.fingerprint
    await runCauseEffect(store.update({ maxSingleCny: 1 }));
    const loweredSnap = store.runtimeSnapshot(NOW_MS);
    expect(loweredSnap.fingerprint).not.toBe(initialSnap.fingerprint);
    expect(
      evaluateSmallPaymentTurnNote(loweredSnap.policy, {
        agentId: TEST_AGENT.id,
        deliveries: [ownerDirect],
        sessionHadSmallPaymentPolicy: true,
        sessionPolicyFingerprint: initialSnap.fingerprint,
        currentPolicyFingerprint: loweredSnap.fingerprint,
      }),
    ).toBe(SMALL_PAYMENT_POLICY_CHANGED_NOTE);

    // FX cache expires (24h + 1ms later) while policy itself is unchanged
    const expiredSnap = store.runtimeSnapshot(NOW_MS + 24 * 60 * 60 * 1000 + 1);
    expect(expiredSnap.fxCache).toBeNull();
    expect(expiredSnap.fingerprint).not.toBe(loweredSnap.fingerprint);
    expect(
      evaluateSmallPaymentTurnNote(expiredSnap.policy, {
        agentId: TEST_AGENT.id,
        deliveries: [ownerDirect],
        sessionHadSmallPaymentPolicy: true,
        sessionPolicyFingerprint: loweredSnap.fingerprint,
        currentPolicyFingerprint: expiredSnap.fingerprint,
      }),
    ).toBe(SMALL_PAYMENT_POLICY_CHANGED_NOTE);
  });
});
