import {
  DeepResearchAdmissionOutcome,
  DeepResearchAdmissionReason,
  DeepResearchEligibilityReason,
  DeepResearchExtendRefusal,
  DeepResearchJobSize,
  DeepResearchPriceLineKey,
} from '@claw/shared-types';
import { z } from 'zod';

const count = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const nullableCount = count.nullable();

/** The range of a bought budget (ADR-311); an older auth-service sends none. */
const budgetTermsSchema = z.object({
  minMicroUsd: count,
  maxMicroUsd: count,
  defaultMicroUsd: count,
  // Unknown keys are removed: an older auth-service still sends its margin, which must never travel on.
});

/** auth-service `POST /internal/deep-research/admit`. Anything else is an unreadable answer. */
export const admissionResultSchema = z.object({
  outcome: z.nativeEnum(DeepResearchAdmissionOutcome),
  reason: z.nativeEnum(DeepResearchAdmissionReason).nullable(),
  size: z.nativeEnum(DeepResearchJobSize),
  priceMicroUsd: count,
  limit: nullableCount,
  used: count,
  remaining: nullableCount,
  creditAvailableMicroUsd: count,
  // What this job may spend (the plan's cap, or a bought budget less the margin) and the budget held for it.
  maxCostMicroUsd: nullableCount.optional(),
  budgetMicroUsd: nullableCount.optional(),
  budget: budgetTermsSchema.optional(),
  // Only a newer auth-service that was told which rule this image runs answers these.
  reportRetentionDays: count.nullable().optional(),
  pricePolicyVersion: count.optional(),
  eligibility: z.nativeEnum(DeepResearchEligibilityReason).optional(),
  optionCaps: z
    .array(z.object({ key: z.nativeEnum(DeepResearchPriceLineKey), maxCostMicroUsd: count }))
    .optional(),
});

/** auth-service `POST /internal/deep-research/quote`. Unknown keys are removed: nothing internal travels on. */
export const quoteAnswerSchema = z.object({
  quote: z
    .object({
      policyVersion: count,
      options: z.array(
        z.object({
          key: z.nativeEnum(DeepResearchPriceLineKey),
          priceMicroUsd: count,
          plannedUnits: count,
        }),
      ),
      limit: z.object({ minMicroUsd: count, maxMicroUsd: count, suggestedMicroUsd: count }),
      creditAvailableMicroUsd: count,
      // Shown before payment; 0 = never deleted, null or absent = the platform-wide number.
      retentionDays: count.nullable().optional(),
    })
    .nullable(),
  reason: z.nativeEnum(DeepResearchEligibilityReason).nullable(),
});

/** auth-service `POST /internal/deep-research/money`. Unknown keys are removed: nothing internal travels on. */
export const moneyAnswerSchema = z.object({
  money: z
    .object({
      topUp: z.object({ minMicroUsd: count, maxMicroUsd: count }).nullable().optional(),
      limitMicroUsd: count,
      usedMicroUsd: count,
      heldMicroUsd: count,
      leftMicroUsd: count,
      lines: z.array(
        z.object({
          key: z.nativeEnum(DeepResearchPriceLineKey),
          priceMicroUsd: count,
          usedMicroUsd: count,
          plannedUnits: count,
          doneUnits: count,
          chargedInFull: z.boolean(),
        }),
      ),
      final: z.object({ chargedMicroUsd: count, returnedMicroUsd: count }).nullable(),
      cancelNow: z
        .object({ chargedMicroUsd: count, returnedMicroUsd: count })
        .nullable()
        .optional(),
    })
    .nullable(),
});

/** auth-service `POST /internal/deep-research/extend`. Anything else is no answer. */
export const extendAnswerSchema = z.discriminatedUnion('applied', [
  z.object({
    applied: z.literal(true),
    totalBudgetMicroUsd: count,
    maxCostMicroUsd: count,
    optionCaps: z
      .array(z.object({ key: z.nativeEnum(DeepResearchPriceLineKey), maxCostMicroUsd: count }))
      .optional(),
  }),
  z.object({ applied: z.literal(false), refusal: z.nativeEnum(DeepResearchExtendRefusal) }),
]);

/** auth-service `GET /internal/deep-research/allowance/:userId`. */
export const allowanceSnapshotSchema = z.object({
  size: z.nativeEnum(DeepResearchJobSize),
  limit: nullableCount,
  used: count,
  remaining: nullableCount,
  priceMicroUsd: count,
  creditAvailableMicroUsd: count,
  exempt: z.boolean(),
  blockedBy: z.nativeEnum(DeepResearchAdmissionReason).nullable(),
  maxCostMicroUsdPerJob: nullableCount.optional(),
  budget: budgetTermsSchema.optional(),
});
