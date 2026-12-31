import { BASIS_POINTS_DENOMINATOR } from '@claw/shared-constants';
import { DeepResearchJobSize, FeatureAccessState } from '@claw/shared-types';

import type { EntitlementFeatureGates, PlanFormState } from '@/types/plan.types';

/** 10000 bps = 100%. The database enforces the same bound with a CHECK constraint. */
export const PAYG_CREDIT_PERCENT_BPS_MAX = BASIS_POINTS_DENOMINATOR;

/**
 * 30% (3000 bps), the rate every seeded entry-tier plan carries.
 *
 * A default is safe here in a way a default credit AMOUNT never was: a rate
 * grants nothing on its own, and multiplied by a new plan's $0 price it stays
 * $0 until an operator publishes a price deliberately.
 */
export const PAYG_CREDIT_PERCENT_DEFAULT = '30';

// Default state for a brand-new plan in the PlanForm. Numeric inputs are kept
// as strings (controlled inputs) and coerced by the Zod schema on submit.
// What a NEW trial plan starts with in the form. Not a limit: the owner can set any
// whole number of days in the range below, per plan (ADR-140).
export const PLAN_TRIAL_DURATION_DAYS = 30;
export const PLAN_TRIAL_MIN_DAYS = 1;
export const PLAN_TRIAL_MAX_DAYS = 3650;

export const PLAN_FORM_DEFAULTS: PlanFormState = {
  name: '',
  slug: '',
  description: '',
  displayOrder: '0',
  isPublic: true,
  isTrial: false,
  // A new plan switches no product feature off and sets no Thread cap (the server's defaults).
  featureAccess: {
    LIVE_VIDEOS: FeatureAccessState.ENABLED,
    HIGHLIGHTS: FeatureAccessState.ENABLED,
    THREAD_GENERATION: FeatureAccessState.ENABLED,
  },
  maxThreadGenerationsPerMonth: '',
  maxThreadGenerationsLifetime: '',
  // A new plan includes no Deep research until an administrator decides (the server's default).
  deepResearchJobsPerMonth: '0',
  deepResearchMaxCostPerJob: '',
  deepResearchStartAllowed: null,
  deepResearchRetentionDays: '',
  deepResearchJobSize: DeepResearchJobSize.STANDARD,
  // Blank = the plan uses the one global price (the server's default).
  deepResearchOveragePriceUsd: '',
  trialDurationDays: String(PLAN_TRIAL_DURATION_DAYS),
  dailyTokenQuota: '100000',
  weeklyTokenQuota: '',
  monthlyTokenQuota: '',
  // Blank, not a number: a new plan carries no fair-use ceiling on total
  // weighted spend until an operator sets one deliberately.
  monthlyProviderCostCeilingMicroUsd: '',
  creditSharePercent: PAYG_CREDIT_PERCENT_DEFAULT,
  // Hidden until a loaded plan carries the field: see PlanView.costLimitPercentBps.
  costLimitSharePercent: null,
  maxChatsPerDay: '',
  maxMessagesPerDay: '',
  maxWorkspaceConnections: '',
  maxContextPacks: '',
  maxMemoryItems: '',
  // The free allowance, not blank: blank means unlimited video (ADR-122).
  maxVideoSeconds: '60',
  // Plugins are on for every plan: a new plan starts with the Free caps (5 installs,
  // 0 own servers), never blank, because blank means unlimited.
  maxInstalledPlugins: '5',
  maxUserMcpServers: '0',
  // The Free daily plugin-call allowance. Blank would mean unlimited.
  maxPluginCallsPerDay: '25',
  // Blank: the platform default for this plan, set in the auth settings.
  maxFileGenerationsPerDay: '',
  maxFileTransformsPerDay: '',
  // Mirrors the server default (2). Blank would mean unlimited.
  creditConnectorFreeRequestsPerMonth: '2',
  // A new plan has no meter and no price limit, so it never gives provider spend away by omission.
  creditConnectorFreeBudgetUsd: '',
  creditConnectorFreeMaxModelOutputUsd: '',
  // Blank = no per-call cap (ADR-197); the Free..Unlimited values are seeded, not defaulted here.
  maxInputTokensPerCall: '',
  maxOutputTokensPerCall: '',
  maxCostPerCallUsd: '',
  allowCompareMode: true,
  allowJudgeMode: true,
  allowResearchMode: true,
  allowCriticReview: true,
  allowWorkspaces: true,
  allowMemory: true,
  allowContextPacks: true,
  allowConsensusMode: true,
  allowEscalationChain: true,
  allowRepairLab: true,
  allowTaskDecomposer: true,
  allowBestOfN: true,
  allowVerifier: true,
  allowPipelineLab: true,
  allowCostEnsemble: true,
  allowRolePack: true,
  // Paid media is opt-in on a new plan, matching the database default: a new
  // plan must never start generating images before an operator says so.
  allowImageGeneration: false,
  allowHelperVision: false,
  allowTextToSpeech: false,
  // Unlike the media half, plugins are ON by default, matching the database default.
  allowPlugins: true,
};

export const DISABLED_PLAN_FEATURE_GATES: EntitlementFeatureGates = {
  allowCompareMode: false,
  allowJudgeMode: false,
  allowResearchMode: false,
  allowCriticReview: false,
  allowWorkspaces: false,
  allowMemory: false,
  allowContextPacks: false,
  allowConsensusMode: false,
  allowEscalationChain: false,
  allowRepairLab: false,
  allowTaskDecomposer: false,
  allowBestOfN: false,
  allowVerifier: false,
  allowPipelineLab: false,
  allowCostEnsemble: false,
  allowRolePack: false,
  allowImageGeneration: false,
  allowHelperVision: false,
  allowTextToSpeech: false,
  allowPlugins: false,
};

// Feature-gate toggle field names rendered as Switches in the PlanForm and as
// badges on the user-facing plan card. Each entry carries the EntitlementFeatureGates
// key plus the i18n label key so neither the form nor the card hardcodes strings.
export const PLAN_FEATURE_GATE_FIELDS: ReadonlyArray<{
  field: keyof EntitlementFeatureGates;
  labelKey: string;
}> = [
  { field: 'allowCompareMode', labelKey: 'adminPlans.gate.allowCompareMode' },
  { field: 'allowJudgeMode', labelKey: 'adminPlans.gate.allowJudgeMode' },
  { field: 'allowResearchMode', labelKey: 'adminPlans.gate.allowResearchMode' },
  { field: 'allowCriticReview', labelKey: 'adminPlans.gate.allowCriticReview' },
  { field: 'allowWorkspaces', labelKey: 'adminPlans.gate.allowWorkspaces' },
  { field: 'allowMemory', labelKey: 'adminPlans.gate.allowMemory' },
  { field: 'allowContextPacks', labelKey: 'adminPlans.gate.allowContextPacks' },
  { field: 'allowConsensusMode', labelKey: 'adminPlans.gate.allowConsensusMode' },
  { field: 'allowEscalationChain', labelKey: 'adminPlans.gate.allowEscalationChain' },
  { field: 'allowRepairLab', labelKey: 'adminPlans.gate.allowRepairLab' },
  { field: 'allowTaskDecomposer', labelKey: 'adminPlans.gate.allowTaskDecomposer' },
  { field: 'allowBestOfN', labelKey: 'adminPlans.gate.allowBestOfN' },
  { field: 'allowVerifier', labelKey: 'adminPlans.gate.allowVerifier' },
  { field: 'allowPipelineLab', labelKey: 'adminPlans.gate.allowPipelineLab' },
  { field: 'allowCostEnsemble', labelKey: 'adminPlans.gate.allowCostEnsemble' },
  { field: 'allowRolePack', labelKey: 'adminPlans.gate.allowRolePack' },
  { field: 'allowImageGeneration', labelKey: 'adminPlans.gate.allowImageGeneration' },
  { field: 'allowHelperVision', labelKey: 'adminPlans.gate.allowHelperVision' },
  { field: 'allowTextToSpeech', labelKey: 'adminPlans.gate.allowTextToSpeech' },
  { field: 'allowPlugins', labelKey: 'pluginsAccess.planGate.allowPlugins' },
];

/** Upper bound on the plan editor's video length, matching the auth-service DTO (ten hours). */
/** The most Threads a plan may include, per month or in total (auth's DTO bound). */
export const PLAN_THREAD_ALLOWANCE_LIMIT = 100_000;

// invariant(db-column): the CHECK's own bound on a plan's report retention, in days.
export const PLAN_DEEP_RESEARCH_RETENTION_LIMIT = 3650;

// invariant(db-column): the most Deep research jobs a plan may include in a month, matching auth's DTO bound; a field bound, never a plan's own number.
export const PLAN_DEEP_RESEARCH_JOBS_LIMIT = 100_000;

// invariant(db-column): the lowest per-plan Deep research price in micro-USD, matching auth's DTO and the global setting; a field bound, never a price.
export const PLAN_DEEP_RESEARCH_PRICE_MIN_MICRO_USD = 100_000;

// invariant(db-column): the highest per-plan Deep research price in micro-USD, matching auth's DTO and the global setting; a field bound, never a price.
export const PLAN_DEEP_RESEARCH_PRICE_MAX_MICRO_USD = 50_000_000;

/** The research scope of the generic settings API, which already serves the numbers behind each Deep research job size. */
export const RESEARCH_SETTINGS_SCOPE = 'research';
// invariant(db-column): the lowest and highest money cap one included Deep research job may carry, matching auth's DTO bound (micro-USD); a field bound, never a plan's own number.
export const PLAN_DEEP_RESEARCH_COST_MIN = 100_000;
// invariant(db-column): the upper bound of the same field bound ($50), matching auth's CHECK.
export const PLAN_DEEP_RESEARCH_COST_MAX = 50_000_000;

export const PLAN_MAX_VIDEO_SECONDS_LIMIT = 36_000;

/** Upper bounds on the plugin caps, matching the auth-service DTOs. */
export const PLAN_MAX_INSTALLED_PLUGINS_LIMIT = 10_000;
export const PLAN_MAX_USER_MCP_SERVERS_LIMIT = 1_000;
export const PLAN_MAX_PLUGIN_CALLS_PER_DAY_LIMIT = 1_000_000;

// invariant(wire): the highest files-per-day cap the auth-service DTO accepts; a field bound, not a plan's number.
export const PLAN_FILES_PER_DAY_LIMIT = 100_000;

/** The two files-per-day caps of a plan, in the order the form shows them. */
export const PLAN_FILE_CAP_FIELDS = [
  'maxFileGenerationsPerDay',
  'maxFileTransformsPerDay',
] as const;

/** Form value for "no cap". Blank means something else there: the platform default. */
export const PLAN_FILE_CAP_UNLIMITED = 'unlimited';

/** What an update sends to drop a plan's own cap and return to the platform default. */
export const PLAN_FILE_CAP_DEFAULT = 'DEFAULT';

/** Upper bound on free credit-connector requests per month, matching the auth-service DTO. */
export const PLAN_CREDIT_FREE_REQUESTS_LIMIT = 100_000;

/** The schema reports the dollar fields under the API's micro-USD names; this maps each form field to it. */
export const PLAN_FORM_ERROR_ALIASES: Readonly<Record<string, string>> = {
  creditConnectorFreeBudgetUsd: 'creditConnectorFreeBudgetMicroUsd',
  creditConnectorFreeMaxModelOutputUsd: 'creditConnectorFreeMaxModelOutputMicroUsd',
  maxCostPerCallUsd: 'maxCostPerCallMicroUsd',
  creditSharePercent: 'paygCreditPercentBps',
  costLimitSharePercent: 'costLimitPercentBps',
};

/** Upper bound on the per-call token caps, matching the auth-service DTOs. */
export const PLAN_CALL_TOKEN_LIMIT = 10_000_000;

// invariant(wire): the bound of the auth-service plan DTO for the monthly cost ceiling, micro-USD ($1,000).
export const PLAN_MONTHLY_COST_CEILING_LIMIT_MICRO_USD = 1_000_000_000;

/** Text fields whose blank means "none": an update sends null to clear them. */
export const PLAN_CLEARABLE_FIELDS = [
  'description',
  'weeklyTokenQuota',
  'monthlyTokenQuota',
  'maxChatsPerDay',
  'maxMessagesPerDay',
  'maxWorkspaceConnections',
  'maxContextPacks',
  'maxMemoryItems',
] as const;
