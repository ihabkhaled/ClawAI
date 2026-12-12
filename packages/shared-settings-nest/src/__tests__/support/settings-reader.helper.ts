import { CachedSettingsReader, type StoredSettingRow } from '@claw/shared-settings';

import { demoRegistry } from './demo-registry.helper';

const SILENT_LOGGER = { warn: (): void => undefined, error: (): void => undefined };
const SILENT_METRICS = { increment: (): void => undefined, gauge: (): void => undefined };

/** A row as the table would hold it: a number written as its canonical text. */
export function storedRow(key: string, value: string, version = 1): StoredSettingRow {
  return { key, value, version, updatedAt: new Date(0), updatedBy: null, defaultHash: null };
}

/** A real `CachedSettingsReader` over the demo registry whose table is whatever `load` returns. */
export function createSettingsReader(
  load: () => Promise<StoredSettingRow[]> = async () => [],
): CachedSettingsReader {
  return new CachedSettingsReader({
    load,
    registries: [demoRegistry],
    clock: { now: () => Date.now() },
    logger: SILENT_LOGGER,
    metrics: SILENT_METRICS,
  });
}
