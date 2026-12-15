import { Inject, Injectable } from '@nestjs/common';

import {
  HIGHLIGHT_DEFAULT_FREE_DAILY_BUDGET_MICRO_USD,
  HIGHLIGHT_DEFAULT_UNPAID_DAILY_LIMIT_MICRO_USD,
} from '../../contracts/constants/highlight-policy.constants';
import { HIGHLIGHT_POLICY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import { isHighlightPlatformPaidPlan } from '../../contracts/utilities/highlight-platform-paid.utility';
import { HighlightBudgetBucket } from '../enums/highlight-budget-bucket.enum';
import type { HighlightBudgetOutcome } from '../enums/highlight-budget-outcome.enum';
import { HighlightPlatformBudgetRepository } from '../repositories/highlight-platform-budget.repository';
import type {
  HighlightBudgetReservation,
  HighlightBudgetSettlement,
} from '../types/highlight-models.types';
import { highlightUtcDayStart } from '../utilities/highlight-utc-day.utility';

/**
 * The policy's two daily ceilings on what the platform pays for Highlight Studio (UTC days): one for
 * Free jobs and one for every other job, so Free use never stops a paid job. A call reserves its
 * maximum before it is dialled, atomically, so calls in flight cannot pass a cap together. The cap
 * is the ACTIVE policy's, so an administrator's change applies at once.
 */
@Injectable()
export class HighlightPlatformBudgetService {
  constructor(
    private readonly ledger: HighlightPlatformBudgetRepository,
    @Inject(HIGHLIGHT_POLICY_PORT) private readonly policy: HighlightPolicyPort,
  ) {}

  /** The job's pinned plan decides the bucket, so a plan change mid-job moves nothing. */
  bucketOf(planSlug: string | null): HighlightBudgetBucket {
    return isHighlightPlatformPaidPlan(planSlug)
      ? HighlightBudgetBucket.FREE
      : HighlightBudgetBucket.PAID;
  }

  async reserve(reservation: HighlightBudgetReservation): Promise<HighlightBudgetOutcome> {
    return this.ledger.claim({
      ...reservation,
      freeJob: reservation.bucket === HighlightBudgetBucket.FREE,
      capMicroUsd: await this.capOf(reservation.bucket),
      since: highlightUtcDayStart(new Date()),
    });
  }

  settle(idempotencyKey: string, facts: HighlightBudgetSettlement): Promise<void> {
    return this.ledger.settle(idempotencyKey, facts);
  }

  countUnusable(jobId: string, provider: string, model: string): Promise<number> {
    return this.ledger.countUnusable(jobId, provider, model);
  }

  /** What one user's unpaid calls cost the platform today (UTC), in all jobs together. */
  absorbedTodayMicroUsd(userId: string): Promise<bigint> {
    return this.ledger.absorbedMicroUsd(userId, highlightUtcDayStart(new Date()));
  }

  /** The policy's daily limit of one user's unpaid calls, in micro-USD (absent = the default). */
  async unpaidDailyLimitMicroUsd(): Promise<bigint> {
    const { config } = await this.policy.active();
    return BigInt(
      config.unpaidDailyLimitMicroUsd ?? HIGHLIGHT_DEFAULT_UNPAID_DAILY_LIMIT_MICRO_USD,
    );
  }

  /** For a reservation whose call was never made. */
  discard(idempotencyKey: string): Promise<void> {
    return this.ledger.remove(idempotencyKey);
  }

  /** A check without a reservation, for spend that is recorded afterwards (speech-to-text). */
  async isSpent(bucket: HighlightBudgetBucket): Promise<boolean> {
    const spent = await this.ledger.spentMicroUsd(
      bucket === HighlightBudgetBucket.FREE,
      highlightUtcDayStart(new Date()),
    );
    return spent >= (await this.capOf(bucket));
  }

  private async capOf(bucket: HighlightBudgetBucket): Promise<bigint> {
    const { config } = await this.policy.active();
    return BigInt(
      bucket === HighlightBudgetBucket.FREE
        ? (config.platformFreeDailyBudgetMicroUsd ?? HIGHLIGHT_DEFAULT_FREE_DAILY_BUDGET_MICRO_USD)
        : config.platformDailyBudgetMicroUsd,
    );
  }
}
