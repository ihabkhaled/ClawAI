import { ProductFeature } from '@claw/shared-types';
import { useMemo } from 'react';

import { TOUR_DEFINITIONS } from '@/constants/tours.constants';
import { useFeatureAccess } from '@/hooks/feature-access/use-feature-access';
import type { TourDefinition } from '@/types/tour.types';
import { toursForCreatableFeatures } from '@/utilities/tour-feature.utility';

/** The product tours this account can follow. Only Thread creation has creation tours today. */
export function useAvailableTours(): TourDefinition[] {
  const threads = useFeatureAccess(ProductFeature.THREAD_GENERATION);
  return useMemo(
    () =>
      toursForCreatableFeatures(
        TOUR_DEFINITIONS,
        new Set(threads.canCreate ? [ProductFeature.THREAD_GENERATION] : []),
      ),
    [threads.canCreate],
  );
}
