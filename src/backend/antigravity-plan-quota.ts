import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { Effect, Option, Schema } from "effect";
import { readAntigravityEmail } from "./antigravity-token-import";
import { shellQuote } from "./automation-command";
import { ANTIGRAVITY_UPDATE_ENV } from "./cli";
import type { AccountRateLimitsReadResult, AccountRateLimitWindowResult } from "./protocol";

const NO_USAGE: AccountRateLimitsReadResult = { rateLimits: null, rateLimitsByLimitId: null };
const READ_TIMEOUT_MS = 8_000;

const Bucket = Schema.Struct({
  remaining_fraction: Schema.optional(Schema.Finite),
  reset_time: Schema.optional(Schema.String),
  disabled: Schema.optional(Schema.Boolean),
});
const decodeStatusLine = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      email: Schema.optional(Schema.String),
      quota: Schema.optional(
        Schema.Struct({
          "gemini-5h": Schema.optional(Bucket),
          "gemini-weekly": Schema.optional(Bucket),
        }),
      ),
    }),
  ),
);

function normalizeEmail(email: string | undefined | null): string | undefined {
  return email?.trim().toLowerCase() || undefined;
}

function usageWindow(
  bucket: typeof Bucket.Type | undefined,
  windowDurationMins: number,
): AccountRateLimitWindowResult | null {
  const remaining = bucket?.remaining_fraction;
  if (bucket?.disabled || remaining === undefined || remaining < 0 || remaining > 1) return null;
  const reset = Date.parse(bucket?.reset_time ?? "");
  return {
    usedPercent: (1 - remaining) * 100,
    windowDurationMins,
    resetsAt: Number.isFinite(reset) ? reset / 1_000 : null,
  };
}

export function antigravityStatusLineQuota(text: string, accountEmail: string): AccountRateLimitsReadResult {
  const status = Option.getOrUndefined(decodeStatusLine(text));
  const email = normalizeEmail(status?.email);
  if (!email || email !== normalizeEmail(accountEmail)) return NO_USAGE;
  const primary = usageWindow(status?.quota?.["gemini-5h"], 300);
  const secondary = usageWindow(status?.quota?.["gemini-weekly"], 7 * 24 * 60);
  if (!primary && !secondary) return NO_USAGE;
  return { rateLimits: { limitId: "antigravity", primary, secondary }, rateLimitsByLimitId: null };
}

const CLI_ENVIRONMENT_KEYS = [
  "HOME",
  "PATH",
  "LANG",
  "LC_ALL",
  "TMPDIR",
  "XDG_CONFIG_HOME",
  "XDG_CACHE_HOME",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "ALL_PROXY",
  "NO_PROXY",
  "http_proxy",
  "https_proxy",
  "all_proxy",
  "no_proxy",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
];

async function readCliStatusLine(executable: string, accountEmail: string, signal: AbortSignal) {
  const { spawn } = await import("@lydell/node-pty");
  const directory = await mkdtemp(join(tmpdir(), "openbot-antigravity-quota-"));
  try {
    const output = join(directory, "status.json");
    const staging = `${output}.new`;
    const command = `umask 077; /bin/cat > ${shellQuote(staging)} && /bin/mv -f ${shellQuote(staging)} ${shellQuote(output)}`;
    const settings = JSON.stringify({ statusLine: { type: "command", command, enabled: true } });
    const env = Object.fromEntries(CLI_ENVIRONMENT_KEYS.map((key) => [key, process.env[key]]));
    signal.throwIfAborted();
    const terminal = spawn(executable, ["--settings", settings], {
      cwd: directory,
      env: { ...env, ...ANTIGRAVITY_UPDATE_ENV, TERM: "xterm-256color" },
      name: "xterm-256color",
      cols: 100,
      rows: 30,
    });
    let running = true;
    const exited = Promise.withResolvers<void>();
    const exit = terminal.onExit(() => {
      running = false;
      exited.resolve();
    });
    const outputReader = terminal.onData(() => undefined);
    try {
      const deadline = performance.now() + READ_TIMEOUT_MS;
      while (running && performance.now() < deadline) {
        await delay(120, undefined, { signal });
        const status = await readFile(output, { encoding: "utf8", signal }).catch(() => "");
        const reading = antigravityStatusLineQuota(status, accountEmail);
        if (reading.rateLimits) return reading;
      }
      return NO_USAGE;
    } finally {
      if (running) {
        await Effect.runPromise(Effect.try(() => terminal.write("\x04")).pipe(Effect.ignore));
        await Promise.race([exited.promise, delay(1_000, undefined, { ref: false })]);
        if (running) Effect.runSync(Effect.try(() => terminal.kill("SIGKILL")).pipe(Effect.ignore));
      }
      outputReader.dispose();
      exit.dispose();
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

export const readAntigravityPlanQuota = Effect.fn("AntigravityPlanQuota.read")(function* (
  executable: string,
  accountTokenFile: string,
) {
  if (process.platform !== "darwin") return NO_USAGE;
  const accountEmail = yield* readAntigravityEmail(accountTokenFile);
  if (!accountEmail) return NO_USAGE;
  return yield* Effect.tryPromise({
    try: (signal) => readCliStatusLine(executable, accountEmail, signal),
    catch: (error) => error,
  }).pipe(Effect.orElseSucceed(() => NO_USAGE));
});
