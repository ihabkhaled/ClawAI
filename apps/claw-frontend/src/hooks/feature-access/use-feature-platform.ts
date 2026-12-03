import { ProductFeature } from '@claw/shared-types';
import { useMemo } from 'react';

import { useIsPasswordChangePending } from '@/hooks/auth/use-is-password-change-pending';
import { useHighlightConfig } from '@/hooks/highlights/use-highlight-config';
import { useLiveConfig } from '@/hooks/live/use-live-config';
import type { FeaturePlatformState } from '@/types/feature-access.types';
import { highlightPlatformState, livePlatformState } from '@/utilities/feature-platform.utility';

/**
 * The platform switch of one feature, from the config its own service answers to every signed-in
 * user. Thread generation has no platform switch.
 */
export function useFeaturePlatform(
  feature: ProductFeature,
  enabled: boolean,
): FeaturePlatformState {
  const canAsk = !useIsPasswordChangePending() && enabled;
  const live = useLiveConfig(canAsk && feature === ProductFeature.LIVE_VIDEOS);
  const highlights = useHighlightConfig(canAsk && feature === ProductFeature.HIGHLIGHTS);

  return useMemo((): FeaturePlatformState => {
    if (feature === ProductFeature.LIVE_VIDEOS) {
      return livePlatformState(live);
    }
    if (feature === ProductFeature.HIGHLIGHTS) {
      return highlightPlatformState(highlights);
    }
    return { isOpen: true, isLoading: false, isUnavailable: false };
  }, [feature, live, highlights]);
}
