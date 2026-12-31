import { ModelCostClass } from '@claw/shared-types';
import { z } from 'zod';
import { PLAN_MODEL_ACCESS_MAX_ROWS } from '../constants/plan-model-access.constants';
import { normaliseOverride } from '../utilities/plan-affordability.utility';

export const affordabilityPreviewSchema = z.object({
  tokens: z.coerce.number().int().min(1).max(1_000_000_000).optional(),
  inputShareBps: z.coerce.number().int().min(0).max(10_000).optional(),
  periodDays: z.coerce.number().int().min(1).max(366).optional(),
});
export type AffordabilityPreviewDto = z.infer<typeof affordabilityPreviewSchema>;

const costClasses: readonly string[] = Object.values(ModelCostClass);

// A cost class, or PROVIDER/model (the model may itself hold slashes). Anything else would hide nothing.
const overrideEntry = z
  .string()
  .trim()
  .max(300)
  .refine((entry) => costClasses.includes(entry) || /^[\w-]+\/\S+$/u.test(entry), {
    message: 'UNKNOWN_OVERRIDE_ENTRY',
  })
  .transform(normaliseOverride);

export const affordabilityOverridesSchema = z
  .object({
    show: z.array(overrideEntry).max(PLAN_MODEL_ACCESS_MAX_ROWS),
    hide: z.array(overrideEntry).max(PLAN_MODEL_ACCESS_MAX_ROWS),
  })
  .strict();
export type AffordabilityOverridesDto = z.infer<typeof affordabilityOverridesSchema>;
