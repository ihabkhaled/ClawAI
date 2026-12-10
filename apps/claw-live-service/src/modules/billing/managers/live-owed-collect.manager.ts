import { Injectable, Logger } from '@nestjs/common';
import { isPaygCreditExhaustedError, type PaygHold, PaygMeter } from '@claw/shared-entitlements';
import { BillingErrorCode, type PaygSurface } from '@claw/shared-types';

import { type LiveOwedCharge, LiveOwedOutcome } from '../../../generated/prisma';
import { HighlightAuthDebitClient } from '../../highlights/billing/clients/highlight-auth-debit.client';
import { highlightHoldHandle } from '../../highlights/billing/utilities/highlight-hold.utility';
import {
  LIVE_OWED_DEBIT_GROUP_KEY,
  LIVE_OWED_DEBIT_LOOKBACK_MS,
  LIVE_OWED_NO_CREDIT_RETRY_MS,
  LIVE_OWED_RELEASE_CONFIRM_MS,
  LIVE_PAYG_OUTPUT_TOKENS,
} from '../constants/live-billing.constants';
import { LIVE_OWED_PAYG_LABELS } from '../constants/live-owed-labels.constants';
import { LiveOwedChargeRepository } from '../repositories/live-owed-charge.repository';
import { LiveOwedPricingManager } from './live-owed-pricing.manager';

/**
 * One attempt to collect one owed charge. It can be repeated any number of times and takes the money
 * at most once:
 *
 * 1. auth settles a hold only once, so finalizing the stored hold again is always safe.
 * 2. "Not settled" means the hold was already settled OR released by auth's 15 minute sweep. The
 *    wallet record (the debits under this requestId) tells which: a debit means it is collected.
 * 3. Only when auth says twice, ten minutes apart, that nothing was debited is a new hold taken.
 * 4. An unreadable answer changes nothing: the row is tried again later.
 *
 * Never logs a balance or an amount (rule 37 item 4).
 */
@Injectable()
export class LiveOwedCollectManager {
  private readonly logger = new Logger(LiveOwedCollectManager.name);

  constructor(
    private readonly owed: LiveOwedChargeRepository,
    private readonly pricing: LiveOwedPricingManager,
    private readonly payg: PaygMeter,
    private readonly wallet: HighlightAuthDebitClient,
  ) {}

  async collect(row: LiveOwedCharge, now: Date): Promise<void> {
    const due = row.microUsd ?? (await this.pricing.price(row));
    if (due <= 0n) {
      await this.owed.settle(row.chargeKey, LiveOwedOutcome.NOTHING_DUE);
      return;
    }
    const reservationId = row.reservationId ?? (await this.takeHold(row, due, now));
    if (reservationId === null) return;
    const outcome = await this.payg.finalize(
      highlightHoldHandle(reservationId),
      { promptTokens: 0, completionTokens: 0, cachedPromptTokens: 0, reasoningTokens: 0 },
      { fixedCostMicroUsd: Number(due) },
    );
    if (outcome === undefined) return;
    if (outcome.settled) {
      await this.collected(row);
      return;
    }
    await this.afterNotSettled(row, now);
  }

  /** auth holds nothing open under this id: was the money taken, or the hold given back? */
  private async afterNotSettled(row: LiveOwedCharge, now: Date): Promise<void> {
    const debits = await this.wallet.debits(
      row.userId,
      new Date(row.createdAt.getTime() - LIVE_OWED_DEBIT_LOOKBACK_MS),
      [{ key: LIVE_OWED_DEBIT_GROUP_KEY, requestIds: [row.chargeKey] }],
    );
    const debited = debits?.get(LIVE_OWED_DEBIT_GROUP_KEY);
    if (debited === undefined) return;
    if (debited > 0) {
      await this.collected(row);
      return;
    }
    const seen = row.releasedSeenAt;
    const confirmAt = new Date((seen ?? now).getTime() + LIVE_OWED_RELEASE_CONFIRM_MS);
    if (seen === null) {
      await this.owed.seenReleased(row.chargeKey, now, confirmAt);
    } else if (now < confirmAt) {
      await this.owed.postpone(row.chargeKey, confirmAt);
    } else {
      this.logger.warn(`hold released uncharged, taking a new one chargeKey=${row.chargeKey}`);
      await this.owed.dropHold(row.chargeKey, now);
    }
  }

  /** A hold for exactly what is owed (auth reuses an open one of this requestId), or null. */
  private async takeHold(row: LiveOwedCharge, due: bigint, now: Date): Promise<string | null> {
    const labels = LIVE_OWED_PAYG_LABELS.get(row.surface);
    if (labels === undefined) {
      this.logger.error(`owed charge of an unknown surface chargeKey=${row.chargeKey}`);
      return null;
    }
    let hold: PaygHold;
    try {
      hold = await this.payg.reserve({
        userId: row.userId,
        requestId: row.chargeKey,
        ...labels,
        surface: row.surface as PaygSurface,
        ...(row.workflow === null ? {} : { workflow: row.workflow }),
        promptTokens: 0,
        cachedPromptTokens: 0,
        requestedMaxOutputTokens: LIVE_PAYG_OUTPUT_TOKENS,
        fixedCostMicroUsd: Number(due),
      });
    } catch (error: unknown) {
      if (this.isNoCredit(error)) await this.waitForCredit(row, now);
      else this.logger.warn(`meter unavailable, still owed chargeKey=${row.chargeKey}`);
      return null;
    }
    if (!hold.metered || hold.reservationId === null) {
      await this.owed.settle(row.chargeKey, LiveOwedOutcome.WAIVED);
      return null;
    }
    if (hold.clamped) {
      await this.payg.release(hold, 'CANCELLED');
      await this.waitForCredit(row, now);
      return null;
    }
    await this.owed.attachHold(row.chargeKey, hold.reservationId);
    return hold.reservationId;
  }

  private async waitForCredit(row: LiveOwedCharge, now: Date): Promise<void> {
    this.logger.warn(`not enough credit, still owed chargeKey=${row.chargeKey}`);
    await this.owed.postpone(row.chargeKey, new Date(now.getTime() + LIVE_OWED_NO_CREDIT_RETRY_MS));
  }

  private isNoCredit(error: unknown): boolean {
    return (
      isPaygCreditExhaustedError(error) &&
      error.errorCode !== BillingErrorCode.PAYG_PRICING_UNAVAILABLE &&
      error.errorCode !== BillingErrorCode.PAYG_MODEL_UNPRICED
    );
  }

  private async collected(row: LiveOwedCharge): Promise<void> {
    await this.owed.settle(row.chargeKey, LiveOwedOutcome.COLLECTED);
    this.logger.log(`collected chargeKey=${row.chargeKey} attempts=${String(row.attempts + 1)}`);
  }
}
