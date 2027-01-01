import { and, or } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';
import { PaymentTransactionStatus, PaymentTransactionType } from '@claw/shared-types';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  type PriceVersionSubscriberCount,
  type SubscriptionMetricRow,
  type TransactionMetricRow,
} from '../types/billing-dashboard.types';

@Injectable()
export class BillingDashboardRepository {
  constructor(private readonly prisma: PrismaService) {}

  async transactionMetrics(from: Date): Promise<TransactionMetricRow[]> {
    const rows = await this.prisma.orm.public.PaymentTransaction.where((transaction) =>
      and(
        transaction.createdAt.gte(from),
        or(
          and(
            transaction.type.in([
              PaymentTransactionType.CHARGE,
              PaymentTransactionType.RENEWAL,
              PaymentTransactionType.PRORATION_CHARGE,
            ]),
            transaction.status.eq(PaymentTransactionStatus.CAPTURED),
          ),
          and(
            transaction.type.in([PaymentTransactionType.REFUND, PaymentTransactionType.CHARGEBACK]),
            transaction.status.in([
              PaymentTransactionStatus.REFUNDED,
              PaymentTransactionStatus.REVERSED,
            ]),
          ),
        ),
      ),
    )
      .groupBy('currency', 'type', 'status')
      .aggregate((agg) => ({ amountMinor: agg.sum('amountMinor'), count: agg.count() }));
    return rows.map((row) => ({
      currency: row.currency,
      type: row.type,
      status: row.status,
      amountMinor: row.amountMinor ?? 0,
      count: row.count,
    }));
  }

  async subscriptionMetrics(): Promise<SubscriptionMetricRow[]> {
    const rows = await this.prisma.orm.public.Subscription.groupBy(
      'planId',
      'planSlug',
      'planPriceVersionId',
      'status',
    )
      .orderBy([(group) => group.planSlug.asc(), (group) => group.status.asc()])
      .aggregate((agg) => ({ count: agg.count() }));
    return rows.map((row) => ({
      planId: row.planId,
      planSlug: row.planSlug,
      planPriceVersionId: row.planPriceVersionId,
      status: row.status,
      count: row.count,
    }));
  }

  async countChurned(from: Date): Promise<number> {
    return this.prisma.orm.public.Subscription.where((subscription) =>
      and(
        subscription.updatedAt.gte(from),
        subscription.status.in(['CANCELLED', 'EXPIRED', 'REFUNDED', 'CHARGEBACK']),
      ),
    )
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  async countFailedPayments(from: Date): Promise<number> {
    return this.prisma.orm.public.PaymentTransaction.where({
      status: PaymentTransactionStatus.FAILED,
    })
      .where((transaction) => transaction.createdAt.gte(from))
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  async priceVersionSubscriberCounts(planId: string): Promise<PriceVersionSubscriberCount[]> {
    const rows = await this.prisma.orm.public.Subscription.where({ planId })
      .groupBy('planPriceVersionId')
      .orderBy((group) => group.planPriceVersionId.asc())
      .aggregate((agg) => ({ count: agg.count() }));
    return rows.map((row) => ({
      planPriceVersionId: row.planPriceVersionId,
      count: row.count,
    }));
  }
}
