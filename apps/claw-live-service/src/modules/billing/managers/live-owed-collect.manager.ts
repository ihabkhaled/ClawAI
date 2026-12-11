import { Injectable, Logger } from '@nestjs/common';
import { isPaygCreditExhaustedError, type PaygHold, PaygMeter } from '@claw/shared-entitlements';
import { BillingErrorCode } from '@claw/shared-types';

import { type LiveOwedCharge, LiveOwedOutcome } from '../../../generated/prisma';
import { HighlightAuthDebitClient } from '../../highlights/billing/clients/highlight-auth-debit.client';
import { highlightHoldHandle } from '../../highlights/billing/utilities/highlight-hold.utility';
import {
  LIVE_OWED_DEBIT_GROUP_KEY,
  LIVE_OWED_DEBIT_LOOKBACK_MS,
  LIVE_OWED_NO_CREDIT_RETRY_MS,
  LIVE_OWED_RELEASE_CONFIRM_MS,
} from '../constants/live-billing.constants';
import { LiveOwedChargeRepository } from '../repositories/live-owed-charge.repository';
import type { LiveOwedAmount } from '../types/live-billing.types';
import {
  owedFinalizeCalls,
  owedFinalizeUsage,
  owedReserveInput,
  owedTokenCall,
} from '../utilities/live-owed.utility';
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
 * A token-priced row (Enhance) starts with no stored hold because chat-service took it, so it goes
 * through 2 and 3 before it takes one; auth hands chat's own hold back while it is still open.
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
    const call = owedTokenCall(row);
    if (call !== null) {
      if (row.reservationId === null && !(await this.confirmedUncharged(row, now))) return;
      await this.settleHold(row, { call }, now);
      return;
    }
    const due = row.microUsd ?? (await this.pricing.price(row));
    if (due <= 0n) {
      await this.owed.settle(row.chargeKey, LiveOwedOutcome.NOTHING_DUE);
      return;
    }
    await this.settleHold(row, { fixedMicroUsd: due }, now);
  }

  /** Finalizes the row's hold, taking one first when it has none. */
  private async settleHold(row: LiveOwedCharge, amount: LiveOwedAmount, now: Date): Promise<void> {
    const reservationId = row.reservationId ?? (await this.takeHold(row, amount, now));
    if (reservationId === null) return;
    const outcome = await this.payg.finalize(
      highlightHoldHandle(reservationId),
      owedFinalizeUsage(amount),
      owedFinalizeCalls(amount),
    );
    if (outcome === undefined) return;
    if (outcome.settled) {
      await this.collected(row);
      return;
    }
    // A hold taken just now has not been seen released yet, whatever the row said before.
    const current = row.reservationId === null ? { ...row, releasedSeenAt: null } : row;
    if (!(await this.confirmedUncharged(current, now))) return;
    this.logger.warn(`hold released uncharged, taking a new one chargeKey=${row.chargeKey}`);
    await this.owed.dropHold(row.chargeKey, now);
  }

  /**
   * auth holds nothing open under this id, or the hold is not ours: was the money taken? True only
   * once the wallet record said twice, ten minutes apart, that nothing was debited.
   */
  private async confirmedUncharged(row: LiveOwedCharge, now: Date): Promise<boolean> {
    const debits = await this.wallet.debits(
      row.userId,
      new Date(row.createdAt.getTime() - LIVE_OWED_DEBIT_LOOKBACK_MS),
      [{ key: LIVE_OWED_DEBIT_GROUP_KEY, requestIds: [row.chargeKey] }],
    );
    const debited = debits?.get(LIVE_OWED_DEBIT_GROUP_KEY);
    if (debited === undefined) return false;
    if (debited > 0) {
      await this.collected(row);
      return false;
    }
    const seen = row.releasedSeenAt;
    const confirmAt = new Date((seen ?? now).getTime() + LIVE_OWED_RELEASE_CONFIRM_MS);
    if (seen === null) {
      await this.owed.seenReleased(row.chargeKey, now, confirmAt);
      return false;
    }
    if (now < confirmAt) {
      await this.owed.postpone(row.chargeKey, confirmAt);
      return false;
    }
    return true;
  }

  /** A hold for exactly what is owed (auth reuses an open one of this requestId), or null. */
  private async takeHold(
    row: LiveOwedCharge,
    amount: LiveOwedAmount,
    now: Date,
  ): Promise<string | null> {
    const request = owedReserveInput(row, amount);
    if (request === null) {
      this.logger.error(`owed charge of an unknown surface chargeKey=${row.chargeKey}`);
      return null;
    }
    let hold: PaygHold;
    try {
      hold = await this.payg.reserve(request);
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
    if (!(await this.owed.attachHold(row.chargeKey, hold.reservationId))) {
      await this.payg.release(hold, 'CANCELLED');
      return null;
    }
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
