import { DeepResearchJobSize, FeatureAccessState, ProductFeature } from '@claw/shared-types';
import { z } from 'zod';

// The price is validated as a NON-NEGATIVE INTEGER before it is allowed to
// become a charge.
//
// This is not defensive paranoia about our own service. A float here would
// silently produce a fractional charge; a negative would produce a refund
// disguised as a purchase. Whatever the cause — a schema drift, a bad
// migration, a compromised hop — the checkout must fail rather than charge a
// number it does not understand.
const priceVersionSchema = z.object({
  id: z.string().min(1).max(64),
  planId: z.string().min(1).max(64),
  billingInterval: z.string().min(1).max(32),
  currency: z.string().length(3),
  amountMinor: z.number().int().nonnegative(),
  version: z.number().int().positive(),
  isActive: z.boolean(),
});

const featureRuleSchema = z.object({
  feature: z.string().min(1).max(64),
  accessMode: z.string().min(1).max(32),
  limit: z.number().int().nonnegative().nullable(),
  window: z.string().max(32).nullable(),
});

// null means unlimited, 0 means disabled. Both are valid; neither is coerced.
const quotaSchema = z.number().int().nonnegative().nullable();

const featureGatesSchema = z.object({
  allowCompareMode: z.boolean(),
  allowJudgeMode: z.boolean(),
  allowResearchMode: z.boolean(),
  allowCriticReview: z.boolean(),
  allowWorkspaces: z.boolean(),
  allowMemory: z.boolean(),
  allowContextPacks: z.boolean(),
  allowConsensusMode: z.boolean(),
  allowEscalationChain: z.boolean(),
  allowRepairLab: z.boolean(),
  allowTaskDecomposer: z.boolean(),
  allowBestOfN: z.boolean(),
  allowVerifier: z.boolean(),
  allowPipelineLab: z.boolean(),
  allowCostEnsemble: z.boolean(),
  allowRolePack: z.boolean(),
});

const featureStateSchema = z.enum(FeatureAccessState).optional();

// Which whole features a plan includes, for the plan cards (ADR-242). This is display data: no
// charge is derived from it, and auth-service is what enforces it.
const featureAccessSchema = z.object({
  [ProductFeature.LIVE_VIDEOS]: featureStateSchema,
  [ProductFeature.HIGHLIGHTS]: featureStateSchema,
  [ProductFeature.THREAD_GENERATION]: featureStateSchema,
});

const catalogEntrySchema = z.object({
  id: z.string().min(1).max(64),
  slug: z.string().min(1).max(64),
  name: z.string().min(1).max(128),
  description: z.string().max(1024).nullable(),
  displayOrder: z.number().int(),
  isDefault: z.boolean(),
  dailyTokenQuota: quotaSchema,
  weeklyTokenQuota: quotaSchema,
  monthlyTokenQuota: quotaSchema,
  maxChatsPerDay: quotaSchema,
  maxMessagesPerDay: quotaSchema,
  maxWorkspaceConnections: quotaSchema,
  maxContextPacks: quotaSchema,
  maxMemoryItems: quotaSchema,
  // Optional: an older auth-service sends none, and the card then draws no feature line.
  featureAccess: featureAccessSchema.optional(),
  maxThreadGenerationsPerMonth: quotaSchema.optional(),
  maxThreadGenerationsLifetime: quotaSchema.optional(),
  // Deep research (display only): jobs per month (null = no cap, 0 = none), the size of one job and,
  // once auth publishes it, the price of a job past the count in micro-USD. Auth leaves them out until
  // the feature has launched; an unknown size reads as absent instead of failing the whole catalogue.
  deepResearchJobsPerMonth: quotaSchema.optional(),
  deepResearchJobSize: z.enum(DeepResearchJobSize).optional().catch(undefined),
  deepResearchOveragePriceMicroUsd: z
    .number()
    .int()
    .min(0)
    .max(1_000_000_000_000)
    .nullable()
    .optional(),
  // Sent once Deep research is paid from credit: may this plan start a job, and the days a report is kept.
  deepResearchPayAsYouGo: z.boolean().optional().catch(undefined),
  deepResearchRetentionDays: z.number().int().nonnegative().nullable().optional().catch(undefined),
  featureGates: featureGatesSchema,
  // The connector-credit RATE, in basis points, so the billing page can show
  // what a plan grants each month the same way the public pricing page does.
  //
  // Optional and defaulted to 0: an auth service that has not shipped the
  // column simply omits it, and the card then renders "no connector credit"
  // rather than deriving a figure from `undefined`. Quoting a credit ClawAI
  // does not grant is the one failure worth being conservative about.
  //
  // Bounded at 10_000 bps — a plan cannot return more than 100% of its price
  // as credit, and a schema drift that said otherwise would advertise money
  // nobody is going to receive.
  paygCreditPercentBps: z.number().int().min(0).max(10_000).optional().default(0),
  prices: z.array(priceVersionSchema).max(16),
  features: z.array(featureRuleSchema).max(64),
});

export const planCatalogResponseSchema = z.array(catalogEntrySchema).max(64);
export const planPriceVersionResponseSchema = priceVersionSchema.nullable();
// Seven plans at four lengths today; the bound is generous.
export const buyerPricesResponseSchema = z.array(priceVersionSchema).max(256);

/**
 * A purchasable credit package, as auth returns it.
 *
 * `priceMinor` and `creditMicroUsd` are validated as independent NON-NEGATIVE
 * INTEGERS. They are not a ratio this service is allowed to reconstruct: the
 * gap between them IS the platform's margin on a top-up, and it lives in one
 * database row so an operator can change it without a deploy.
 *
 * `creditMicroUsd` is bounded rather than merely non-negative. It is written
 * onto a BIGINT column and then handed to a wallet; an unbounded figure that
 * survived a schema drift would credit money nobody paid for.
 */
const creditPackageSchema = z.object({
  id: z.string().min(1).max(64),
  slug: z.string().min(1).max(64),
  priceMinor: z.number().int().nonnegative(),
  currency: z.string().length(3),
  creditMicroUsd: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  displayOrder: z.number().int(),
  versionId: z.string().min(1).max(64),
});

export const creditPackageResponseSchema = creditPackageSchema;
export const creditPackageListResponseSchema = z.array(creditPackageSchema).max(64);
