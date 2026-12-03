import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Effect } from "effect";
import { normalizeAccountUsage } from "../src/backend/agent/account-usage";
import { readAntigravityPlanQuota } from "../src/backend/antigravity-plan-quota";

assert.equal(process.platform, "darwin", "Run this check on the Mac quota preview target.");

const root = await mkdtemp(join(tmpdir(), "openbot-plan-quota-fixture-"));
const account = join(root, "account.json");
const report = [];

try {
  await writeFile(account, JSON.stringify({ id_token_email: "owner@example.invalid" }), { mode: 0o600 });
  const cases = [
    {
      name: "matching account",
      email: "Owner@example.invalid",
      quota: {
        "gemini-5h": { remaining_fraction: 0.75, disabled: true },
        "gemini-weekly": { remaining_fraction: 0.5, reset_time: "2030-01-01T00:00:00Z" },
        "3p-weekly": { remaining_fraction: 0 },
      },
      expected: [
        {
          id: "antigravity",
          primary: null,
          secondary: {
            usedPercent: 50,
            windowDurationMins: 10_080,
            resetsAt: Date.parse("2030-01-01T00:00:00Z") / 1_000,
          },
        },
      ],
    },
    {
      name: "other account",
      email: "other@example.invalid",
      quota: { "gemini-weekly": { remaining_fraction: 0.5 } },
      expected: [],
    },
    {
      name: "non-Gemini only",
      email: "owner@example.invalid",
      quota: { "3p-weekly": { remaining_fraction: 0.5 } },
      expected: [],
    },
  ];

  for (const { name, email, quota, expected } of cases) {
    const fakeCli = join(root, "antigravity-fixture");
    const payload = JSON.stringify({ email, quota });
    await writeFile(
      fakeCli,
      `#!/usr/bin/env node
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
assert.equal(process.argv[2], "--settings");
assert.equal(process.argv.length, 4);
assert(process.stdin.isTTY);
const settings = JSON.parse(process.argv[3]);
assert.equal(settings.statusLine.type, "command");
execFileSync("/bin/sh", ["-c", settings.statusLine.command], { input: ${JSON.stringify(payload)} });
process.stdin.resume();
process.stdin.on("end", () => process.exit(0));
setTimeout(() => process.exit(0), 550);
`,
      { mode: 0o755 },
    );
    const reading = await Effect.runPromise(readAntigravityPlanQuota(fakeCli, account));
    assert.deepEqual(normalizeAccountUsage(reading).limits, expected, name);
    report.push({ name, passed: true });
  }
  const out = resolve(".openbot-build/antigravity-plan-quota-e2e");
  await mkdir(out, { recursive: true });
  await writeFile(join(out, "report.json"), JSON.stringify(report, null, 2));
  process.stdout.write(`${JSON.stringify(report)}\n`);
} finally {
  await rm(root, { recursive: true, force: true });
}
