import { or } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  type BillingIntervalKind,
  EntitlementGrantType,
  type PlanPriceVersion,
  PriceChangeNoticeStatus,
} from '../../../generated/prisma';
import { type PrismaModels } from '../../../generated/prisma/client';
import { type PaidPlanTerm } from '../types/buyer-price.types';

/** What one buyer paid before and was told about since. */
@Injectable()
export class BuyerPriceRepository {
  constructor(private readonly prisma: PrismaService) {}

  findOnSale(planId: string, interval: BillingIntervalKind): Promise<PlanPriceVersion | null> {
    return this.prisma.orm.public.PlanPriceVersion.where({
      activeKey: `${planId}:${interval}`,
    }).first();
  }

  async listOnSale(planIds: string[]): Promise<PlanPriceVersion[]> {
    return this.prisma.orm.public.PlanPriceVersion.where({ isActive: true })
      .where((version) => version.planId.in(planIds))
      .orderBy([(version) => version.planId.asc(), (version) => version.billingInterval.asc()])
      .all();
  }

  /** The plans this user holds a running bought term of. */
  async findRunningPaidPlanIds(userId: string, now: Date): Promise<string[]> {
    const rows = await this.runningPaid(userId, now).select('planId').distinct('planId').all();
    return rows.map((row) => row.planId);
  }

  private runningPaid(userId: string, now: Date): PrismaModels['UserPlanAssignment'] {
    return this.prisma.orm.public.UserPlanAssignment.where({
      userId,
      grantType: EntitlementGrantType.PAID_SUBSCRIPTION,
      paidRefundedAt: null,
    }).where((assignment) => assignment.entitlementValidUntil.gt(now));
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
    const row = await this.runningPaid(userId, now)
      .where({ planId })
      .include('planPriceVersion')
      .orderBy((assignment) => assignment.startsAt.desc())
      .first();
    return row === null ? null : { startsAt: row.startsAt, version: row.planPriceVersion };
  }

  /** The lowest price this plan and length had on sale at any moment since `at`. */
  findCheapestSince(
    planId: string,
    interval: BillingIntervalKind,
    currency: string,
    at: Date,
  ): Promise<PlanPriceVersion | null> {
    return this.prisma.orm.public.PlanPriceVersion.where({
      planId,
      billingInterval: interval,
      currency,
    })
      .where((version) => or(version.retiredAt.isNull(), version.retiredAt.gt(at)))
      .orderBy([(version) => version.amountMinor.asc(), (version) => version.version.desc()])
      .first();
  }

  /** The dearest price of this plan and length that a sent mail named to this user. */
  async findTold(
    userId: string,
    planId: string,
    interval: BillingIntervalKind,
    currency: string,
  ): Promise<PlanPriceVersion | null> {
    const notices = await this.prisma.orm.public.PriceChangeNotice.where({
      userId,
      currency,
      status: PriceChangeNoticeStatus.SENT,
    })
      .select('newPriceVersionId')
      .all();
    if (notices.length === 0) {
      return null;
    }
    return this.prisma.orm.public.PlanPriceVersion.where({
      planId,
      billingInterval: interval,
      currency,
    })
      .where((version) => version.id.in(notices.map((notice) => notice.newPriceVersionId)))
      .orderBy((version) => version.amountMinor.desc())
      .first();
  }
}
