import { ModelCostClass } from '@claw/shared-types';
import { z } from 'zod';

const rate = z.number().int().min(0).nullable();

/** The prices a report call is granted and booked at, as routing-service answers them and the charge keeps them. */
export const deepReportRatesSchema = z.object({
  provider: z.string().min(1).max(64),
  model: z.string().min(1).max(256),
  version: z.number().int().min(0),
  currency: z.string().min(1).max(8),
  inputPerMillionMicroUsd: rate,
  outputPerMillionMicroUsd: rate,
  cachedInputPerMillionMicroUsd: rate,
  cacheWritePerMillionMicroUsd: rate,
  reasoningPerMillionMicroUsd: rate,
  imagePerUnitMicroUsd: rate,
  audioPerUnitMicroUsd: rate,
  videoPerUnitMicroUsd: rate,
  toolCallPerUnitMicroUsd: rate,
  searchCallPerUnitMicroUsd: rate,
  ttsPerCharacterMicroUsd: rate.default(null),
  longContextThresholdTokens: rate.optional(),
  longContextInputPerMillionMicroUsd: rate.optional(),
  longContextCachedInputPerMillionMicroUsd: rate.optional(),
  longContextOutputPerMillionMicroUsd: rate.optional(),
  costClass: z.nativeEnum(ModelCostClass),
  isAdminOverride: z.boolean(),
  effectiveFrom: z.string(),
  lastVerifiedAt: z.string().nullable(),
  source: z.string(),
});

/** routing-service's answer: whether these are the model's own prices, or a stand-in's. */
export const deepReportRatesAnswerSchema = deepReportRatesSchema.extend({
  isPriced: z.boolean(),
  isFallbackRate: z.boolean().optional(),
});
