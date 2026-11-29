import {
  type HighlightCategory,
  HighlightCategoryPack,
  HighlightErrorCode,
  type HighlightPolicyConfig,
} from '@claw/shared-types';

import { HIGHLIGHT_CATEGORY_PACKS } from '../../contracts/constants/highlight-category.constants';
import { HIGHLIGHT_SOURCE_SECONDS_CEILING } from '../../contracts/constants/highlight-limits.constants';
import { HIGHLIGHT_MAX_EXTRA_CATEGORY_PACKS } from '../constants/highlight-job.constants';
import type { HighlightSettingsCheck } from '../types/highlight-job-requests.types';

/** CORE plus at most two other packs, and no category twice. */
function categoriesAllowed(categories: readonly HighlightCategory[]): boolean {
  if (new Set(categories).size !== categories.length) return false;
  const extra = HIGHLIGHT_CATEGORY_PACKS.filter(
    (view) =>
      view.pack !== HighlightCategoryPack.CORE &&
      view.categories.some((category) => categories.includes(category)),
  );
  return extra.length <= HIGHLIGHT_MAX_EXTRA_CATEGORY_PACKS;
}

function clipLengthsAllowed(check: HighlightSettingsCheck, config: HighlightPolicyConfig): boolean {
  const { clipMinMs, clipMaxMs } = check.settings;
  return (
    clipMinMs >= config.minClipMs &&
    clipMaxMs <= config.maxClipMs &&
    clipMinMs <= clipMaxMs &&
    clipMinMs <= check.sourceDurationMs
  );
}

/** The first rule the settings break under the caller's plan, or null. */
export function highlightSettingsError(check: HighlightSettingsCheck): HighlightErrorCode | null {
  const maxSeconds = Math.min(check.plan.maxSourceSeconds, HIGHLIGHT_SOURCE_SECONDS_CEILING);
  if (check.sourceDurationMs > maxSeconds * 1000) {
    return HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG;
  }
  const allowed =
    check.settings.clipCount <= check.plan.maxClips &&
    clipLengthsAllowed(check, check.config) &&
    categoriesAllowed(check.settings.categories);
  return allowed ? null : HighlightErrorCode.HIGHLIGHT_SETTINGS_INVALID;
}
