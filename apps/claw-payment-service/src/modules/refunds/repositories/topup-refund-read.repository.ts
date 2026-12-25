import { Injectable } from '@nestjs/common';
import { PaymentTransactionStatus, PaymentTransactionType } from '@claw/shared-types';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type BoughtCreditChargePage } from '../types/topup-refund.types';

@Injectable()
export class TopupRefundReadRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Captured top-ups, newest first. A refund writes a new row and leaves the charge CAPTURED, so a
   * fully refunded one stays listed.
   */
  async listBoughtCreditCharges(skip: number, take: number): Promise<BoughtCreditChargePage> {
    const where = {
      type: PaymentTransactionType.CREDIT_TOPUP,
      status: PaymentTransactionStatus.CAPTURED,
      capturedAt: { not: null },
    };
    const [charges, total] = await Promise.all([
      this.prisma.paymentTransaction.findMany({
        where,
        // The id settles the order of two captures at one instant, so no row repeats across pages.
        orderBy: [{ capturedAt: 'desc' }, { id: 'desc' }],
        skip,
        take,
        select: {
          id: true,
          userId: true,
          gateway: true,
          amountMinor: true,
          currency: true,
          capturedAt: true,
          priceSnapshotJson: true,
          refunds: {
            select: {
              id: true,
              amountMinor: true,
              status: true,
              automatic: true,
              providerRefundId: true,
              failureCode: true,
              createdAt: true,
              updatedAt: true,
            },
          },
        },
      }),
      this.prisma.paymentTransaction.count({ where }),
    ]);
    return { charges, total };
  }
}
