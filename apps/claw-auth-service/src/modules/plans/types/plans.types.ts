import { type DeepResearchJobSize, type FeatureAccessMap } from '@claw/shared-types';
import {
  type EntitlementGrantType,
  type Plan,
  type PlanFeatureRule,
  type PlanLifecycleStatus,
  type PlanModelAccess,
  type PlanModelAccessMode,
  type PlanPriceVersion,
} from '../../../generated/prisma';

// Prisma Plan joined with its model-access rows — the shape repositories
// return and services map to PlanView.
export type PlanWithAccess = Plan & {
  modelAccess: PlanModelAccess[];
  featureRules?: PlanFeatureRule[];
  /** The price version of the assignment in force; absent for a plan read without a user. */
  pinnedPrice?: PlanPriceVersion | null;
};

export type PlanTermsInForce = {
  priceVersion: number;
  monthlyCreditMicroUsd: bigint;
  monthlyCostLimitMicroUsd: bigint | null;
};

export type PlanCreditTerms = {
  pinnedPriceVersionId: string | null;
  priceVersion: number | null;
  monthlyBaseMinor: number;
  creditPercentBps: number;
};

export type PlanFeatureGates = {
  allowCompareMode: boolean;
  allowJudgeMode: boolean;
  allowResearchMode: boolean;
  allowCriticReview: boolean;
  allowWorkspaces: boolean;
  allowMemory: boolean;
  allowContextPacks: boolean;
  allowConsensusMode: boolean;
  allowEscalationChain: boolean;
  allowRepairLab: boolean;
  allowTaskDecomposer: boolean;
  allowBestOfN: boolean;
  allowVerifier: boolean;
  allowPipelineLab: boolean;
  allowCostEnsemble: boolean;
  allowRolePack: boolean;
  allowImageGeneration: boolean;
  allowHelperVision: boolean;
  allowTextToSpeech: boolean;
  allowPlugins: boolean;
};

export type PlanModelAccessView = {
  provider: string;
  model: string;
  isAllowed: boolean;
  allowAsPrimary: boolean;
  allowAsFallback: boolean;
  allowAsJudge: boolean;
  allowInCompare: boolean;
  dailyTokenLimitOverride: number | null;
};

export type PlanView = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  priceMonthly: number | null;
  priceYearly: number | null;
  currency: string | null;
  displayOrder: number;
  /** The plan a new signup is granted. */
  isDefault: boolean;
  /** The plan the public pricing page badges "Most popular". */
  isPopular: boolean;
  isActive: boolean;
  isPublic: boolean;
  isTrial: boolean;
  trialDurationDays: number | null;
  lifecycleStatus: PlanLifecycleStatus;
  replacementPlanId: string | null;
  retiredAt: Date | null;
  dailyTokenQuota: number;
  weeklyTokenQuota: number | null;
  monthlyTokenQuota: number | null;
  maxChatsPerDay: number | null;
  maxMessagesPerDay: number | null;
  maxWorkspaceConnections: number | null;
  maxContextPacks: number | null;
  maxMemoryItems: number | null;
  /** Longest video processed, in seconds. Null = unlimited, 0 = disabled. */
  maxVideoSeconds: number | null;
  /** Plugins: installs and own MCP servers. Null = unlimited, 0 = disabled. */
  maxInstalledPlugins: number | null;
  maxUserMcpServers: number | null;
  /** Plugin tool calls per UTC day. Null = unlimited, 0 = disabled. */
  maxPluginCallsPerDay: number | null;
  /** Daily file counts from the plan's feature rules. Absent = no rule, the registry default applies. */
  maxFileGenerationsPerDay?: number | null;
  maxFileTransformsPerDay?: number | null;
  /** ENABLED, LOCKED (upgrade offer) or HIDDEN per product feature (ADR-242). */
  featureAccess: FeatureAccessMap;
  /** Thread generations per UTC month. Null = no monthly cap, 0 = none. */
  maxThreadGenerationsPerMonth: number | null;
  /** Thread generations for the life of the account. Null = no such cap, 0 = none. */
  maxThreadGenerationsLifetime: number | null;
  /** Deep research jobs per UTC month (null = no cap, 0 = none) and how much work one job may do. */
  deepResearchJobsPerMonth: number | null;
  deepResearchJobSize: DeepResearchJobSize;
  /** Price of one job above the monthly count, micro-USD. Null = the global price. */
  deepResearchOveragePriceMicroUsd: number | null;
  /** The most one included job may spend, micro-USD. Null = the plan sets none (ADR-311). */
  deepResearchMaxCostMicroUsdPerJob: number | null;
  /** Pay-as-you-go: may the plan start a job (null = not filled yet). */
  deepResearchStartAllowed: boolean | null;
  /** Days a report is kept: 0 = never deleted; null = the setting of that system plan. */
  deepResearchRetentionDays: number | null;
  /** Free requests per credit connector per UTC month (ADR-142). Null = unlimited, 0 = none. */
  creditConnectorFreeRequestsPerMonth: number | null;
  creditConnectorFreeBudgetMicroUsd: number | null;
  creditConnectorFreeMaxModelOutputMicroUsd: number | null;
  /** Per-call limits on a platform-paid call (ADR-197). Null = no cap, 0 = refuse every call. */
  maxInputTokensPerCall: number | null;
  maxOutputTokensPerCall: number | null;
  maxCostPerCallMicroUsd: number | null;
  /** Monthly fair-use ceiling on weighted provider spend. Null = no ceiling. */
  monthlyProviderCostCeilingMicroUsd: number | null;
  /** Share of the monthly price granted as connector credit, in basis points. */
  paygCreditPercentBps: number;
  costLimitPercentBps: number | null;
  allowCompareMode: boolean;
  allowJudgeMode: boolean;
  allowResearchMode: boolean;
  allowCriticReview: boolean;
  allowWorkspaces: boolean;
  allowMemory: boolean;
  allowContextPacks: boolean;
  allowConsensusMode: boolean;
  allowEscalationChain: boolean;
  allowRepairLab: boolean;
  allowTaskDecomposer: boolean;
  allowBestOfN: boolean;
  allowVerifier: boolean;
  allowPipelineLab: boolean;
  allowCostEnsemble: boolean;
  allowRolePack: boolean;
  allowImageGeneration: boolean;
  allowHelperVision: boolean;
  allowTextToSpeech: boolean;
  allowPlugins: boolean;
  modelAccessMode: PlanModelAccessMode;
  allowedCostClasses: string[];
  modelAccess: PlanModelAccessView[];
  createdAt: Date;
  updatedAt: Date;
};

export type CreatePlanData = {
  name: string;
  slug: string;
  description?: string;
  priceMonthly?: number;
  priceYearly?: number;
  currency?: string;
  displayOrder?: number;
  isPublic?: boolean;
  isTrial?: boolean;
  trialDurationDays?: number | null;
  dailyTokenQuota: number;
  weeklyTokenQuota?: number;
  monthlyTokenQuota?: number;
  maxChatsPerDay?: number;
  maxMessagesPerDay?: number;
  maxWorkspaceConnections?: number;
  maxContextPacks?: number;
  maxMemoryItems?: number;
  maxVideoSeconds?: number | null;
  maxInstalledPlugins?: number | null;
  maxUserMcpServers?: number | null;
  maxPluginCallsPerDay?: number | null;
  maxFileGenerationsPerDay?: number | null;
  maxFileTransformsPerDay?: number | null;
  featureAccess?: Partial<FeatureAccessMap>;
  maxThreadGenerationsPerMonth?: number | null;
  maxThreadGenerationsLifetime?: number | null;
  deepResearchJobsPerMonth?: number | null;
  deepResearchJobSize?: DeepResearchJobSize;
  deepResearchOveragePriceMicroUsd?: number | null;
  deepResearchMaxCostMicroUsdPerJob?: number | null;
  deepResearchStartAllowed?: boolean | null;
  deepResearchRetentionDays?: number | null;
  creditConnectorFreeRequestsPerMonth?: number | null;
  creditConnectorFreeBudgetMicroUsd?: number | null;
  creditConnectorFreeMaxModelOutputMicroUsd?: number | null;
  maxInputTokensPerCall?: number | null;
  maxOutputTokensPerCall?: number | null;
  maxCostPerCallMicroUsd?: number | null;
  monthlyProviderCostCeilingMicroUsd?: number | null;
  allowCompareMode?: boolean;
  allowJudgeMode?: boolean;
  allowResearchMode?: boolean;
  allowCriticReview?: boolean;
  allowWorkspaces?: boolean;
  allowMemory?: boolean;
  allowContextPacks?: boolean;
  allowConsensusMode?: boolean;
  allowEscalationChain?: boolean;
  allowRepairLab?: boolean;
  allowTaskDecomposer?: boolean;
  allowBestOfN?: boolean;
  allowVerifier?: boolean;
  allowPipelineLab?: boolean;
  allowCostEnsemble?: boolean;
  allowRolePack?: boolean;
  allowImageGeneration?: boolean;
  allowHelperVision?: boolean;
  allowTextToSpeech?: boolean;
  allowPlugins?: boolean;
};

export type UpdatePlanData = Partial<Omit<CreatePlanData, 'slug'>>;

/** How the assignment in force was obtained, for the PAYG billing-mode decision. */
export type EffectiveAssignmentProvenance = {
  grantType: EntitlementGrantType;
  isTrial: boolean;
};

export type ActiveTrialState = {
  isTrial: boolean;
  expiresAt: Date | null;
};

export type PlanRetirementResult = {
  sourcePlanId: string;
  replacementPlanId: string;
  migratedAssignments: number;
  billingPending: number;
  alreadyRetired: boolean;
};

/** Where the users of a retired plan go. */
export type RetirementMove = {
  sourcePlanId: string;
  replacementPlanId: string;
  planPriceVersionId: string | null;
};

export type PendingPlanRetirementMigration = {
  id: string;
  userId: string;
  sourcePlanId: string;
  replacementPlanId: string;
  replacementPlanSlug: string;
  sourceSubscriptionId: string;
};

/** What the admin "Add trial days" action reports back. */
export type AddTrialDaysResult = {
  userId: string;
  /** The trial's new end, ISO-8601. */
  expiresAt: string;
  /** Whole days from now to `expiresAt`, rounded up. */
  daysRemaining: number;
};

/** The parts of a plan's price given back as credit and allowed as provider cost, in basis points. */
export type PlanPriceShares = Pick<PlanView, 'paygCreditPercentBps' | 'costLimitPercentBps'>;

/** One plan a paid subscription has been on, from `at`. */
export type PaidPlanChange = { at: Date; plan: PlanWithAccess };
