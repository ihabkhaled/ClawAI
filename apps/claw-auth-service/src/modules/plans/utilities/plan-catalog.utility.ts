import {
  type PlanCatalogEntry,
  type PlanFeatureRuleView,
  type PlanPriceVersionView,
} from '../types/plan-catalog.types';
import { type Plan, type PlanFeatureRule, type PlanPriceVersion } from '../../../generated/prisma';
import { toPlanFeatureFields } from './plan-feature-access.utility';

export function toPriceVersionView(price: PlanPriceVersion): PlanPriceVersionView {
  return {
    id: price.id,
    planId: price.planId,
    billingInterval: price.billingInterval,
    currency: price.currency,
    amountMinor: price.amountMinor,
    version: price.version,
    isActive: price.isActive,
    effectiveFrom: price.effectiveFrom,
    retiredAt: price.retiredAt,
    createdAt: price.createdAt,
  };
}

export function toFeatureRuleView(rule: PlanFeatureRule): PlanFeatureRuleView {
  return {
    feature: rule.feature,
    accessMode: rule.accessMode,
    limit: rule.limit,
    window: rule.window,
  };
}

/**
 * Projects a Plan row onto the billing view.
 *
 * Written as an explicit field list rather than a spread on purpose. A spread
 * would silently publish every column added to the Plan model in future — and
 * the very next such column, `monthlyProviderCostCeilingMicroUsd`, is a margin
 * control that must never leave the auth service.
 *
 * `paygCreditPercentBps` IS published, deliberately. It is a ratio the customer
 * is promised, not a cost we absorb: the pricing page has to be able to say
 * "30% of what you pay becomes connector credit", and it cannot without it.
 *
 * The Deep research fields and the overage price (the plan's own, else the global one) are published only when `deepResearchPublic` is true (the
 * `deep_research.public` setting): until the feature launches no plan card may mention it.
 * After the Deep research price cutover (`olderRuleOver`) the plan's count is served as 0 and no flat
 * price is served, so no card or page keeps promising included jobs.
 * Once the newer price rule is in force (`wallet` set) the catalogue says who pays as they go and how long
 * reports are kept.
 * The plan's per-job spending cap is never published: it is our own cost limit, not a customer promise.
 */
export function toCatalogEntry(
  plan: Plan,
  prices: PlanPriceVersionView[],
  features: PlanFeatureRuleView[],
  deepResearchPublic = false,
  deepResearchOveragePriceMicroUsd = 0,
  olderRuleOver = false,
  wallet: { retentionDays: number | null } | null = null,
): PlanCatalogEntry {
  const {
    deepResearchJobsPerMonth,
    deepResearchJobSize,
    deepResearchOveragePriceMicroUsd: planPriceMicroUsd,
    deepResearchMaxCostMicroUsdPerJob: _internalCap,
    deepResearchStartAllowed: startAllowed,
    deepResearchRetentionDays: _ownRetention,
    ...featureFields
  } = toPlanFeatureFields(plan);
  return {
    id: plan.id,
    slug: plan.slug,
    name: plan.name,
    description: plan.description,
    displayOrder: plan.displayOrder,
    isDefault: plan.isDefault,
    isPopular: plan.isPopular,
    allowedCostClasses: [...plan.allowedCostClasses],
    isPublic: plan.isPublic,
    isActive: plan.isActive,
    currency: plan.currency,
    isTrial: plan.isTrial,
    trialDurationDays: plan.trialDurationDays,
    paygCreditPercentBps: plan.paygCreditPercentBps,
    dailyTokenQuota: plan.dailyTokenQuota,
    weeklyTokenQuota: plan.weeklyTokenQuota,
    monthlyTokenQuota: plan.monthlyTokenQuota,
    maxChatsPerDay: plan.maxChatsPerDay,
    maxMessagesPerDay: plan.maxMessagesPerDay,
    maxWorkspaceConnections: plan.maxWorkspaceConnections,
    maxContextPacks: plan.maxContextPacks,
    maxMemoryItems: plan.maxMemoryItems,
    maxVideoSeconds: plan.maxVideoSeconds,
    maxInstalledPlugins: plan.maxInstalledPlugins,
    maxUserMcpServers: plan.maxUserMcpServers,
    maxPluginCallsPerDay: plan.maxPluginCallsPerDay,
    ...featureFields,
    ...(deepResearchPublic
      ? {
          deepResearchJobsPerMonth: olderRuleOver ? 0 : deepResearchJobsPerMonth,
          deepResearchJobSize,
          // The price this plan pays: its own when set, else the one global price.
          deepResearchOveragePriceMicroUsd: olderRuleOver
            ? 0
            : (planPriceMicroUsd ?? deepResearchOveragePriceMicroUsd),
        }
      : {}),
    ...(deepResearchPublic && wallet !== null
      ? {
          // The plan switch never opens Free or a trial (the start policy says the same).
          deepResearchPayAsYouGo: startAllowed === true && !plan.isDefault && !plan.isTrial,
          deepResearchRetentionDays: wallet.retentionDays,
        }
      : {}),
    creditConnectorFreeRequestsPerMonth: plan.creditConnectorFreeRequestsPerMonth,
    featureGates: {
      allowCompareMode: plan.allowCompareMode,
      allowJudgeMode: plan.allowJudgeMode,
      allowResearchMode: plan.allowResearchMode,
      allowCriticReview: plan.allowCriticReview,
      allowWorkspaces: plan.allowWorkspaces,
      allowMemory: plan.allowMemory,
      allowContextPacks: plan.allowContextPacks,
      allowConsensusMode: plan.allowConsensusMode,
      allowEscalationChain: plan.allowEscalationChain,
      allowRepairLab: plan.allowRepairLab,
      allowTaskDecomposer: plan.allowTaskDecomposer,
      allowBestOfN: plan.allowBestOfN,
      allowVerifier: plan.allowVerifier,
      allowPipelineLab: plan.allowPipelineLab,
      allowCostEnsemble: plan.allowCostEnsemble,
      allowRolePack: plan.allowRolePack,
      allowImageGeneration: plan.allowImageGeneration,
      allowHelperVision: plan.allowHelperVision,
      allowTextToSpeech: plan.allowTextToSpeech,
      allowPlugins: plan.allowPlugins,
    },
    prices,
    features,
  };
}
