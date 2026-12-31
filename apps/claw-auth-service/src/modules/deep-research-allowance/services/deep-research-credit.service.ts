import { Injectable, Logger } from '@nestjs/common';
import { PaygSurface } from '@claw/shared-types';

import { CreditLedgerKind } from '../../../generated/prisma';
import { PaygRejectionException } from '../../../common/errors';
import { CreditReservationManager } from '../../credit/managers/credit-reservation.manager';
import { CreditDebitLookupService } from '../../credit/services/credit-debit-lookup.service';
import { CreditGrantService } from '../../credit/services/credit-grant.service';
import { CreditJobRefundService } from '../../credit/services/credit-job-refund.service';
import { SystemSettingService } from '../../system-settings/services/system-setting.service';
import {
  DEEP_RESEARCH_CREDIT_MODEL,
  DEEP_RESEARCH_CREDIT_PROVIDER,
} from '../constants/deep-research-allowance.constants';
import { isUniqueViolation } from '../utilities/deep-research-decision.utility';
import { isCreditChargingOn } from '../../credit/utilities/credit-metering.utility';

/**
 * The only place Deep research touches the wallet.
 *
 * A job runs for up to 24 hours but the credit sweeper reclaims any open hold after 15 minutes
 * (`PAYG_RESERVATION_TTL_MS`). So the dollar is NOT held for the length of the job: it is reserved and
 * settled in the same call (the user is charged at start), and a job that delivers nothing gets it back
 * through the existing job-refund path, once per hold. See docs/04-backend/service-guide-auth.md.
 */
@Injectable()
export class DeepResearchCreditService {
  private readonly logger = new Logger(DeepResearchCreditService.name);

  constructor(
    private readonly reservations: CreditReservationManager,
    private readonly grants: CreditGrantService,
    private readonly refunds: CreditJobRefundService,
    private readonly debits: CreditDebitLookupService,
    private readonly settings: SystemSettingService,
  ) {}

  /** What the wallet can pay now. 0 while metering is off: no credit exists to spend. */
  async availableMicroUsd(userId: string): Promise<bigint> {
    if (!(await isCreditChargingOn(this.settings, userId))) return 0n;
    const balances = await this.grants.ensureCurrentPeriod(userId);
    return balances.availableMicroUsd > 0n ? balances.availableMicroUsd : 0n;
  }

  /** True when the ledger shows a settled charge under this id that was not given back. */
  async isCharged(input: {
    userId: string;
    creditRequestId: string;
    since: Date;
  }): Promise<boolean> {
    const paid = await this.debits.debits({
      userId: input.userId,
      since: input.since,
      groups: [{ key: 'job', requestIds: [input.creditRequestId] }],
    });
    return (paid.items[0]?.debitedMicroUsd ?? 0) > 0;
  }

  /**
   * Takes exactly `priceMicroUsd` from the wallet. Returns the amount charged, or null when the wallet
   * could not pay (a concurrent spend took the credit, or metering is off). Repeating it with the same
   * `creditRequestId` never charges twice: an open hold is reused, and a charge the ledger already shows
   * (a crash after the money moved) is answered without moving it again.
   */
  async charge(input: {
    userId: string;
    creditRequestId: string;
    priceMicroUsd: bigint;
    since: Date;
  }): Promise<bigint | null> {
    if (await this.isCharged(input)) return input.priceMicroUsd;
    const fixedCostMicroUsd = Number(input.priceMicroUsd);
    try {
      const hold = await this.reservations.reserve({
        userId: input.userId,
        requestId: input.creditRequestId,
        provider: DEEP_RESEARCH_CREDIT_PROVIDER,
        model: DEEP_RESEARCH_CREDIT_MODEL,
        surface: PaygSurface.DEEP_RESEARCH,
        workflow: null,
        promptTokens: 0,
        cachedPromptTokens: 0,
        requestedMaxOutputTokens: 0,
        fixedCostMicroUsd,
      });
      if (!hold.metered) return null;
      const settled = await this.reservations.finalize({
        reservationId: hold.reservationId,
        promptTokens: 0,
        completionTokens: 0,
        cachedPromptTokens: 0,
        reasoningTokens: 0,
        toolCalls: 0,
        searchCalls: 0,
        fixedCostMicroUsd,
      });
      return settled.settled ? input.priceMicroUsd : null;
    } catch (error) {
      if (error instanceof PaygRejectionException) {
        this.logger.warn(`charge: wallet could not pay user=${input.userId}`);
        return null;
      }
      throw error;
    }
  }

  /**
   * Gives back what a bought budget did not use (ADR-311): all its charges minus `keepMicroUsd`, once. The budget
   * and its top-ups are one batch under `batchKey`, so a repeat, or two settlements at the same moment, move
   * nothing twice: the loser of the race asks again and is answered with the total already returned.
   */
  async refundUnused(input: {
    userId: string;
    creditRequestIds: readonly string[];
    batchKey: string;
    since: Date;
    keepMicroUsd: bigint;
  }): Promise<{ pending: boolean; refundedMicroUsd: bigint }> {
    const ask = async (): Promise<{ pending: boolean; refundedMicroUsd: number }> =>
      this.refunds.refund({
        userId: input.userId,
        since: input.since,
        requestIds: input.creditRequestIds,
        keepMicroUsd: input.keepMicroUsd,
        batchKey: input.batchKey,
        kind: CreditLedgerKind.BUDGET_REFUND,
      });
    const result = await ask().catch(async (error: unknown) => {
      if (!isUniqueViolation(error)) throw error;
      this.logger.warn(`refundUnused: a parallel settlement landed first batch=${input.batchKey}`);
      return ask();
    });
    return { pending: result.pending, refundedMicroUsd: BigInt(result.refundedMicroUsd) };
  }

  /**
   * Gives the dollar back, once. `pending` means a hold is still open and nothing moved yet.
   *
   * Two RELEASE calls for one job at the same moment plan the same refund row; the ledger's unique key
   * lets one land and refuses the other. The refused one asks again: the refund path now sees the row
   * that landed and answers the total returned, so both callers get the same truthful answer instead of
   * one of them failing with a 500.
   */
  async refund(input: {
    userId: string;
    creditRequestId: string;
    since: Date;
  }): Promise<{ pending: boolean; refundedMicroUsd: bigint }> {
    const ask = async (): Promise<{ pending: boolean; refundedMicroUsd: number }> =>
      this.refunds.refund({
        userId: input.userId,
        since: input.since,
        requestIds: [input.creditRequestId],
      });
    const result = await ask().catch(async (error: unknown) => {
      if (!isUniqueViolation(error)) throw error;
      this.logger.warn(`refund: a parallel release landed first request=${input.creditRequestId}`);
      return ask();
    });
    return { pending: result.pending, refundedMicroUsd: BigInt(result.refundedMicroUsd) };
  }
}
