import { FileSlotManager } from '../../managers/file-slot.manager';
import { FileReplayRepository } from '../../repositories/file-replay.repository';

/** The real daily-slot rules over a given auth-service and an in-memory Redis. */
export function fileSlots(
  entitlements: unknown,
  redis = new Map<string, string>(),
): FileSlotManager {
  const replays = new FileReplayRepository({
    get: async (key: string) => redis.get(key) ?? null,
    set: async (key: string, value: string) => void redis.set(key, value),
  } as never);
  const settings = { get: (definition: { default: unknown }) => definition.default };
  return new FileSlotManager(replays, settings as never, entitlements as never);
}
