#!/usr/bin/env bun
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { SmallPaymentPolicyUpdate } from "@openbot/contracts/ipc";
import { Effect } from "effect";
import {
  evaluateSmallPayment,
  isFxCacheFresh,
  isSmallPaymentPolicyConflictError,
  maxForeignAmountForCnyLimit,
  SMALL_PAYMENT_FX_CACHE_FILE,
  SMALL_PAYMENT_POLICY_FILE,
  SmallPaymentPolicyStore,
  TRACKED_FX_CURRENCIES,
} from "../src/backend/agent/small-payment-policy";
import { runCauseEffect } from "../src/backend/effect-boundary";

function defaultUserDataDir(): string {
  if (process.env.OPENBOT_USER_DATA?.trim()) return resolve(process.env.OPENBOT_USER_DATA.trim());
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", "OpenBot");
  if (process.platform === "win32") {
    return join(process.env.APPDATA || join(homedir(), "AppData", "Roaming"), "OpenBot");
  }
  return join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "OpenBot");
}

function parseBool(value: string, flag: string): boolean {
  const lowered = value.trim().toLowerCase();
  if (lowered === "true" || lowered === "1" || lowered === "yes" || lowered === "on") return true;
  if (lowered === "false" || lowered === "0" || lowered === "no" || lowered === "off") return false;
  throw new Error(`Invalid boolean value for ${flag}: ${value}`);
}

function parseNumber(value: string, flag: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`Invalid number for ${flag}: ${value}`);
  return parsed;
}

function parseNonNegativeInt(value: string, flag: string): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new Error(`Invalid non-negative integer for ${flag}: ${value}`);
  }
  return parsed;
}

function takeValue(args: string[], index: number, flag: string): [string, number] {
  const next = args[index + 1];
  if (next === undefined) throw new Error(`Missing value for ${flag}`);
  return [next, index + 1];
}

function parseGlobalPaths(args: string[]): { policyPath: string; fxCachePath: string; rest: string[] } {
  let userDataDir = defaultUserDataDir();
  let explicitPolicyPath: string | null = null;
  let explicitFxPath: string | null = null;
  const rest: string[] = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--user-data") {
      const [val, next] = takeValue(args, i, arg);
      userDataDir = resolve(val);
      i = next;
    } else if (arg === "--file") {
      const [val, next] = takeValue(args, i, arg);
      explicitPolicyPath = resolve(val);
      i = next;
    } else if (arg === "--fx-file") {
      const [val, next] = takeValue(args, i, arg);
      explicitFxPath = resolve(val);
      i = next;
    } else if (arg !== undefined) {
      rest.push(arg);
    }
  }
  const policyPath = explicitPolicyPath ?? join(userDataDir, SMALL_PAYMENT_POLICY_FILE);
  const fxCachePath = explicitFxPath ?? join(dirname(policyPath), SMALL_PAYMENT_FX_CACHE_FILE);
  return { policyPath, fxCachePath, rest };
}

function printUsage(): void {
  process.stdout.write(
    `${[
      "Usage: bun scripts/small-payment-policy-cli.ts [--user-data <dir> | --file <policy.json>] <command> [options]",
      "",
      "Commands:",
      "  get                                   Show current policy (including revision) and 24h reference FX caps",
      "  set [options]                         Update policy atomically under cross-process lock (0600, O_NOFOLLOW)",
      "    --enabled true|false",
      "    --max-cny <number>",
      "    --allow-fx true|false",
      "    --fx-buffer-pct <number>",
      "    --max-price-increase-pct <number|none>",
      "    --direct-only true|false",
      "    --block-auto-renew true|false",
      "    --agents <id1,id2,...>              Replace allowed agent IDs",
      "    --add-agent <id>                    Atomically add one agent ID inside lock (repeatable)",
      "    --remove-agent <id>                 Atomically remove one agent ID inside lock (repeatable)",
      "    --clear-agents                      Clear allowlist to []",
      "    --expected-revision <n>             Fail with exit code 3 if stored revision != n",
      "  check --agent <id> --amount <n> --currency <CUR> --direct-user-chat true|false --auto-renew true|false [--expected-amount <n>]",
      "                                        Fail-closed check: required context flags must be provided when enabled in policy",
      "  refresh-fx                            Fetch & persist fresh 24h public FX cache",
    ].join("\n")}\n`,
  );
}

async function main(): Promise<void> {
  const { policyPath, fxCachePath, rest } = parseGlobalPaths(process.argv.slice(2));
  const [command, ...cmdArgs] = rest;
  if (!command || command === "-h" || command === "--help") {
    printUsage();
    return;
  }

  const store = new SmallPaymentPolicyStore({ policyPath, fxCachePath });
  await Effect.runPromise(store.load());

  if (command === "get") {
    const policy = store.get();
    const fxCache = store.getFxCache();
    const fxFresh = isFxCacheFresh(fxCache);
    const fxCaps: Record<string, number> = {};
    if (fxFresh) {
      for (const code of TRACKED_FX_CURRENCIES) {
        const cap = maxForeignAmountForCnyLimit(policy.maxSingleCny, code, fxCache, policy.fxBufferPct);
        if (cap !== null) fxCaps[code] = cap;
      }
    }
    process.stdout.write(
      `${JSON.stringify(
        {
          policyPath,
          fxCachePath,
          policy,
          fx: {
            fresh: fxFresh,
            fetchedAt: fxCache?.fetchedAt ?? null,
            source: fxCache?.source ?? null,
            caps: fxCaps,
          },
        },
        null,
        2,
      )}\n`,
    );
    return;
  }

  if (command === "refresh-fx") {
    const fx = await Effect.runPromise(store.refreshFxRates());
    process.stdout.write(`${JSON.stringify({ ok: true, fxCachePath, fx }, null, 2)}\n`);
    return;
  }

  if (command === "set") {
    const patch: SmallPaymentPolicyUpdate = {};
    let replaceAgents: string[] | null = null;
    const addAgents: string[] = [];
    const removeAgents: string[] = [];
    for (let i = 0; i < cmdArgs.length; i += 1) {
      const flag = cmdArgs[i];
      if (flag === "--enabled") {
        const [val, next] = takeValue(cmdArgs, i, flag);
        patch.enabled = parseBool(val, flag);
        i = next;
      } else if (flag === "--max-cny") {
        const [val, next] = takeValue(cmdArgs, i, flag);
        patch.maxSingleCny = parseNumber(val, flag);
        i = next;
      } else if (flag === "--allow-fx") {
        const [val, next] = takeValue(cmdArgs, i, flag);
        patch.allowForeignCurrency = parseBool(val, flag);
        i = next;
      } else if (flag === "--fx-buffer-pct") {
        const [val, next] = takeValue(cmdArgs, i, flag);
        patch.fxBufferPct = parseNumber(val, flag);
        i = next;
      } else if (flag === "--max-price-increase-pct") {
        const [val, next] = takeValue(cmdArgs, i, flag);
        const lowered = val.trim().toLowerCase();
        patch.maxPriceIncreasePct =
          lowered === "none" || lowered === "null" || lowered === "off" ? null : parseNumber(val, flag);
        i = next;
      } else if (flag === "--direct-only") {
        const [val, next] = takeValue(cmdArgs, i, flag);
        patch.directUserChatOnly = parseBool(val, flag);
        i = next;
      } else if (flag === "--block-auto-renew") {
        const [val, next] = takeValue(cmdArgs, i, flag);
        patch.blockAutoRenew = parseBool(val, flag);
        i = next;
      } else if (flag === "--expected-revision") {
        const [val, next] = takeValue(cmdArgs, i, flag);
        patch.expectedRevision = parseNonNegativeInt(val, flag);
        i = next;
      } else if (flag === "--agents") {
        const [val, next] = takeValue(cmdArgs, i, flag);
        replaceAgents = val
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean);
        i = next;
      } else if (flag === "--add-agent") {
        const [val, next] = takeValue(cmdArgs, i, flag);
        const trimmed = val.trim();
        if (!trimmed) throw new Error("--add-agent requires a non-empty agent ID.");
        if (!addAgents.includes(trimmed)) addAgents.push(trimmed);
        i = next;
      } else if (flag === "--remove-agent") {
        const [val, next] = takeValue(cmdArgs, i, flag);
        const trimmed = val.trim();
        if (!trimmed) throw new Error("--remove-agent requires a non-empty agent ID.");
        if (!removeAgents.includes(trimmed)) removeAgents.push(trimmed);
        i = next;
      } else if (flag === "--clear-agents") {
        replaceAgents = [];
      } else {
        throw new Error(`Unknown option for set: ${flag}`);
      }
    }
    if (replaceAgents !== null && (addAgents.length > 0 || removeAgents.length > 0)) {
      throw new Error("Cannot combine --agents/--clear-agents with --add-agent/--remove-agent.");
    }
    if (replaceAgents !== null) patch.allowedAgentIds = replaceAgents;
    if (addAgents.length > 0) patch.addAllowedAgentIds = addAgents;
    if (removeAgents.length > 0) patch.removeAllowedAgentIds = removeAgents;

    const saved = await runCauseEffect(store.update(patch));
    process.stdout.write(`${JSON.stringify({ ok: true, policyPath, policy: saved }, null, 2)}\n`);
    return;
  }

  if (command === "check") {
    let agentId = "";
    let amount: number | null = null;
    let currency = "CNY";
    let expectedAmount: number | null | undefined;
    let autoRenew: boolean | undefined;
    let directUserChat: boolean | undefined;
    for (let i = 0; i < cmdArgs.length; i += 1) {
      const flag = cmdArgs[i];
      if (flag === "--agent") {
        const [val, next] = takeValue(cmdArgs, i, flag);
        agentId = val.trim();
        i = next;
      } else if (flag === "--amount") {
        const [val, next] = takeValue(cmdArgs, i, flag);
        amount = parseNumber(val, flag);
        i = next;
      } else if (flag === "--currency") {
        const [val, next] = takeValue(cmdArgs, i, flag);
        currency = val.trim();
        i = next;
      } else if (flag === "--expected-amount") {
        const [val, next] = takeValue(cmdArgs, i, flag);
        expectedAmount = parseNumber(val, flag);
        i = next;
      } else if (flag === "--auto-renew") {
        const [val, next] = takeValue(cmdArgs, i, flag);
        autoRenew = parseBool(val, flag);
        i = next;
      } else if (flag === "--direct-user-chat") {
        const [val, next] = takeValue(cmdArgs, i, flag);
        directUserChat = parseBool(val, flag);
        i = next;
      } else {
        throw new Error(`Unknown option for check: ${flag}`);
      }
    }
    if (!agentId) throw new Error("check requires --agent <id>");
    if (amount === null) throw new Error("check requires --amount <number>");
    const result = evaluateSmallPayment(store.get(), store.getFxCache(), {
      agentId,
      amount,
      currency,
      ...(expectedAmount !== undefined ? { expectedAmount } : {}),
      ...(autoRenew !== undefined ? { autoRenew } : {}),
      ...(directUserChat !== undefined ? { directUserChat } : {}),
    });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    process.exitCode = result.allowed ? 0 : 2;
    return;
  }

  throw new Error(`Unknown command: ${command}`);
}

main().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(isSmallPaymentPolicyConflictError(error) ? 3 : 1);
});
