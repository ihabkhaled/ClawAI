import { FeatureAccessState, ProductFeature } from '@claw/shared-types';
import { z } from 'zod';
import { DeepResearchJobSize } from '../../../generated/prisma';
import { authSettingsRegistry } from '../../tunable-settings/settings/auth.settings';
import {
  PLAN_DEEP_RESEARCH_COST_MAX,
  PLAN_DEEP_RESEARCH_COST_MIN,
  PLAN_DEEP_RESEARCH_JOBS_MAX,
  PLAN_DEEP_RESEARCH_RETENTION_MAX,
  PLAN_DEEP_RESEARCH_RETENTION_MIN,
} from '../constants/plan-deep-research.constants';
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

/** Deep research jobs per UTC month. null = no cap, 0 = none. */
export const planDeepResearchJobsSchema = z
  .number()
  .int()
  .min(0)
  .max(PLAN_DEEP_RESEARCH_JOBS_MAX)
  .nullable();

/** The most one included Deep research job may spend, micro-USD. null = the plan sets none. */
export const planDeepResearchMaxCostSchema = z
  .number()
  .int()
  .min(PLAN_DEEP_RESEARCH_COST_MIN)
  .max(PLAN_DEEP_RESEARCH_COST_MAX)
  .nullable();

/** Whether the plan may start a Deep research job paid from credit. Free and trial plans never can. */
export const planDeepResearchStartAllowedSchema = z.boolean().nullable();

/** Days a finished report is kept: 0 = never deleted; null = the setting of that system plan. */
export const planDeepResearchRetentionSchema = z
  .number()
  .int()
  .min(PLAN_DEEP_RESEARCH_RETENTION_MIN)
  .max(PLAN_DEEP_RESEARCH_RETENTION_MAX)
  .nullable();

/** How much work one Deep research job may do. */
export const planDeepResearchSizeSchema = z.nativeEnum(DeepResearchJobSize);

/** What one job above the monthly count costs on this plan, micro-USD; null = the global price. Same bounds as that setting. */
export const planDeepResearchPriceSchema = z
  .number()
  .int()
  .min(authSettingsRegistry.settings.deepResearchOveragePriceMicroUsd.min)
  .max(authSettingsRegistry.settings.deepResearchOveragePriceMicroUsd.max)
  .nullable();
