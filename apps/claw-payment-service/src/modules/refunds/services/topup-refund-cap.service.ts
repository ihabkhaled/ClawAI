import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { BillingErrorCode } from '@claw/shared-types';

import { BillingException } from '../../../common/errors';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  proportionalCreditMicroUsd,
  readCreditTopupSnapshot,
} from '../../billing/utilities/credit-topup-snapshot.utility';
import { paymentSettingsRegistry } from '../../tunable-settings/settings/payment.settings';
import { type Prisma } from '../../../generated/prisma';
import { CreditWalletClient } from '../clients/credit-wallet.client';
import { RefundRepository } from '../repositories/refund.repository';
import {
  type CreditWalletBalance,
  type RefundableCharge,
  type RefundRecord,
  type ReserveRefundInput,
} from '../types/refund.types';
import { moneyForCreditMinor, unspentBoughtMicroUsd } from '../utilities/topup-refund-cap.utility';
import { calculateRemainingRefundableMinor } from '../utilities/refund-balance.utility';

/**
 * A hand refund of bought credit stops at the unspent part (owner decision, 2026-12-25). Credit spent
 * between this check and the reversal in auth cannot be taken back.
 */
@Injectable()
export class TopupRefundCapService {
  private readonly logger = new Logger(TopupRefundCapService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly refunds: RefundRepository,
    private readonly wallet: CreditWalletClient,
    private readonly settings: CachedSettingsReader,
  ) {}

  async reserveWithinUnspentCredit(input: ReserveRefundInput): Promise<RefundRecord | null> {
    const balance = await this.readBalance(input.charge.userId);
    return this.prisma.$transaction(async (tx) => {
      // One hand refund of bought credit per user at a time, so each one counts the others.
      await this.refunds.lockUserCredit(tx, input.charge.userId);
      await this.assertWithinUnspent(tx, input.charge, input.amountMinor, balance);
      return this.refunds.reserveForCall(input, tx);
    });
  }

  /** The same limit again for a refund about to be asked a second time, its own row left out. */
  async claimResendWithinUnspentCredit(
    refund: RefundRecord,
    charge: RefundableCharge,
  ): Promise<boolean> {
    const balance = await this.readBalance(charge.userId);
    return this.prisma.$transaction(async (tx) => {
      await this.refunds.lockUserCredit(tx, charge.userId);
      await this.assertWithinUnspent(tx, charge, refund.amountMinor, balance, refund.id);
      return this.refunds.claimResend(refund.id, tx);
    });
  }

  private async assertWithinUnspent(
    tx: Prisma.TransactionClient,
    charge: RefundableCharge,
    amountMinor: number,
    balance: CreditWalletBalance,
    excludingRefundId?: string,
  ): Promise<void> {
    const maxMinor = await this.highestRefundMinor(tx, charge, balance, excludingRefundId);
    if (amountMinor > maxMinor) {
      throw new BillingException(
        BillingErrorCode.REFUND_EXCEEDS_UNSPENT_CREDIT,
        HttpStatus.CONFLICT,
        { max: maxMinor },
      );
    }
  }

  private async readBalance(userId: string): Promise<CreditWalletBalance> {
    try {
      return await this.wallet.read(userId);
    } catch {
      this.logger.error(`readBalance: no usable wallet answer for user=${userId}`);
      throw new BillingException(
        BillingErrorCode.REFUND_CREDIT_BALANCE_UNAVAILABLE,
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  private async highestRefundMinor(
    tx: Prisma.TransactionClient,
    charge: RefundableCharge,
    balance: CreditWalletBalance,
    excludingRefundId?: string,
  ): Promise<number> {
    const granted = await this.grantedMicroUsd(tx, charge.id);
    const free =
      unspentBoughtMicroUsd(balance) -
      (await this.pendingReversalMicroUsd(tx, charge.userId, excludingRefundId));
    const remaining = calculateRemainingRefundableMinor(
      charge.amountMinor,
      await this.refunds.listReservedAmounts(charge.id, tx, excludingRefundId),
    );
    return Math.min(remaining, moneyForCreditMinor(free, granted, charge.amountMinor));
  }

  private async grantedMicroUsd(tx: Prisma.TransactionClient, chargeId: string): Promise<bigint> {
    const snapshot = readCreditTopupSnapshot(await this.refunds.findPriceSnapshot(chargeId, tx));
    if (snapshot === null) {
      throw new BillingException(
        BillingErrorCode.REFUND_TRANSACTION_NOT_REFUNDABLE,
        HttpStatus.CONFLICT,
      );
    }
    return BigInt(snapshot.creditMicroUsd);
  }

  // Credit the balance may still show although a refund has already claimed it: hand refunds still
  // open, and reversals not sent to auth or sent too recently to be sure it applied them.
  private async pendingReversalMicroUsd(
    tx: Prisma.TransactionClient,
    userId: string,
    excludingRefundId?: string,
  ): Promise<bigint> {
    const settleMs = this.settings.get(paymentSettingsRegistry.settings.creditReversalSettleMs);
    let total = 0n;
    for (const open of await this.refunds.listOpenTopupRefunds(userId, tx, excludingRefundId)) {
      const snapshot = readCreditTopupSnapshot(open.priceSnapshot);
      total += proportionalCreditMicroUsd(
        BigInt(snapshot?.creditMicroUsd ?? 0),
        open.amountMinor,
        open.chargedMinor,
      );
    }
    const since = new Date(Date.now() - settleMs);
    for (const credit of await this.refunds.listUnsettledReversalCredits(userId, since, tx)) {
      total += BigInt(credit);
    }
    return total;
  }
}
