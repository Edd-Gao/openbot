import { Effect, Result } from "effect";
import { describe, expect, it, vi } from "vitest";
import { RemoteScreenGateway } from "./remote-screen-gateway";

describe("remote desktop LAN policy", () => {
  it("blocks a member before approval or runtime startup if the streamer lacks LAN policy support", async () => {
    const createRuntime = vi.fn(() => {
      throw new Error("The streamer must not start");
    });
    const confirmSession = vi.fn(() => Effect.void);
    const gateway = new RemoteScreenGateway({
      platform: "darwin",
      unattended: false,
      runtimePaths: { sunshine: "sunshine", moonlightWebServer: "web-server", moonlightStreamer: "legacy-streamer" },
      runtimeStateDirectory: "unused",
      getRuntimeCredentials: () => Effect.succeed({ username: "test", password: "test" }),
      getIceServers: () => Effect.succeed([]),
      getLanPolicy: () => ({ addresses: ["192.168.1.20"], only: true, privateNetwork: false }),
      createRuntime,
      confirmSession,
    });
    const result = await Effect.runPromise(
      Effect.result(
        gateway.createSession({
          serverId: "host",
          memberId: "member",
          teamSessionId: "session",
          teamSessionExpiresAt: "2099-01-01T00:00:00.000Z",
          publicHttpBaseUrl: "https://example.test",
        }),
      ),
    );
    expect(Result.isFailure(result)).toBe(true);
    if (Result.isFailure(result)) {
      expect(result.failure.cause).toMatchObject({ status: 503 });
      expect(String(result.failure.cause)).toContain("updated runtime");
    }
    expect(confirmSession).not.toHaveBeenCalled();
    expect(createRuntime).not.toHaveBeenCalled();
  });
});
