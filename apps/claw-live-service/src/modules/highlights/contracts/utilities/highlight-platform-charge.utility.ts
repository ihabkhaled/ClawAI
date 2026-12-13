import { HighlightStage } from '@claw/shared-types';

import {
  HIGHLIGHT_PLATFORM_CAPTION_CORRECTION_REQUEST_PATTERN as CAPTION_CORRECTION_REQUEST_PATTERN,
  HIGHLIGHT_PLATFORM_CLIP_RESEARCH_REQUEST_PATTERN as CLIP_RESEARCH_REQUEST_PATTERN,
  HIGHLIGHT_PLATFORM_CHARGE_CODES,
  HIGHLIGHT_PLATFORM_CHARGE_KEY_MAX_CHARS,
  HIGHLIGHT_PLATFORM_CHARGE_KEY_PREFIX,
} from '../constants/highlight-platform-charge.constants';
import { HighlightPlatformChargeCategory } from '../enums/highlight-platform-charge-category.enum';

/** `hlx:<code>:`, the start of every key of one category: what the job's allowance sums. */
export function highlightPlatformChargeKeyPrefix(
  category: HighlightPlatformChargeCategory,
): string {
  return `${HIGHLIGHT_PLATFORM_CHARGE_KEY_PREFIX}:${new Map(Object.entries(HIGHLIGHT_PLATFORM_CHARGE_CODES)).get(category) ?? ''}:`;
}

/** The one key a request id is ever charged under: a retry or a repeat reaches the same ledger row. */
export function highlightPlatformChargeKey(
  category: HighlightPlatformChargeCategory,
  requestId: string,
): string {
  const key = `${highlightPlatformChargeKeyPrefix(category)}${requestId}`;
  if (key.length > HIGHLIGHT_PLATFORM_CHARGE_KEY_MAX_CHARS) {
    throw new RangeError('a platform charge key must be at most 128 characters');
  }
  return key;
}

/**
 * Which charged step a platform model call is, from its stage and its request id, or null for a
 * call that stays the platform's cost. The request id must have the exact shape the stage builds.
 */
export function highlightPlatformChargeCategoryOf(call: {
  stage: HighlightStage;
  requestId: string;
}): HighlightPlatformChargeCategory | null {
  switch (call.stage) {
    case HighlightStage.COPY:
      return CLIP_RESEARCH_REQUEST_PATTERN.test(call.requestId)
        ? HighlightPlatformChargeCategory.CLIP_RESEARCH
        : null;
    case HighlightStage.RENDER:
      return CAPTION_CORRECTION_REQUEST_PATTERN.test(call.requestId)
        ? HighlightPlatformChargeCategory.CAPTION_CORRECTION
        : null;
    case HighlightStage.OBSERVE:
      return HighlightPlatformChargeCategory.SWEEP;
    default:
      return null;
  }
}
