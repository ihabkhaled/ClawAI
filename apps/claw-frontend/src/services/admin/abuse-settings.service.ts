import { systemSettingsRepository } from '@/repositories/admin/system-settings.repository';
import type { AbuseSettingChange, AbuseSettingsSaveResult } from '@/types/admin-abuse.types';

/**
 * Saves the Abuse protection page: one PUT per changed key (the settings API is per key). Every
 * PUT is attempted even when one fails, and the result names the refused keys so the page can say
 * that only some were saved.
 */
export const abuseSettingsService = {
  async save(changes: ReadonlyArray<AbuseSettingChange>): Promise<AbuseSettingsSaveResult> {
    const outcomes = await Promise.allSettled(
      changes.map((change) => systemSettingsRepository.set(change.key, change.value)),
    );
    const result: AbuseSettingsSaveResult = { saved: [], failed: [] };
    for (const [index, outcome] of outcomes.entries()) {
      const change = changes[index];
      if (change === undefined) {
        continue;
      }
      if (outcome.status === 'fulfilled') {
        result.saved.push(change.key);
      } else {
        result.failed.push(change.key);
      }
    }
    return result;
  },
};
