import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  type BillingIntervalKind,
  EntitlementGrantType,
  type PlanPriceVersion,
  PriceChangeNoticeStatus,
  type Prisma,
} from '../../../generated/prisma';
import { type PaidPlanTerm } from '../types/buyer-price.types';

/** What one buyer paid before and was told about since. */
@Injectable()
export class BuyerPriceRepository {
  constructor(private readonly prisma: PrismaService) {}

  findOnSale(planId: string, interval: BillingIntervalKind): Promise<PlanPriceVersion | null> {
    return this.prisma.planPriceVersion.findUnique({
      where: { activeKey: `${planId}:${interval}` },
    });
  }

  listOnSale(planIds: string[]): Promise<PlanPriceVersion[]> {
    return this.prisma.planPriceVersion.findMany({
      where: { planId: { in: planIds }, isActive: true },
      orderBy: [{ planId: 'asc' }, { billingInterval: 'asc' }],
    });
  }

  /** The plans this user holds a running bought term of. */
  async findRunningPaidPlanIds(userId: string, now: Date): Promise<string[]> {
    const rows = await this.prisma.userPlanAssignment.findMany({
      where: BuyerPriceRepository.runningPaid(userId, now),
      select: { planId: true },
      distinct: ['planId'],
    });
    return rows.map((row) => row.planId);
  }

  private static runningPaid(userId: string, now: Date): Prisma.UserPlanAssignmentWhereInput {
    return {
      userId,
      grantType: EntitlementGrantType.PAID_SUBSCRIPTION,
      paidRefundedAt: null,
      entitlementValidUntil: { gt: now },
    };
  }

  /**
   * The newest bought term of this plan that has not run out, grace included. A granted, trial or free
   * plan was not paid for, and a returned payment does not count.
   */
  async findRunningPaidTerm(
    userId: string,
    planId: string,
    now: Date,
  ): Promise<PaidPlanTerm | null> {
    const row = await this.prisma.userPlanAssignment.findFirst({
      where: { ...BuyerPriceRepository.runningPaid(userId, now), planId },
      include: { planPriceVersion: true },
      orderBy: { startsAt: 'desc' },
    });
    return row === null ? null : { startsAt: row.startsAt, version: row.planPriceVersion };
  }

  /** The lowest price this plan and length had on sale at any moment since `at`. */
  findCheapestSince(
    planId: string,
    interval: BillingIntervalKind,
    currency: string,
    at: Date,
  ): Promise<PlanPriceVersion | null> {
    return this.prisma.planPriceVersion.findFirst({
      where: {
        planId,
        billingInterval: interval,
        currency,
        OR: [{ retiredAt: null }, { retiredAt: { gt: at } }],
      },
      orderBy: [{ amountMinor: 'asc' }, { version: 'desc' }],
    });
  }

  /** The dearest price of this plan and length that a sent mail named to this user. */
  async findTold(
    userId: string,
    planId: string,
    interval: BillingIntervalKind,
    currency: string,
  ): Promise<PlanPriceVersion | null> {
    const notices = await this.prisma.priceChangeNotice.findMany({
      where: { userId, currency, status: PriceChangeNoticeStatus.SENT },
      select: { newPriceVersionId: true },
    });
    if (notices.length === 0) {
      return null;
    }
    return this.prisma.planPriceVersion.findFirst({
      where: {
        id: { in: notices.map((notice) => notice.newPriceVersionId) },
        planId,
        billingInterval: interval,
        currency,
      },
      orderBy: { amountMinor: 'desc' },
    });
  }
}
