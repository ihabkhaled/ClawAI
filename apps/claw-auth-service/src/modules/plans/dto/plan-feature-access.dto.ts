import { FeatureAccessState, ProductFeature } from '@claw/shared-types';
import { z } from 'zod';
import { PLAN_THREAD_GENERATIONS_MAX } from '../constants/plan-feature-access.constants';

const state = z.nativeEnum(FeatureAccessState).optional();

/** Any subset of the product features; a feature left out keeps its stored state. */
export const planFeatureAccessSchema = z
  .object({
    [ProductFeature.LIVE_VIDEOS]: state,
    [ProductFeature.HIGHLIGHTS]: state,
    [ProductFeature.THREAD_GENERATION]: state,
  })
  .strict();

/** A Thread cap (per UTC month, or for the life of the account). null = no cap, 0 = none. */
export const planThreadAllowanceSchema = z
  .number()
  .int()
  .min(0)
  .max(PLAN_THREAD_GENERATIONS_MAX)
  .nullable();
