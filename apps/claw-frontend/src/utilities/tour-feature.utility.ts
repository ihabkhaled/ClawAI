import type { ProductFeature } from '@claw/shared-types';

import type { TourDefinition } from '@/types/tour.types';

/**
 * The tours and steps a person can follow (ADR-242): a tour or step about starting new work is
 * dropped when that feature cannot be started, so no tour points at a button that is not there.
 */
export function toursForCreatableFeatures(
  tours: readonly TourDefinition[],
  creatable: ReadonlySet<ProductFeature>,
): TourDefinition[] {
  const isOffered = (feature: ProductFeature | undefined): boolean =>
    feature === undefined || creatable.has(feature);
  return tours
    .filter((tour) => isOffered(tour.requiresFeature))
    .map((tour) => ({
      ...tour,
      steps: tour.steps.filter((step) => isOffered(step.requiresFeature)),
    }));
}
