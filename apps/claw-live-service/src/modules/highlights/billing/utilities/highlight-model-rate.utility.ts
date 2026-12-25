import type { z } from 'zod';

import type { highlightModelCostSchema } from '../schemas/highlight-model-cost.schema';
import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';

export function toHighlightModelRate(
  snapshot: z.infer<typeof highlightModelCostSchema>,
): HighlightModelRate {
  const { isPriced, isFallbackRate, ...rates } = snapshot;
  return { rates, isPriced, isFallbackRate };
}
