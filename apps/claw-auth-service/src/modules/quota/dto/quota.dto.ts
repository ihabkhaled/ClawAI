import { ClientSurface } from '@claw/shared-types';
import { z } from 'zod';

import { PlanFeatureKey } from '../../../generated/prisma';
import { QUOTA_MAX_SETTLED_HOLDS } from '../constants/quota.constants';
import { FeatureSettlement } from '../enums/feature-settlement.enum';

export const reserveQuotaSchema = z.object({
  userId: z.string().min(1).max(64),
  estimatedTokens: z.number().int().min(0).max(10_000_000),
});
export type ReserveQuotaDto = z.infer<typeof reserveQuotaSchema>;

export const finalizeQuotaSchema = z.object({
  userId: z.string().min(1).max(64),
  planId: z.string().min(1).max(64).nullable().optional(),
  estimatedTokens: z.number().int().min(0).max(10_000_000),
  inputTokens: z.number().int().min(0).max(10_000_000),
  outputTokens: z.number().int().min(0).max(10_000_000),
  provider: z.string().min(1).max(64),
  model: z.string().min(1).max(128),
  /**
   * Credit holds that already wrote AND settled the usage row of this call
   * (one per paid turn). Counters and the daily ledger move as always; only the
   * second usage row is skipped. Absent (an older chat-service, an unmetered
   * call, a failed credit finalize) keeps the row.
   */
  settledReservationIds: z.array(z.string().min(1).max(64)).max(QUOTA_MAX_SETTLED_HOLDS).optional(),
  // Which app asked (ClientSurface), for the usage row. Analytics only: an
  // unrecognised value is dropped, never a refused record.
  clientKind: z.nativeEnum(ClientSurface).optional().catch(undefined),
});
export type FinalizeQuotaDto = z.infer<typeof finalizeQuotaSchema>;

/** Hidden thinking tokens, recorded and never billed (ADR-267). */
export const unbilledThinkingSchema = z.object({
  userId: z.string().min(1).max(64),
  provider: z.string().min(1).max(64),
  model: z.string().min(1).max(128),
  thinkingTokens: z.number().int().min(1).max(10_000_000),
  // Null when the model has no published price.
  estimatedCostMicroUsd: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable(),
  context: z.string().min(1).max(64),
  answered: z.boolean(),
});
export type UnbilledThinkingDto = z.infer<typeof unbilledThinkingSchema>;

export const releaseQuotaSchema = z.object({
  userId: z.string().min(1).max(64),
  estimatedTokens: z.number().int().min(0).max(10_000_000),
});
export type ReleaseQuotaDto = z.infer<typeof releaseQuotaSchema>;

export const consumeFeatureUsageSchema = z.object({
  userId: z.string().min(1).max(64),
  feature: z.nativeEnum(PlanFeatureKey),
  requestId: z.string().min(1).max(200),
});
export type ConsumeFeatureUsageDto = z.infer<typeof consumeFeatureUsageSchema>;

/** Hold one run of a metered feature before the work starts (F3d, ADR-110). */
export const reserveFeatureUsageSchema = consumeFeatureUsageSchema;
export type ReserveFeatureUsageDto = z.infer<typeof reserveFeatureUsageSchema>;

export const settleFeatureUsageSchema = z
  .object({
    reservationId: z.string().min(1).max(64),
    outcome: z.nativeEnum(FeatureSettlement),
  })
  .strict();
export type SettleFeatureUsageDto = z.infer<typeof settleFeatureUsageSchema>;
