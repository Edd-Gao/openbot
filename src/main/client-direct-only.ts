import { isDynamicRecord, isString } from "@openbot/contracts/runtime-values";
import { Effect } from "effect";
import { PreferenceStore } from "./preference-file";

export class ClientDirectOnly {
  readonly #store: PreferenceStore<{ serverIds: string[] }>;

  constructor(path: string) {
    this.#store = new PreferenceStore<{ serverIds: string[] }>({
      path,
      defaultValue: { serverIds: [] },
      decode: (value) =>
        isDynamicRecord(value) &&
        value.version === 1 &&
        Array.isArray(value.serverIds) &&
        value.serverIds.every(isString)
          ? { serverIds: value.serverIds }
          : null,
    });
  }

  load() {
    return this.#store.load();
  }

  enabled(serverId: string) {
    return this.#store.get().serverIds.includes(serverId);
  }

  readonly set = Effect.fn("ClientDirectOnly.set")(function* (
    this: ClientDirectOnly,
    serverId: string,
    enabled: boolean,
  ) {
    let changed = false;
    yield* this.#store.update(({ serverIds }) => {
      changed = serverIds.includes(serverId) !== enabled;
      const next = new Set(serverIds);
      if (enabled) next.add(serverId);
      else next.delete(serverId);
      return { serverIds: [...next] };
    });
    return changed;
  });
}
