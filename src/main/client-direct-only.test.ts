import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect } from "effect";
import { describe, expect, it } from "vitest";
import { ClientDirectOnly } from "./client-direct-only";
import { parseClientDirectOnly } from "./ipc/server-inputs";

describe("client direct connections", () => {
  it("isolates stable server IDs across restarts and reverses a single choice", async () => {
    const directory = await mkdtemp(join(tmpdir(), "client-direct-only-"));
    try {
      const file = join(directory, "preferences.json");
      const first = new ClientDirectOnly(file);
      await Effect.runPromise(first.load());
      expect(first.enabled("a")).toBe(false);
      expect(await Effect.runPromise(first.set("a", true))).toBe(true);
      expect(await Effect.runPromise(first.set("a", true))).toBe(false);
      expect(first.enabled("b")).toBe(false);
      await Effect.runPromise(first.set("b", true));
      const restarted = new ClientDirectOnly(file);
      await Effect.runPromise(restarted.load());
      expect(restarted.enabled("a")).toBe(true);
      expect(await Effect.runPromise(restarted.set("a", false))).toBe(true);
      await Effect.runPromise(first.load());
      expect(first.enabled("a")).toBe(false);
      expect(first.enabled("b")).toBe(true);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("requires a server ID and an explicit boolean at the IPC boundary", () => {
    expect(() => parseClientDirectOnly({ serverId: "", enabled: true })).toThrow();
    expect(() => parseClientDirectOnly({ serverId: "a", enabled: "false" })).toThrow();
    expect(parseClientDirectOnly({ serverId: "a", enabled: false })).toEqual({ serverId: "a", enabled: false });
  });
});
