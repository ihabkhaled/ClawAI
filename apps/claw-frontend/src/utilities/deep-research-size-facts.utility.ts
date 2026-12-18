import { DeepResearchJobSize } from '@claw/shared-types';

import type { DeepResearchSizeFacts, DeepResearchSizeMeaning } from '@/types/plan.types';
import type { RegistrySettingView } from '@/types/registry-settings.types';

/** The research-service settings that say how big one job of each size may be (deep-admission.settings.ts). */
const SIZE_KEYS: Record<DeepResearchJobSize, Record<keyof DeepResearchSizeMeaning, string>> = {
  [DeepResearchJobSize.STANDARD]: {
    searches: 'research.deepAdmission.standardMaxQueries',
    pages: 'research.deepAdmission.standardMaxPages',
    minutes: 'research.deepAdmission.standardMaxMinutes',
  },
  [DeepResearchJobSize.LARGE]: {
    searches: 'research.deepAdmission.largeMaxQueries',
    pages: 'research.deepAdmission.largeMaxPages',
    minutes: 'research.deepAdmission.largeMaxMinutes',
  },
};

function positiveNumber(items: readonly RegistrySettingView[], key: string): number | null {
  const value = items.find((item) => item.key === key)?.value;
  const parsed = typeof value === 'number' ? value : Number(value);
  return typeof value !== 'boolean' && Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function meaningOf(
  items: readonly RegistrySettingView[],
  keys: Record<keyof DeepResearchSizeMeaning, string>,
): DeepResearchSizeMeaning | null {
  const searches = positiveNumber(items, keys.searches);
  const pages = positiveNumber(items, keys.pages);
  const minutes = positiveNumber(items, keys.minutes);
  return searches === null || pages === null || minutes === null
    ? null
    : { searches, pages, minutes };
}

/**
 * What Standard and Large mean today, read from the live research settings, or null when neither can be
 * read (not loaded, not allowed, or the settings were renamed). A size whose three numbers are not all
 * there is null on its own: the form then shows its help text instead of a half-true sentence.
 */
export function buildDeepResearchSizeFacts(
  items: readonly RegistrySettingView[],
): DeepResearchSizeFacts | null {
  const facts: DeepResearchSizeFacts = {
    [DeepResearchJobSize.STANDARD]: meaningOf(items, SIZE_KEYS[DeepResearchJobSize.STANDARD]),
    [DeepResearchJobSize.LARGE]: meaningOf(items, SIZE_KEYS[DeepResearchJobSize.LARGE]),
  };
  return facts.STANDARD === null && facts.LARGE === null ? null : facts;
}
