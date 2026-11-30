import { HighlightErrorCode } from '@claw/shared-types';

import type { FeaturePlatformState } from '@/types/feature-access.types';
import type { UseHighlightConfigResult } from '@/types/highlight.types';
import type { UseLiveConfigResult } from '@/types/live.types';

const PENDING: FeaturePlatformState = { isOpen: null, isLoading: true, isUnavailable: false };

/** `GET /live/config`. A failed read keeps Live usable: the server answers the retry itself. */
export function livePlatformState(live: UseLiveConfigResult): FeaturePlatformState {
  if (live.config !== null) {
    return { isOpen: live.config.featureAvailable, isLoading: false, isUnavailable: false };
  }
  return live.isLoading ? PENDING : { isOpen: null, isLoading: false, isUnavailable: true };
}

/**
 * `GET /highlights/config` always answers 200. "Could not check" arrives as a switched-off feature
 * with the policy code and no reason. A failed read means the service is not deployed here, so the
 * entry stays hidden.
 */
export function highlightPlatformState(highlights: UseHighlightConfigResult): FeaturePlatformState {
  const { config } = highlights;
  if (config === null) {
    return highlights.isError ? { isOpen: false, isLoading: false, isUnavailable: false } : PENDING;
  }
  const couldNotCheck =
    !config.featureAvailable &&
    config.accessAllowed === false &&
    (config.reason ?? null) === null &&
    config.refusal === HighlightErrorCode.HIGHLIGHT_POLICY_UNAVAILABLE;
  return couldNotCheck
    ? { isOpen: null, isLoading: false, isUnavailable: true }
    : { isOpen: config.featureAvailable, isLoading: false, isUnavailable: false };
}
