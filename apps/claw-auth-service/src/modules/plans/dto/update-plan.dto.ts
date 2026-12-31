import { z } from 'zod';
import { BASIS_POINTS_DENOMINATOR } from '@claw/shared-constants';
import { planFilesPerDayChangeSchema } from './plan-file-allowance.dto';
import { trialDaysSchema } from './plan-trial.dto';
import {
  planDeepResearchJobsSchema,
  planDeepResearchMaxCostSchema,
  planDeepResearchPriceSchema,
  planDeepResearchRetentionSchema,
  planDeepResearchSizeSchema,
  planDeepResearchStartAllowedSchema,
  planFeatureAccessSchema,
  planThreadAllowanceSchema,
} from './plan-feature-access.dto';

// On update, null clears a limit back to unlimited (or the description); omitted leaves it unchanged.
export const updatePlanSchema = z
  .object({
    name: z.string().min(2).max(100).optional(),
    description: z.string().max(1000).nullable().optional(),
    displayOrder: z.number().int().min(0).max(10_000).optional(),
    isPublic: z.boolean().optional(),
    isTrial: z.boolean().optional(),
    trialDurationDays: trialDaysSchema.nullable().optional(),
    dailyTokenQuota: z.number().int().min(0).max(1_000_000_000).optional(),
    weeklyTokenQuota: z.number().int().min(0).max(1_000_000_000).nullable().optional(),
    monthlyTokenQuota: z.number().int().min(0).max(1_000_000_000).nullable().optional(),
    maxChatsPerDay: z.number().int().min(0).max(1_000_000).nullable().optional(),
    maxMessagesPerDay: z.number().int().min(0).max(1_000_000).nullable().optional(),
    maxWorkspaceConnections: z.number().int().min(0).max(10_000).nullable().optional(),
    maxContextPacks: z.number().int().min(0).max(100_000).nullable().optional(),
    maxMemoryItems: z.number().int().min(0).max(1_000_000).nullable().optional(),
    allowCompareMode: z.boolean().optional(),
    allowJudgeMode: z.boolean().optional(),
    allowResearchMode: z.boolean().optional(),
    allowCriticReview: z.boolean().optional(),
    allowWorkspaces: z.boolean().optional(),
    allowMemory: z.boolean().optional(),
    allowContextPacks: z.boolean().optional(),
    allowConsensusMode: z.boolean().optional(),
    allowEscalationChain: z.boolean().optional(),
    allowRepairLab: z.boolean().optional(),
    allowTaskDecomposer: z.boolean().optional(),
    allowBestOfN: z.boolean().optional(),
    allowVerifier: z.boolean().optional(),
    allowPipelineLab: z.boolean().optional(),
    allowCostEnsemble: z.boolean().optional(),
    allowRolePack: z.boolean().optional(),
    allowImageGeneration: z.boolean().optional(),
    allowHelperVision: z.boolean().optional(),
    allowTextToSpeech: z.boolean().optional(),
    allowPlugins: z.boolean().optional(),
    // Plugins caps: null = unlimited, 0 = disabled.
    maxInstalledPlugins: z.number().int().min(0).max(10_000).nullable().optional(),
    maxUserMcpServers: z.number().int().min(0).max(1_000).nullable().optional(),
    maxPluginCallsPerDay: z.number().int().min(0).max(1_000_000).nullable().optional(),
    // Daily file counts (no tokens), stored as feature rules: null = unlimited, 0 = off, omitted = unchanged,
    // 'DEFAULT' = no number of its own, so the platform default setting applies.
    maxFileGenerationsPerDay: planFilesPerDayChangeSchema.optional(),
    maxFileTransformsPerDay: planFilesPerDayChangeSchema.optional(),
    // Whole product features: ENABLED, LOCKED (upgrade offer) or HIDDEN (ADR-242).
    featureAccess: planFeatureAccessSchema.optional(),
    // The Thread allowance: per UTC month, and for the life of the account. null = no cap, 0 = none.
    maxThreadGenerationsPerMonth: planThreadAllowanceSchema.optional(),
    maxThreadGenerationsLifetime: planThreadAllowanceSchema.optional(),
    // Deep research: jobs per UTC month (null = no cap, 0 = none) and the size of one job. Omitted on
    // create = 0 jobs and STANDARD, so a new plan never gives research away.
    deepResearchJobsPerMonth: planDeepResearchJobsSchema.optional(),
    deepResearchJobSize: planDeepResearchSizeSchema.optional(),
    // Pay-as-you-go: may this plan start a job, and how long its reports are kept.
    deepResearchStartAllowed: planDeepResearchStartAllowedSchema.optional(),
    deepResearchRetentionDays: planDeepResearchRetentionSchema.optional(),
    // null = the one global price (the auth.deepResearchOveragePriceMicroUsd setting).
    deepResearchOveragePriceMicroUsd: planDeepResearchPriceSchema.optional(),
    // The most one included job may spend, micro-USD (null or omitted = the plan sets none).
    deepResearchMaxCostMicroUsdPerJob: planDeepResearchMaxCostSchema.optional(),
    // null = unlimited, 0 = video disabled (ADR-122). Ten hours is the bound.
    maxVideoSeconds: z.number().int().min(0).max(36_000).nullable().optional(),
    // Free requests per credit connector per UTC month (ADR-142). null = unlimited,
    // 0 = none. Omitted on create = 0, so a new plan never gives provider spend away.
    creditConnectorFreeRequestsPerMonth: z
      .number()
      .int()
      .min(0)
      .max(1_000_000)
      .nullable()
      .optional(),
    // The free allowance is also a money meter and a price limit (ADR-162), both integer micro-USD.
    // null = none. Omitted on create = none, so a new plan never gives provider spend away.
    creditConnectorFreeBudgetMicroUsd: z
      .number()
      .int()
      .min(0)
      .max(1_000_000_000)
      .nullable()
      .optional(),
    creditConnectorFreeMaxModelOutputMicroUsd: z
      .number()
      .int()
      .min(0)
      .max(1_000_000_000)
      .nullable()
      .optional(),
    // The share of the plan's monthly price granted as AI credit, in basis points (10000 = all of it). Omitted
    // on create = the column default; on update = unchanged. A change applies to new purchases and renewals.
    paygCreditPercentBps: z.number().int().min(0).max(BASIS_POINTS_DENOMINATOR).optional(),
    // The share of the monthly price a user may cost the platform in a month. null = the fixed ceiling below.
    // With the credit share at most 10000. Published with the next price version.
    costLimitPercentBps: z
      .number()
      .int()
      .min(0)
      .max(BASIS_POINTS_DENOMINATOR)
      .nullable()
      .optional(),
    // Per-call limits on a platform-paid call (ADR-197). null = no cap, 0 = refuse every call.
    maxInputTokensPerCall: z.number().int().min(0).max(10_000_000).nullable().optional(),
    maxOutputTokensPerCall: z.number().int().min(0).max(10_000_000).nullable().optional(),
    maxCostPerCallMicroUsd: z.number().int().min(0).max(1_000_000_000).nullable().optional(),
    // The most one user may cost the platform in a UTC month, micro-USD (REQ-QUOTA-001). null = no ceiling,
    // 0 = every platform-paid call is refused.
    monthlyProviderCostCeilingMicroUsd: z
      .number()
      .int()
      .min(0)
      .max(1_000_000_000)
      .nullable()
      .optional(),
  })
  .refine(
    (value) => {
      // Without isTrial the length alone may change (a number); the service
      // checks it against the stored plan. `null` needs isTrial: false.
      if (value.isTrial === undefined) return value.trialDurationDays !== null;
      return value.isTrial
        ? typeof value.trialDurationDays === 'number'
        : value.trialDurationDays === null;
    },
    {
      message: 'Trial plans need a length of 1 to 3650 days; other plans must have none',
      path: ['trialDurationDays'],
    },
  );

export type UpdatePlanDto = z.infer<typeof updatePlanSchema>;
