import { CachedSettingsReader, type StoredSettingRow } from '@claw/shared-settings';

import { hostedSettingsRegistry } from '../../settings/hosted.settings';

const SILENT_LOGGER = { warn: (): void => undefined, error: (): void => undefined };
const SILENT_METRICS = { increment: (): void => undefined, gauge: (): void => undefined };

/** A row as the table would hold it: a number written as its canonical text. */
export function storedRow(key: string, value: string, version = 1): StoredSettingRow {
  return { key, value, version, updatedAt: new Date(0), updatedBy: null, defaultHash: null };
}

/**
 * A real `CachedSettingsReader` over every setting this service hosts, whose table is whatever `load` returns. With no argument
 * the table is empty, so every key serves its registry default: what a spec wants when it is not about settings.
 * Call `await reader.refresh()` to make stored rows visible.
 */
export function createSettingsReader(
  load: () => Promise<StoredSettingRow[]> = async () => [],
): CachedSettingsReader {
  return new CachedSettingsReader({
    load,
    registries: [hostedSettingsRegistry],
    clock: { now: () => Date.now() },
    logger: SILENT_LOGGER,
    metrics: SILENT_METRICS,
  });
}

/** The reader a spec passes when settings are not under test: the empty table, defaults only. */
export function createDefaultSettingsReader(): CachedSettingsReader {
  return createSettingsReader();
}

/**
 * Like {@link createSettingsReader}, but already loaded once, as the seeder's `ensureLoaded` leaves a booted
 * service. Every file key fails to its default, so a spec only needs this when it is about the stored value.
 */
export async function createLoadedSettingsReader(
  load: () => Promise<StoredSettingRow[]> = async () => [],
): Promise<CachedSettingsReader> {
  const reader = createSettingsReader(load);
  await reader.refresh();
  return reader;
}
