import { CachedSettingsReader, type SettingsStore } from '@claw/shared-settings';

import { logger } from '../shared/logger';
import { evidenceSettingsRegistry } from './evidence.settings';
import type { EvidenceLimits } from './evidence.types';

export type EvidenceLimitsReader = (() => Promise<EvidenceLimits>) & {
  /** Reads the table again, after an admin's change. */
  refresh(): Promise<void>;
};

/** The admin-editable caps, cached; defaults are served while the table cannot be read. */
export function createEvidenceLimitsReader(store: SettingsStore): EvidenceLimitsReader {
  const reader = new CachedSettingsReader({
    load: () => store.list(),
    registries: [evidenceSettingsRegistry],
    clock: { now: () => Date.now() },
    logger: {
      warn: (message) => logger.warn(message),
      error: (message) => logger.error(message),
    },
    metrics: { increment: () => undefined, gauge: () => undefined },
  });
  const settings = evidenceSettingsRegistry.settings;
  const read = async (): Promise<EvidenceLimits> => {
    await reader.ensureLoaded();
    return {
      enabled: reader.get(settings.enabled),
      delaySeconds: reader.get(settings.delaySeconds),
      windowSeconds: reader.get(settings.windowSeconds),
      maxRows: reader.get(settings.maxRows),
      maxKilobytes: reader.get(settings.maxKilobytes),
      maxPerHour: reader.get(settings.maxPerHour),
      timeoutSeconds: reader.get(settings.timeoutSeconds),
      maxAttempts: reader.get(settings.maxAttempts),
    };
  };
  return Object.assign(read, {
    refresh: async (): Promise<void> => {
      await reader.invalidate();
    },
  });
}
