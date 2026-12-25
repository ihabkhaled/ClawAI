import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  type BillingIntervalKind,
  EntitlementGrantType,
  PlanAssignmentStatus,
  PlanLifecycleStatus,
  PriceChangeNoticeStatus,
  UserStatus,
} from '../../../generated/prisma';
import { PRICE_CHANGE_NOTICE_PAGE_SIZE } from '../constants/price-change-notice.constants';
import type {
  NoticeCandidate,
  NoticeClaim,
  NoticePriceVersion,
} from '../types/price-change-notice.types';

@Injectable()
export class PriceChangeNoticeRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Terms paid for through payment-service that end in the window: a granted, promotional, trial or free plan
   * pays nothing and is never read. A plan that can no longer be bought, and a banned account, get no mail.
   */
  async findCandidates(now: Date, until: Date, after: string | null): Promise<NoticeCandidate[]> {
    const rows = await this.prisma.userPlanAssignment.findMany({
      where: {
        ...(after === null ? {} : { id: { gt: after } }),
        status: PlanAssignmentStatus.ACTIVE,
        grantType: EntitlementGrantType.PAID_SUBSCRIPTION,
        sourceSubscriptionId: { not: null },
        planPriceVersionId: { not: null },
        entitlementValidUntil: { gt: now, lte: until },
        user: {
          status: UserStatus.ACTIVE,
          OR: [{ bannedAt: null }, { bannedUntil: { lte: now } }],
        },
        plan: { isActive: true, isPublic: true, lifecycleStatus: PlanLifecycleStatus.ACTIVE },
      },
      include: {
        user: { select: { email: true, firstName: true, languagePreference: true } },
        plan: { select: { name: true, paygCreditPercentBps: true } },
        planPriceVersion: true,
      },
      orderBy: { id: 'asc' },
      take: PRICE_CHANGE_NOTICE_PAGE_SIZE,
    });
    return rows.flatMap((row) =>
      row.planPriceVersion === null ||
      row.entitlementValidUntil === null ||
      row.sourceSubscriptionId === null
        ? []
        : [
            {
              assignmentId: row.id,
              subscriptionId: row.sourceSubscriptionId,
              userId: row.userId,
              email: row.user.email,
              firstName: row.user.firstName,
              locale: row.user.languagePreference,
              planId: row.planId,
              planName: row.plan.name,
              planCreditPercentBps: row.plan.paygCreditPercentBps,
              startsAt: row.startsAt,
              validUntil: row.entitlementValidUntil,
              pinned: row.planPriceVersion,
            },
          ],
    );
  }

  findOnSale(planId: string, interval: BillingIntervalKind): Promise<NoticePriceVersion | null> {
    return this.prisma.planPriceVersion.findUnique({
      where: { activeKey: `${planId}:${interval}` },
    });
  }

  /** The version of a term that was on sale when the term started. */
  findPaidVersion(
    planId: string,
    interval: BillingIntervalKind,
    at: Date,
  ): Promise<NoticePriceVersion | null> {
    return this.prisma.planPriceVersion.findFirst({
      where: { planId, billingInterval: interval, effectiveFrom: { lte: at } },
      orderBy: [{ effectiveFrom: 'desc' }, { version: 'desc' }],
    });
  }

  /**
   * Takes the right to send, before anything is sent. The unique keys decide, so parallel runs and a
   * restart cannot make a second mail. Only a send the mail server refused may be taken again.
   */
  async claim(claim: NoticeClaim, maxAttempts: number): Promise<string | null> {
    const created = await this.prisma.priceChangeNotice.createManyAndReturn({
      data: [claim],
      skipDuplicates: true,
      select: { id: true },
    });
    if (created[0] !== undefined) {
      return created[0].id;
    }
    const failed = await this.prisma.priceChangeNotice.findUnique({
      where: {
        userId_newPriceVersionId: {
          userId: claim.userId,
          newPriceVersionId: claim.newPriceVersionId,
        },
      },
      select: { id: true },
    });
    if (failed === null) {
      return null;
    }
    const { count } = await this.prisma.priceChangeNotice.updateMany({
      where: {
        id: failed.id,
        status: PriceChangeNoticeStatus.FAILED,
        attempts: { lt: maxAttempts },
      },
      data: { status: PriceChangeNoticeStatus.SENDING, attempts: { increment: 1 } },
    });
    return count === 1 ? failed.id : null;
  }

  async markSent(id: string, sentAt: Date): Promise<void> {
    await this.prisma.priceChangeNotice.update({
      where: { id },
      data: { status: PriceChangeNoticeStatus.SENT, sentAt, failureCode: null },
    });
  }

  async markFailed(id: string, failureCode: string): Promise<void> {
    await this.prisma.priceChangeNotice.update({
      where: { id },
      data: { status: PriceChangeNoticeStatus.FAILED, failureCode },
    });
  }
}
