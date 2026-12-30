import { Effect } from "effect";
import { expect, it, vi } from "vitest";
import { hostNetworkCommands } from "./team-webrtc-host-gateway";

const lookup = vi.hoisted(() => vi.fn());
vi.mock("node:dns/promises", () => ({ lookup }));
vi.mock("./team-webrtc-host-peer", () => ({ TeamWebRtcHostPeer: class {} }));

it.each(["connect", "reconnect"])(
  "serializes strict saves during %s and discards obsolete DNS results",
  async (phase) => {
    const resolving = Promise.withResolvers<void>();
    const dns = Promise.withResolvers<{ address: string }[]>();
    const registering = Promise.withResolvers<void>();
    const confirmation = Promise.withResolvers<void>();
    lookup.mockImplementationOnce(() => {
      resolving.resolve();
      return dns.promise;
    });
    let initial = phase === "reconnect";
    let addresses = initial ? ["192.168.1.9"] : ["old.local"];
    let strict = false;

    const commands: unknown[] = [];
    const bridge = {
      disconnectHost: () => Effect.void,
      stop: () => Effect.void,
      connect: (input: unknown) =>
        Effect.promise(async () => {
          if (initial) return;
          commands.push(input);
          registering.resolve();
          await confirmation.promise;
        }),
      setPrivateNetwork: (_id: string, _private: boolean, list: string[] = [], only = false) =>
        Effect.sync(() => {
          commands.push({ preferredLanAddresses: list, preferredLanOnly: only });
        }),
    };
    const network = hostNetworkCommands(
      bridge,
      () => false,
      () => addresses,
      () => strict,
    );
    if (initial) {
      await Effect.runPromise(network.connect("host", "wss://example.invalid", "first"));
      await Effect.runPromise(network.disconnect("host"));
      addresses = ["old.local"];
      initial = false;
    }
    const started = Effect.runPromise(network.connect("host", "wss://example.invalid", "ticket"));
    try {
      await resolving.promise;
      addresses = ["192.168.1.2"];
      strict = true;
      const applying = Effect.runPromise(network.apply("host"));
      dns.resolve([{ address: "192.168.1.1" }]);
      await registering.promise;
      const policy = { preferredLanAddresses: addresses, preferredLanOnly: true };
      expect(commands).toEqual([expect.objectContaining(policy)]);
      confirmation.resolve();
      await Promise.all([started, applying]);
      expect(commands).toEqual([expect.objectContaining(policy), policy]);
    } finally {
      confirmation.resolve();
    }
  },
);
