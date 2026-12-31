import { CachedSettingsReader, type StoredSettingRow } from '@claw/shared-settings';

import { ThreadGenerationMetricsService } from '../../../../metrics/services/thread-generation-metrics.service';
import { threadGenerationSettingsRegistry } from '../../../../tunable-settings/settings/thread-generation.settings';

const SILENT_LOGGER = { warn: (): void => undefined, error: (): void => undefined };
const SILENT_METRICS = { increment: (): void => undefined, gauge: (): void => undefined };

/** The registry default of `thread-generation.ownerMaxRunning`: what an empty settings table serves. */
export const DEFAULT_OWNER_MAX_RUNNING =
  threadGenerationSettingsRegistry.settings.ownerMaxRunning.default;

/** A row as the table would hold it: a number written as its canonical text. */
export function storedRow(key: string, value: string, version = 1): StoredSettingRow {
  return { key, value, version, updatedAt: new Date(0), updatedBy: null, defaultHash: null };
}

/**
 * A real `CachedSettingsReader` over this service's registry whose table is whatever `load` returns. With no
 * argument the table is empty, so every key serves its registry default. Call `await reader.refresh()` to
 * make stored rows visible.
 */
export function createSettingsReader(
  load: () => Promise<StoredSettingRow[]> = async () => [],
): CachedSettingsReader {
  return new CachedSettingsReader({
    load,
    registries: [threadGenerationSettingsRegistry],
    clock: { now: () => Date.now() },
    logger: SILENT_LOGGER,
    metrics: SILENT_METRICS,
  });
}

/** Like {@link createSettingsReader}, but already loaded once, as the seeder leaves a booted service. */
export async function createLoadedSettingsReader(
  load: () => Promise<StoredSettingRow[]> = async () => [],
): Promise<CachedSettingsReader> {
  const reader = createSettingsReader(load);
  await reader.refresh();
  return reader;
}

/** The two collaborators of the repository after its Prisma client: defaults only, a fresh metrics registry. */
export function repositoryDeps(
  reader: CachedSettingsReader = createSettingsReader(),
  metrics: ThreadGenerationMetricsService = new ThreadGenerationMetricsService(),
): [CachedSettingsReader, ThreadGenerationMetricsService] {
  return [reader, metrics];
}

type Read = (args: { where: object }) => unknown;

/**
 * The double sends every read that filters on the id to `findUnique`. The specs keep two readers: a
 * filter with further conditions (owner, status) is `findFirst`, a bare unique key is `findUnique`.
 */
export function splitJobReads<Delegates extends object>(delegates: Delegates): Delegates {
  return new Proxy(delegates, {
    get: (target, name) => {
      const value: unknown = Reflect.get(target, name);
      if (name !== 'threadGenerationJob') return value;
      const job = value as { findFirst: Read; findUnique: Read };
      return {
        ...job,
        findUnique: (args: { where: object }) =>
          Object.keys(args.where).length > 1 ? job.findFirst(args) : job.findUnique(args),
      };
    },
  });
}
