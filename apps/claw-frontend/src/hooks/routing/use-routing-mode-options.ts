import { useMemo } from 'react';

import { ROUTING_MODE_OPTIONS } from '@/constants/routing.constants';
import type { RoutingMode } from '@/enums';
import { useLocalModelAvailability } from '@/hooks/chat/use-local-model-availability';
import { routingModeOptions } from '@/utilities/local-model-scope.utility';

/**
 * The routing modes a picker offers: privacy-first only while a local model can answer it
 * (owner decision 2026-11-30). A form already holding it still shows it.
 */
export function useRoutingModeOptions(current?: RoutingMode): RoutingMode[] {
  const { availability } = useLocalModelAvailability();
  const isPrivacyFirstAvailable = availability?.privacyFirstAvailable === true;
  return useMemo(
    () => routingModeOptions(ROUTING_MODE_OPTIONS, isPrivacyFirstAvailable, current),
    [isPrivacyFirstAvailable, current],
  );
}
