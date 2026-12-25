import { Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import { type PaginatedResult } from '@claw/shared-types';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { paymentSettingsRegistry } from '../../tunable-settings/settings/payment.settings';
import { CreditWalletClient } from '../clients/credit-wallet.client';
import { type TopupTransactionsQueryDto } from '../dto/topup-refund-query.dto';
import { RefundRepository } from '../repositories/refund.repository';
import { TopupRefundReadRepository } from '../repositories/topup-refund-read.repository';
import { type AdminTopupTransaction } from '../types/topup-refund.types';
import { unspentBoughtMicroUsd } from '../utilities/topup-refund-cap.utility';
import {
  claimedCreditMicroUsd,
  toAdminTopupTransaction,
} from '../utilities/topup-refund-view.utility';

/**
 * What the operator sees before a hand refund of bought credit. It is a preview: the refund itself
 * reads the balance again under the user's lock, and that answer decides.
 */
@Injectable()
export class TopupRefundQueryService {
  private readonly logger = new Logger(TopupRefundQueryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly topups: TopupRefundReadRepository,
    private readonly refunds: RefundRepository,
    private readonly wallet: CreditWalletClient,
    private readonly settings: CachedSettingsReader,
  ) {}

  async listTopupTransactions({
    page,
    limit,
  }: TopupTransactionsQueryDto): Promise<PaginatedResult<AdminTopupTransaction>> {
    const { charges, total } = await this.topups.listBoughtCreditCharges((page - 1) * limit, limit);
    // One balance read per user, however many top-ups they bought.
    const users = [...new Set(charges.map((charge) => charge.userId))];
    const free = new Map(
      await Promise.all(
        users.map(async (userId) => [userId, await this.freeCreditMicroUsd(userId)] as const),
      ),
    );
    const staleBefore = this.refunds.staleCallBefore();
    const data = charges.flatMap((charge) => {
      const { capturedAt } = charge;
      return capturedAt === null
        ? []
        : [
            toAdminTopupTransaction(
              { ...charge, capturedAt },
              free.get(charge.userId) ?? null,
              staleBefore,
            ),
          ];
    });
    return { data, meta: { total, page, limit, totalPages: Math.ceil(total / limit) } };
  }

  private async freeCreditMicroUsd(userId: string): Promise<bigint | null> {
    try {
      const balance = await this.wallet.read(userId);
      const settleMs = this.settings.get(paymentSettingsRegistry.settings.creditReversalSettleMs);
      const open = await this.refunds.listOpenTopupRefunds(userId, this.prisma);
      const unsettled = await this.refunds.listUnsettledReversalCredits(
        userId,
        new Date(Date.now() - settleMs),
        this.prisma,
      );
      return unspentBoughtMicroUsd(balance) - claimedCreditMicroUsd(open, unsettled);
    } catch {
      this.logger.warn(`freeCreditMicroUsd: unspent credit unknown for user=${userId}`);
      return null;
    }
  }
}
