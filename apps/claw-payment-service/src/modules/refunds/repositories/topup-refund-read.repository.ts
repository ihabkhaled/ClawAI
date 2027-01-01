import { Injectable } from '@nestjs/common';
import { PaymentTransactionStatus, PaymentTransactionType } from '@claw/shared-types';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type BoughtCreditChargePage } from '../types/topup-refund.types';
import { type PrismaModels } from '../../../generated/prisma/client';

@Injectable()
export class TopupRefundReadRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Captured top-ups, newest first. A refund writes a new row and leaves the charge CAPTURED, so a
   * fully refunded one stays listed.
   */
  async listBoughtCreditCharges(skip: number, take: number): Promise<BoughtCreditChargePage> {
    const captured = (): ReturnType<PrismaModels['PaymentTransaction']['where']> =>
      this.prisma.orm.public.PaymentTransaction.where({
        type: PaymentTransactionType.CREDIT_TOPUP,
        status: PaymentTransactionStatus.CAPTURED,
      }).where((charge) => charge.capturedAt.isNotNull());
    const [charges, { total }] = await Promise.all([
      captured()
        .select(
          'id',
          'userId',
          'gateway',
          'amountMinor',
          'currency',
          'capturedAt',
          'priceSnapshotJson',
        )
        .include('refunds', (refunds) =>
          refunds.select(
            'id',
            'amountMinor',
            'status',
            'automatic',
            'providerRefundId',
            'failureCode',
            'createdAt',
            'updatedAt',
          ),
        )
        // The id settles the order of two captures at one instant, so no row repeats across pages.
        .orderBy([(charge) => charge.capturedAt.desc(), (charge) => charge.id.desc()])
        .offset(skip)
        .limit(take)
        .all(),
      captured().aggregate((agg) => ({ total: agg.count() })),
    ]);
    return { charges, total };
  }
}
