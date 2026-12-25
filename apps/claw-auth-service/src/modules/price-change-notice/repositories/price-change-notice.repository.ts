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
import { retryDelayMs } from '../utilities/price-change-retry.utility';
import type {
  NoticeCandidate,
  NoticeClaim,
  NoticePriceVersion,
  RetryRules,
  ToldNotice,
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
  async claim(claim: NoticeClaim, rules: RetryRules, now: Date): Promise<string | null> {
    const created = await this.prisma.priceChangeNotice.createManyAndReturn({
      data: [{ ...claim, attemptedAt: now }],
      skipDuplicates: true,
      select: { id: true },
    });
    return created[0] === undefined ? this.retry(claim, rules, now) : created[0].id;
  }

  /**
   * A refused mail waits, longer after each try. The same price published again is a new version under
   * the same term and amount: it is tried at once, with fresh tries.
   */
  private async retry(claim: NoticeClaim, rules: RetryRules, now: Date): Promise<string | null> {
    const { userId, newPriceVersionId, periodEnd, newAmountMinor } = claim;
    const row =
      (await this.prisma.priceChangeNotice.findUnique({
        where: { userId_newPriceVersionId: { userId, newPriceVersionId } },
      })) ??
      (await this.prisma.priceChangeNotice.findUnique({
        where: { userId_periodEnd_newAmountMinor: { userId, periodEnd, newAmountMinor } },
      }));
    if (row?.status !== PriceChangeNoticeStatus.FAILED) {
      return null;
    }
    const republished = row.newPriceVersionId !== newPriceVersionId;
    const waited =
      now.getTime() - row.attemptedAt.getTime() >=
      retryDelayMs(row.attempts, rules.retryBaseHours, rules.retryMaxHours);
    if (!republished && (row.attempts >= rules.maxAttempts || !waited)) {
      return null;
    }
    const { count } = await this.prisma.priceChangeNotice.updateMany({
      where: {
        id: row.id,
        status: PriceChangeNoticeStatus.FAILED,
        attempts: row.attempts,
        newPriceVersionId: row.newPriceVersionId,
      },
      data: {
        status: PriceChangeNoticeStatus.SENDING,
        attempts: republished ? 1 : row.attempts + 1,
        attemptedAt: now,
        newPriceVersionId,
        oldPriceVersionId: claim.oldPriceVersionId,
        oldAmountMinor: claim.oldAmountMinor,
      },
    });
    return count === 1 ? row.id : null;
  }

  countStuck(claimedBefore: Date): Promise<number> {
    return this.prisma.priceChangeNotice.count({
      where: { status: PriceChangeNoticeStatus.SENDING, attemptedAt: { lt: claimedBefore } },
    });
  }

  async toldSince(userIds: string[]): Promise<ToldNotice[]> {
    const rows = await this.prisma.priceChangeNotice.findMany({
      where: { userId: { in: userIds }, status: PriceChangeNoticeStatus.SENT },
      select: { userId: true, sentAt: true },
    });
    return rows.flatMap(({ userId, sentAt }) => (sentAt === null ? [] : [{ userId, sentAt }]));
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
