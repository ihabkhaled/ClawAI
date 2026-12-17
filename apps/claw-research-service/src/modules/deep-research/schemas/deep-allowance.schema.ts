import {
  DeepResearchAdmissionOutcome,
  DeepResearchAdmissionReason,
  DeepResearchJobSize,
} from '@claw/shared-types';
import { z } from 'zod';

const count = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const nullableCount = count.nullable();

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
});
