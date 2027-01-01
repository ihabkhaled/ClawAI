import { Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { fileTryChargePrefix, type FileTryRefund, type FileTryTurn } from '@claw/shared-types';

import { CreditJobRefundService } from '../../credit/services/credit-job-refund.service';
import { CreditLedgerRepository } from '../../credit/repositories/credit-ledger.repository';
import { FILE_FAILURE_WINDOW_MS } from '../../quota/constants/file-quota.constants';
import { FeatureUsageRepository } from '../../quota/repositories/feature-usage.repository';
import { type FeatureUsageRecord, type TokenCallCharge } from '../../../generated/prisma';
import { TokenCallChargeRepository } from '../../quota/repositories/token-call-charge.repository';
import { QuotaService } from '../../quota/services/quota.service';
import { fileQuotaSettingDefinitions } from '../../quota/settings/file-quota.settings';
import { FileTryRefundState } from '../../quota/enums/file-try-refund-state.enum';
import type { TryRefundPlace } from '../../quota/types/quota.types';
import { FileTurnVerdict } from '../../quota/enums/file-turn-verdict.enum';
import { fileTurnVerdict } from '../../quota/utilities/file-try-turn.utility';
import { CREDIT_LOOKBACK_MS } from '../constants/file-try-refund.constants';

/**
 * Gives a user back the model tokens of a file try that ended through our fault (ADR-319): the plan tokens counted on
 * their quota windows and daily ledger, and what their connector credit paid. The charges are named by the id of
 * the try (`fileTryChargePrefix`), never by a time or a guessed number. Repeating it moves nothing a second time:
 * a plan-token charge is claimed once in the database and once in Redis, and the credit refund is keyed by hold.
 */
@Injectable()
export class FileTryRefundService {
  private readonly logger = new Logger(FileTryRefundService.name);

  constructor(
    private readonly usage: FeatureUsageRepository,
    private readonly charges: TokenCallChargeRepository,
    private readonly quota: QuotaService,
    private readonly creditRefund: CreditJobRefundService,
    private readonly creditLedger: CreditLedgerRepository,
    private readonly tunables: CachedSettingsReader,
  ) {}

  /**
   * The refund of one turn. `settled` is true for the background job, which has waited the grace time: a turn with
   * nothing charged is then closed for good, where an early call leaves it open for a charge that is still being written.
   */
  async refundTurn(
    userId: string,
    turn: FileTryTurn,
    { settled }: { settled: boolean } = { settled: false },
  ): Promise<FileTryRefund> {
    const holds = await this.usage.findTurnHolds(userId, turn);
    const verdict = fileTurnVerdict(holds);
    if (verdict === FileTurnVerdict.PENDING) {
      return { state: 'PENDING' };
    }
    if (verdict === FileTurnVerdict.NOT_OWED) {
      await this.closeOpenHolds(holds);
      return { state: 'NOT_OWED' };
    }
    return this.refundOwed(userId, turn, holds, settled);
  }

  /** The turn is over and every end was ours: give back exactly what its named calls cost. */
  private async refundOwed(
    userId: string,
    turn: FileTryTurn,
    holds: readonly FeatureUsageRecord[],
    settled: boolean,
  ): Promise<FileTryRefund> {
    const ids = holds.map((hold) => hold.id);
    const prefix = fileTryChargePrefix(turn);
    const since = new Date(
      Math.min(...holds.map((hold) => hold.reservedAt.getTime())) - CREDIT_LOOKBACK_MS,
    );
    const charged = await this.charges.findByPrefix(userId, prefix);
    const requestIds = await this.namedCalls(userId, prefix, since, charged);
    if (requestIds.length === 0) {
      if (settled) await this.closeOpenHolds(holds);
      return { state: 'NOT_OWED' };
    }
    const place = await this.takePlace(userId, ids);
    if (place === null) {
      // The limit cannot be checked: the slots stay PENDING and the background job settles them later.
      return { state: 'PENDING' };
    }
    if (place === 'over') {
      await this.usage.setTryRefundState(ids, FileTryRefundState.CAPPED);
      this.logger.warn(`refundTurn: capped user=${userId} turn=${turn.userMessageId}`);
      return { state: 'CAPPED' };
    }
    const now = new Date();
    await this.giveBackCharges(charged, now);
    const credit = await this.creditRefund.refund({ userId, since, requestIds, reason: 'NO_FILE' });
    if (credit.pending) {
      this.logger.warn(
        `refundTurn: credit hold still open user=${userId} turn=${turn.userMessageId}`,
      );
      return { state: 'PENDING' };
    }
    await this.usage.setTryRefundState(ids, FileTryRefundState.DONE, now);
    const tokens = await this.refundedTokens(userId, prefix);
    this.logger.log(
      `refundTurn: refunded user=${userId} turn=${turn.userMessageId} tokens=${String(tokens)} creditMicroUsd=${String(credit.refundedMicroUsd)}`,
    );
    return { state: 'REFUNDED', tokens, creditMicroUsd: credit.refundedMicroUsd };
  }

  /** The request ids of the try: the plan-token charges and the credit holds, nothing else. */
  private async namedCalls(
    userId: string,
    prefix: string,
    since: Date,
    charged: readonly TokenCallCharge[],
  ): Promise<string[]> {
    const ids = new Set<string>(charged.map((charge) => charge.chargeId));
    for (const id of await this.creditLedger.findHoldRequestIdsByPrefix(userId, prefix, since)) {
      ids.add(id);
    }
    return [...ids];
  }

  private async giveBackCharges(charged: readonly TokenCallCharge[], now: Date): Promise<void> {
    for (const charge of charged) {
      if (charge.refundedAt !== null) continue;
      // Redis first: its marker makes a second call a no-op, and a failure after it is retried by the claim below.
      await this.quota.giveBackToWindows(charge);
      await this.charges.refund(charge, now);
    }
  }

  /** Summed from the rows, so a repeat or a concurrent call answers the same figure. */
  private async refundedTokens(userId: string, prefix: string): Promise<number> {
    return (await this.charges.findByPrefix(userId, prefix))
      .filter((charge) => charge.refundedAt !== null)
      .reduce((sum, charge) => sum + charge.totalTokens, 0);
  }

  /** A place under `auth.fileTryRefundsPerHour`; null when it cannot be read, and then nothing is given back. */
  private async takePlace(userId: string, ids: readonly string[]): Promise<TryRefundPlace | null> {
    try {
      return await this.usage.claimTryRefundPlace({
        userId,
        ids,
        since: new Date(Date.now() - FILE_FAILURE_WINDOW_MS),
        limit: this.tunables.get(fileQuotaSettingDefinitions.fileTryRefundsPerHour),
      });
    } catch (error: unknown) {
      this.logger.warn(
        `refundTurn: limit unreadable, settle later user=${userId} error=${error instanceof Error ? error.name : 'unknown'}`,
      );
      return null;
    }
  }

  /** Stops the background job from looking again at a turn that owes nothing. */
  private async closeOpenHolds(holds: readonly FeatureUsageRecord[]): Promise<void> {
    const open = holds
      .filter((hold) => hold.tryRefundState === FileTryRefundState.PENDING)
      .map((hold) => hold.id);
    if (open.length > 0) await this.usage.setTryRefundState(open, FileTryRefundState.NOT_OWED);
  }
}
