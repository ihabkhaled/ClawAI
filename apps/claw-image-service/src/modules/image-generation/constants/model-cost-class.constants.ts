import { ModelCostClass } from '@claw/shared-types';
import { z } from 'zod';

/** routing-service's price of one model (service token). */
export const MODEL_COST_PATH = '/api/v1/internal/router-models/costs';

/** The part of routing's answer a cost-class plan is judged by. */
export const modelCostClassSchema = z.object({
  costClass: z.nativeEnum(ModelCostClass),
  isPriced: z.boolean(),
});
