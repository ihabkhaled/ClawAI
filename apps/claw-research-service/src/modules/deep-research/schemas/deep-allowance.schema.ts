import {
  DeepResearchAdmissionOutcome,
  DeepResearchAdmissionReason,
  DeepResearchJobSize,
} from '@claw/shared-types';
import { z } from 'zod';

const count = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const nullableCount = count.nullable();

/** The range of a bought budget (ADR-311); an older auth-service sends none. */
const budgetTermsSchema = z.object({
  minMicroUsd: count,
  maxMicroUsd: count,
  defaultMicroUsd: count,
  // Read when sent, never required: nothing here uses it, and a missing value must not fail the answer.
  marginBps: count.optional(),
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
});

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
