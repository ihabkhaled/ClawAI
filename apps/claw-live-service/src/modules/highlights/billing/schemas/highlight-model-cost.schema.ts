import { ModelCostClass } from '@claw/shared-types';
import { z } from 'zod';

// A per-million rate in micro-USD. Null means "not published" and is never read as zero on its own:
// `isPriced` decides whether the row can price a call.
const rateSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable();

/** routing-service's ModelCostSnapshot. Parsed, never trusted: it bounds a customer's money. */
export const highlightModelCostSchema = z.object({
  provider: z.string().min(1).max(100),
  model: z.string().min(1).max(256),
  version: z.number().int().min(0),
  currency: z.string().min(1).max(8),
  inputPerMillionMicroUsd: rateSchema,
  outputPerMillionMicroUsd: rateSchema,
  cachedInputPerMillionMicroUsd: rateSchema,
  audioInputPerMillionMicroUsd: rateSchema.default(null),
  cacheWritePerMillionMicroUsd: rateSchema,
  reasoningPerMillionMicroUsd: rateSchema,
  imagePerUnitMicroUsd: rateSchema,
  audioPerUnitMicroUsd: rateSchema,
  videoPerUnitMicroUsd: rateSchema,
  toolCallPerUnitMicroUsd: rateSchema,
  searchCallPerUnitMicroUsd: rateSchema,
  ttsPerCharacterMicroUsd: rateSchema.default(null),
  costClass: z.nativeEnum(ModelCostClass),
  isAdminOverride: z.boolean(),
  effectiveFrom: z.string().min(1).max(64),
  lastVerifiedAt: z.string().min(1).max(64).nullable(),
  source: z.string().min(1).max(64),
  isPriced: z.boolean(),
  isFallbackRate: z.boolean().default(false),
});

export const highlightModelCostsSchema = z.array(highlightModelCostSchema);
