import { DeepResearchJobSize, FeatureAccessState } from '@claw/shared-types';
import { z } from 'zod';

import {
  PLAN_SHARE_INVALID_KEY,
  PLAN_SHARE_SUM_INVALID_KEY,
} from '@/constants/plan-share.constants';
import {
  PLAN_DEEP_RESEARCH_RETENTION_LIMIT,
  PAYG_CREDIT_PERCENT_BPS_MAX,
  PLAN_CALL_TOKEN_LIMIT,
  PLAN_MONTHLY_COST_CEILING_LIMIT_MICRO_USD,
  PLAN_DEEP_RESEARCH_COST_MAX,
  PLAN_DEEP_RESEARCH_COST_MIN,
  PLAN_DEEP_RESEARCH_JOBS_LIMIT,
  PLAN_DEEP_RESEARCH_PRICE_MAX_MICRO_USD,
  PLAN_DEEP_RESEARCH_PRICE_MIN_MICRO_USD,
  PLAN_FILE_CAP_UNLIMITED,
  PLAN_FILES_PER_DAY_LIMIT,
  PLAN_CREDIT_FREE_REQUESTS_LIMIT,
  PLAN_MAX_INSTALLED_PLUGINS_LIMIT,
  PLAN_MAX_PLUGIN_CALLS_PER_DAY_LIMIT,
  PLAN_MAX_USER_MCP_SERVERS_LIMIT,
  PLAN_MAX_VIDEO_SECONDS_LIMIT,
  PLAN_THREAD_ALLOWANCE_LIMIT,
  PLAN_TRIAL_MAX_DAYS,
  PLAN_TRIAL_MIN_DAYS,
} from '@/constants/plan.constants';
import { usdInputToMicroUsd } from '@/utilities/micro-usd-input.utility';

// Mirror of apps/claw-auth-service plan DTOs. Numeric inputs arrive as strings
// from controlled inputs; optional numerics are blank strings → undefined.
// Safe slug pattern (character classes only, no nested quantifiers) per the
// ReDoS lint rule.
const PLAN_SLUG = /^[a-z0-9][a-z0-9-]*[a-z0-9]$|^[a-z0-9]$/;
const NAME_MAX = 128;
const SLUG_MAX = 64;
const DESCRIPTION_MAX = 1000;

// Blank controlled-input strings collapse to undefined before coercion so an
// empty numeric field is treated as "omitted" rather than coerced to 0.
const blankToUndefined = (value: unknown): unknown =>
  typeof value === 'string' && value.trim().length === 0 ? undefined : value;

const optionalNonNegativeInt = z.preprocess(
  blankToUndefined,
  z.coerce.number().int().min(0).optional(),
);

const CREDIT_FREE_REQUESTS_INVALID_KEY = 'adminPlans.form.creditConnectorFreeRequestsInvalid';
const CREDIT_FREE_USD_INVALID_KEY = 'adminPlans.form.creditConnectorFreeUsdInvalid';
const CALL_TOKENS_INVALID_KEY = 'adminPlans.form.callLimitTokensInvalid';
const WHOLE_NUMBER_PATTERN = /^\d{1,8}$/;

/** Typed tokens -> whole number; blank/null = no cap (null); anything else invalid (undefined). */
const parseCallTokenCap = (value: unknown): number | null | undefined => {
  if (value === null || value === undefined) {
    return null;
  }
  const text = typeof value === 'number' ? String(value) : value;
  if (typeof text !== 'string') {
    return undefined;
  }
  const trimmed = text.trim();
  if (trimmed === '') {
    return null;
  }
  const parsed = WHOLE_NUMBER_PATTERN.test(trimmed) ? Number(trimmed) : Number.NaN;
  return parsed <= PLAN_CALL_TOKEN_LIMIT ? parsed : undefined;
};

// Blank / null is unlimited (null); otherwise a whole number 0..100000.
function parseCreditFreeRequests(value: unknown): number | null | undefined {
  if (value === null || blankToUndefined(value) === undefined) {
    return null;
  }
  const count = typeof value === 'string' ? Number(value) : value;
  if (
    typeof count === 'number' &&
    Number.isInteger(count) &&
    count >= 0 &&
    count <= PLAN_CREDIT_FREE_REQUESTS_LIMIT
  ) {
    return count;
  }
  return undefined;
}

// Error text is a TRANSLATION KEY, not English: the form renders it through t().
const TRIAL_DAYS_INVALID_KEY = 'adminPlans.form.trialDaysInvalid';

function parseTrialDays(value: unknown): number | null | undefined {
  if (value === null) {
    return null;
  }
  const days = typeof value === 'string' && value.trim().length > 0 ? Number(value) : value;
  if (
    typeof days === 'number' &&
    Number.isInteger(days) &&
    days >= PLAN_TRIAL_MIN_DAYS &&
    days <= PLAN_TRIAL_MAX_DAYS
  ) {
    return days;
  }
  return undefined;
}

// null on a plan that is not a trial; otherwise a whole number of days 1..3650.
const trialDaysField = z
  .custom<unknown>((value) => parseTrialDays(value) !== undefined, {
    message: TRIAL_DAYS_INVALID_KEY,
  })
  .transform((value): number | null => parseTrialDays(value) ?? null);

const THREAD_ALLOWANCE_INVALID_KEY = 'featureAccess.admin.threadAllowanceInvalid';

/** Blank/null = no cap (null); a whole number 0..100000; anything else invalid (undefined). */
function parseThreadAllowance(value: unknown): number | null | undefined {
  if (value === null || blankToUndefined(value) === undefined) {
    return null;
  }
  const count = typeof value === 'string' ? Number(value) : value;
  return typeof count === 'number' &&
    Number.isInteger(count) &&
    count >= 0 &&
    count <= PLAN_THREAD_ALLOWANCE_LIMIT
    ? count
    : undefined;
}

const threadAllowanceField = z
  .custom<unknown>((value) => parseThreadAllowance(value) !== undefined, {
    message: THREAD_ALLOWANCE_INVALID_KEY,
  })
  .transform((value): number | null => parseThreadAllowance(value) ?? null);

const DEEP_RESEARCH_JOBS_INVALID_KEY = 'deepResearchPlan.admin.jobsInvalid';

/** Blank/null = no cap (null); a whole number 0..100000; anything else invalid (undefined). */
function parseDeepResearchJobs(value: unknown): number | null | undefined {
  if (value === null || blankToUndefined(value) === undefined) {
    return null;
  }
  const count = typeof value === 'string' ? Number(value) : value;
  return typeof count === 'number' &&
    Number.isInteger(count) &&
    count >= 0 &&
    count <= PLAN_DEEP_RESEARCH_JOBS_LIMIT
    ? count
    : undefined;
}

const deepResearchJobsField = z
  .custom<unknown>((value) => parseDeepResearchJobs(value) !== undefined, {
    message: DEEP_RESEARCH_JOBS_INVALID_KEY,
  })
  .transform((value): number | null => parseDeepResearchJobs(value) ?? null);

const DEEP_RESEARCH_PRICE_INVALID_KEY = 'deepResearchPlan.admin.priceInvalid';

/** Blank = the global price (null); dollars within the global setting's bounds; anything else invalid. */
function parseDeepResearchPrice(value: unknown): number | null | undefined {
  const micro = usdInputToMicroUsd(value);
  if (micro === null || micro === undefined) {
    return micro;
  }
  return micro >= PLAN_DEEP_RESEARCH_PRICE_MIN_MICRO_USD &&
    micro <= PLAN_DEEP_RESEARCH_PRICE_MAX_MICRO_USD
    ? micro
    : undefined;
}

const DEEP_RESEARCH_COST_INVALID_KEY = 'deepResearchPlan.admin.maxCostInvalid';

/** Blank = no plan cap (null, the platform default applies); dollars within the server's bound. */
function parseDeepResearchCost(value: unknown): number | null | undefined {
  const micro = usdInputToMicroUsd(value);
  return micro === undefined ||
    micro === null ||
    (micro >= PLAN_DEEP_RESEARCH_COST_MIN && micro <= PLAN_DEEP_RESEARCH_COST_MAX)
    ? micro
    : undefined;
}

const deepResearchPriceField = z
  .custom<unknown>((value) => parseDeepResearchPrice(value) !== undefined, {
    message: DEEP_RESEARCH_PRICE_INVALID_KEY,
  })
  .transform((value): number | null => parseDeepResearchPrice(value) ?? null);

const deepResearchCostField = z
  .custom<unknown>((value) => parseDeepResearchCost(value) !== undefined, {
    message: DEEP_RESEARCH_COST_INVALID_KEY,
  })
  .transform((value): number | null => parseDeepResearchCost(value) ?? null);

const DEEP_RESEARCH_RETENTION_INVALID_KEY = 'deepResearchPlan.admin.retentionInvalid';

/** Blank = null (the plan's default); else whole days from 0 (never deleted) to the server's bound. */
const deepResearchRetentionField = z
  .string()
  .trim()
  .refine(
    (value) =>
      value === '' || (/^\d+$/u.test(value) && Number(value) <= PLAN_DEEP_RESEARCH_RETENTION_LIMIT),
    { message: DEEP_RESEARCH_RETENTION_INVALID_KEY },
  )
  .transform((value): number | null => (value === '' ? null : Number(value)));

const filesPerDayError = { error: 'adminPlans.form.filesPerDayInvalid' };
/** Blank = left out, so the platform default stays; `unlimited` = null; else a whole number up to the bound. */
const filesPerDayField = z.preprocess(
  (value: unknown): unknown => (value === PLAN_FILE_CAP_UNLIMITED ? null : blankToUndefined(value)),
  z
    .union(
      [
        z.null(),
        z.coerce
          .number()
          .int(filesPerDayError)
          .min(0, filesPerDayError)
          .max(PLAN_FILES_PER_DAY_LIMIT, filesPerDayError),
      ],
      filesPerDayError,
    )
    .optional(),
);

const shareError = { message: PLAN_SHARE_INVALID_KEY };

const featureStateField = z.nativeEnum(FeatureAccessState);

const planObjectSchema = z.object({
  featureAccess: z
    .object({
      LIVE_VIDEOS: featureStateField,
      HIGHLIGHTS: featureStateField,
      THREAD_GENERATION: featureStateField,
    })
    .optional(),
  maxThreadGenerationsPerMonth: threadAllowanceField,
  maxThreadGenerationsLifetime: threadAllowanceField,
  deepResearchJobsPerMonth: deepResearchJobsField,
  deepResearchMaxCostMicroUsdPerJob: deepResearchCostField,
  // Never set stays unsent, so saving a plan cannot invent an answer.
  deepResearchStartAllowed: z
    .boolean()
    .nullable()
    .transform((value) => value ?? undefined),
  deepResearchRetentionDays: deepResearchRetentionField,
  deepResearchJobSize: z.nativeEnum(DeepResearchJobSize),
  deepResearchOveragePriceMicroUsd: deepResearchPriceField,
  name: z
    .string()
    .min(1, 'Name is required')
    .max(NAME_MAX, `Name must be at most ${NAME_MAX} characters`),
  slug: z
    .string()
    .min(1, 'Slug is required')
    .max(SLUG_MAX, `Slug must be at most ${SLUG_MAX} characters`)
    .regex(PLAN_SLUG, 'Slug must be kebab-case'),
  description: z
    .string()
    .max(DESCRIPTION_MAX, `Description must be at most ${DESCRIPTION_MAX} characters`)
    .optional(),
  displayOrder: optionalNonNegativeInt,
  isPublic: z.boolean().optional(),
  isTrial: z.boolean(),
  trialDurationDays: trialDaysField,
  dailyTokenQuota: z.coerce.number().int().min(0, 'Daily token quota must be 0 or greater'),
  weeklyTokenQuota: optionalNonNegativeInt,
  monthlyTokenQuota: optionalNonNegativeInt,
  // A monthly FAIR-USE ceiling on total weighted provider spend, in integer
  // micro-USD — every provider, local models included. NOT the connector-credit
  // allowance, which is derived from the price and the rate below. Blank means
  // no ceiling; an explicit 0 puts every request over budget.
  // Blank is sent as null, so an administrator can take a ceiling away again.
  monthlyProviderCostCeilingMicroUsd: z.preprocess(
    (value) => (value === undefined ? value : (blankToUndefined(value) ?? null)),
    z.coerce
      .number()
      .int()
      .min(0)
      .max(PLAN_MONTHLY_COST_CEILING_LIMIT_MICRO_USD)
      .nullable()
      .optional(),
  ),
  // The share of the plan's monthly price that becomes connector credit, in
  // basis points. Bounded 0..10000 here because the database bounds it with a
  // CHECK constraint: rejecting 12000 in the form is a field error the operator
  // can fix, while letting it through is a 500 they cannot.
  paygCreditPercentBps: z.preprocess(
    blankToUndefined,
    z.coerce
      .number(shareError)
      .int(shareError)
      .min(0, shareError)
      .max(PAYG_CREDIT_PERCENT_BPS_MAX, shareError)
      .optional(),
  ),
  // The share of the monthly price that is the monthly money limit. Blank is an explicit null (the
  // fixed ceiling applies); omitted when the auth service does not send the field.
  costLimitPercentBps: z.preprocess(
    (value: unknown): unknown => (value === '' ? null : value),
    z
      .number(shareError)
      .int(shareError)
      .min(0, shareError)
      .max(PAYG_CREDIT_PERCENT_BPS_MAX, shareError)
      .nullable()
      .optional(),
  ),
  maxChatsPerDay: optionalNonNegativeInt,
  maxMessagesPerDay: optionalNonNegativeInt,
  maxWorkspaceConnections: optionalNonNegativeInt,
  maxContextPacks: optionalNonNegativeInt,
  maxMemoryItems: optionalNonNegativeInt,
  // Unlike the limits above, blank is sent as an explicit null — UNLIMITED —
  // because the column defaults to the free 60 s, so "omitted" would not mean
  // what the placeholder says. 0 switches video off (ADR-122).
  maxVideoSeconds: z.preprocess(
    (value: unknown): unknown => (blankToUndefined(value) === undefined ? null : value),
    z.union([z.null(), z.coerce.number().int().min(0).max(PLAN_MAX_VIDEO_SECONDS_LIMIT)]),
  ),
  // Plugin caps. Blank is an explicit null (unlimited), 0 disables; the column
  // defaults to the Free value, so "omitted" would not mean what the placeholder says.
  maxInstalledPlugins: z.preprocess(
    (value: unknown): unknown => (blankToUndefined(value) === undefined ? null : value),
    z.union([z.null(), z.coerce.number().int().min(0).max(PLAN_MAX_INSTALLED_PLUGINS_LIMIT)]),
  ),
  maxUserMcpServers: z.preprocess(
    (value: unknown): unknown => (blankToUndefined(value) === undefined ? null : value),
    z.union([z.null(), z.coerce.number().int().min(0).max(PLAN_MAX_USER_MCP_SERVERS_LIMIT)]),
  ),
  // Metered plugin calls per day. Blank is an explicit null (unlimited); 0 disables.
  maxPluginCallsPerDay: z.preprocess(
    (value: unknown): unknown => (blankToUndefined(value) === undefined ? null : value),
    z.union([z.null(), z.coerce.number().int().min(0).max(PLAN_MAX_PLUGIN_CALLS_PER_DAY_LIMIT)]),
  ),
  maxFileGenerationsPerDay: filesPerDayField,
  maxFileTransformsPerDay: filesPerDayField,
  // Free requests per credit connector per month. Blank is an explicit null
  // (unlimited); 0 turns the allowance off. Error text is a translation key.
  creditConnectorFreeRequestsPerMonth: z
    .custom<unknown>((value) => parseCreditFreeRequests(value) !== undefined, {
      message: CREDIT_FREE_REQUESTS_INVALID_KEY,
    })
    .transform((value): number | null => parseCreditFreeRequests(value) ?? null),
  // The free allowance's money meter and model price limit, typed in dollars and sent as integer
  // micro-USD. Blank is none (null).
  creditConnectorFreeBudgetMicroUsd: z
    .custom<unknown>((value) => usdInputToMicroUsd(value) !== undefined, {
      message: CREDIT_FREE_USD_INVALID_KEY,
    })
    .transform((value): number | null => usdInputToMicroUsd(value) ?? null),
  creditConnectorFreeMaxModelOutputMicroUsd: z
    .custom<unknown>((value) => usdInputToMicroUsd(value) !== undefined, {
      message: CREDIT_FREE_USD_INVALID_KEY,
    })
    .transform((value): number | null => usdInputToMicroUsd(value) ?? null),
  // Per-call limits on a platform-paid call (ADR-197). Blank is an explicit null (no cap) so an
  // operator can lift a cap; 0 refuses every call.
  maxInputTokensPerCall: z
    .custom<unknown>((value) => parseCallTokenCap(value) !== undefined, {
      message: CALL_TOKENS_INVALID_KEY,
    })
    .transform((value): number | null => parseCallTokenCap(value) ?? null),
  maxOutputTokensPerCall: z
    .custom<unknown>((value) => parseCallTokenCap(value) !== undefined, {
      message: CALL_TOKENS_INVALID_KEY,
    })
    .transform((value): number | null => parseCallTokenCap(value) ?? null),
  maxCostPerCallMicroUsd: z
    .custom<unknown>((value) => usdInputToMicroUsd(value) !== undefined, {
      message: CREDIT_FREE_USD_INVALID_KEY,
    })
    .transform((value): number | null => usdInputToMicroUsd(value) ?? null),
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
});

/** Credit and money limit together may never be more than the whole price. */
const checkShareSum = (
  value: { paygCreditPercentBps?: number; costLimitPercentBps?: number | null },
  context: z.RefinementCtx,
): void => {
  const total = (value.paygCreditPercentBps ?? 0) + (value.costLimitPercentBps ?? 0);
  if (total > PAYG_CREDIT_PERCENT_BPS_MAX) {
    context.addIssue({
      code: 'custom',
      path: ['costLimitPercentBps'],
      message: PLAN_SHARE_SUM_INVALID_KEY,
    });
  }
};

export const createPlanSchema = planObjectSchema.superRefine(checkShareSum);

export type CreatePlanForm = z.infer<typeof createPlanSchema>;

export const updatePlanSchema = planObjectSchema.partial().superRefine(checkShareSum);

export type UpdatePlanForm = z.infer<typeof updatePlanSchema>;
