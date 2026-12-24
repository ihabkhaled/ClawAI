import { ClientSurface, isFileTryChargeId } from '@claw/shared-types';
import { z } from 'zod';

import { PlanFeatureKey } from '../../../generated/prisma';
import { QUOTA_MAX_SETTLED_HOLDS } from '../constants/quota.constants';
import { FeatureReleaseCause } from '../enums/feature-release-cause.enum';
import { FeatureSettlement } from '../enums/feature-settlement.enum';

/** Names one token reservation: a caller's own id, stable over its retries. */
const tokenHoldIdSchema = z.string().min(1).max(200);

export const reserveQuotaSchema = z.object({
  userId: z.string().min(1).max(64),
  estimatedTokens: z.number().int().min(0).max(10_000_000),
  /**
   * Given back as `reservationId`. The reservation is then taken once under this id, and settled once against the
   * day, week and month it was taken in. Without it the settlement moves the current ones (short calls only).
   */
  requestId: tokenHoldIdSchema.optional(),
});
export type ReserveQuotaDto = z.infer<typeof reserveQuotaSchema>;

export const finalizeQuotaSchema = z.object({
  userId: z.string().min(1).max(64),
  planId: z.string().min(1).max(64).nullable().optional(),
  estimatedTokens: z.number().int().min(0).max(10_000_000),
  inputTokens: z.number().int().min(0).max(10_000_000),
  outputTokens: z.number().int().min(0).max(10_000_000),
  /** Part of `inputTokens`: read from the provider's cache. Absent from an older chat-service. */
  cachedTokens: z.number().int().min(0).max(10_000_000).optional(),
  /** Part of `inputTokens`: written into the provider's cache. Absent from an older chat-service. */
  cacheWriteTokens: z.number().int().min(0).max(10_000_000).optional(),
  reasoningTokens: z.number().int().min(0).max(10_000_000).optional(),
  provider: z.string().min(1).max(64),
  model: z.string().min(1).max(128),
  /** The `requestId` this usage was reserved under. */
  reservationId: tokenHoldIdSchema.optional(),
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
  /**
   * The call's name when it belongs to a file try (`fileTryChargeId`). The tokens counted are then kept in a row of
   * their own, which is all a refund can give back. Anything else is not a charge id and is refused.
   */
  chargeId: z
    .string()
    .min(1)
    .max(128)
    .refine((id) => isFileTryChargeId(id), 'not the id of a file try call')
    .optional(),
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
  reservationId: tokenHoldIdSchema.optional(),
});
export type ReleaseQuotaDto = z.infer<typeof releaseQuotaSchema>;

export const consumeFeatureUsageSchema = z.object({
  userId: z.string().min(1).max(64),
  feature: z.nativeEnum(PlanFeatureKey),
  requestId: z.string().min(1).max(200),
});
export type ConsumeFeatureUsageDto = z.infer<typeof consumeFeatureUsageSchema>;

/** Names one run of the work, so only it can renew or settle under its lease. */
const leaseOwnerSchema = z.string().min(1).max(64);

/** Hold one run of a metered feature before the work starts (F3d, ADR-110). */
export const reserveFeatureUsageSchema = consumeFeatureUsageSchema.extend({
  /** File work only: the hold gets a lease this run renews, and an expired one is taken over. */
  leaseOwner: leaseOwnerSchema.optional(),
});
export type ReserveFeatureUsageDto = z.infer<typeof reserveFeatureUsageSchema>;

export const settleFeatureUsageSchema = z
  .object({
    reservationId: z.string().min(1).max(64),
    outcome: z.nativeEnum(FeatureSettlement),
    /** Why the work was given back when it did not fail. Read with RELEASE only. */
    reason: z.nativeEnum(FeatureReleaseCause).optional(),
    /** How the try ended: an error code or a cause. Read with RELEASE only; one that is not known is never refunded. */
    code: z
      .string()
      .min(1)
      .max(40)
      .regex(/^[A-Z][A-Z_]*$/u)
      .optional(),
    /** Settles only while this run still has the lease. */
    leaseOwner: leaseOwnerSchema.optional(),
  })
  .strict();
export type SettleFeatureUsageDto = z.infer<typeof settleFeatureUsageSchema>;

/** The refund of the model tokens of one file try, asked for now: the turn is the message and its regenerate counter. */
export const refundFileTrySchema = z
  .object({
    userId: z.string().min(1).max(64),
    userMessageId: z
      .string()
      .min(1)
      .max(64)
      .refine((id) => !id.includes(':'), 'not a message id'),
    regenerateCounter: z.number().int().min(0).max(1_000_000),
  })
  .strict();
export type RefundFileTryDto = z.infer<typeof refundFileTrySchema>;

export const renewFeatureLeaseSchema = z
  .object({ reservationId: z.string().min(1).max(64), leaseOwner: leaseOwnerSchema })
  .strict();
export type RenewFeatureLeaseDto = z.infer<typeof renewFeatureLeaseSchema>;
