import { and, or } from '@prisma/orm-postgres/orm-client';
import { requireRow, withRelation } from '@claw/shared-utilities';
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
    const rows = await this.prisma.orm.public.UserPlanAssignment.where({
      status: PlanAssignmentStatus.ACTIVE,
      grantType: EntitlementGrantType.PAID_SUBSCRIPTION,
    })
      .where((assignment) =>
        and(
          assignment.sourceSubscriptionId.isNotNull(),
          assignment.planPriceVersionId.isNotNull(),
          assignment.entitlementValidUntil.gt(now),
          assignment.entitlementValidUntil.lte(until),
          assignment.user.some((user) =>
            and(
              user.status.eq(UserStatus.ACTIVE),
              or(user.bannedAt.isNull(), user.bannedUntil.lte(now)),
            ),
          ),
          assignment.plan.some({
            isActive: true,
            isPublic: true,
            lifecycleStatus: PlanLifecycleStatus.ACTIVE,
          }),
        ),
      )
      .with((query) =>
        after === null ? query : query.where((assignment) => assignment.id.gt(after)),
      )
      .include('user', (user) => user.select('email', 'firstName', 'languagePreference'))
      .include('plan', (plan) => plan.select('name', 'paygCreditPercentBps'))
      .include('planPriceVersion')
      .orderBy((assignment) => assignment.id.asc())
      .limit(PRICE_CHANGE_NOTICE_PAGE_SIZE)
      .all();
    return rows.flatMap((loaded) => {
      const row = withRelation(withRelation(loaded, 'user'), 'plan');
      return row.planPriceVersion === null ||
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
          ];
    });
  }

  findOnSale(planId: string, interval: BillingIntervalKind): Promise<NoticePriceVersion | null> {
    return this.prisma.orm.public.PlanPriceVersion.where({
      activeKey: `${planId}:${interval}`,
    }).first();
  }

  /** The version of a term that was on sale when the term started. */
  findPaidVersion(
    planId: string,
    interval: BillingIntervalKind,
    at: Date,
  ): Promise<NoticePriceVersion | null> {
    return this.prisma.orm.public.PlanPriceVersion.where({ planId, billingInterval: interval })
      .where((version) => version.effectiveFrom.lte(at))
      .orderBy([(version) => version.effectiveFrom.desc(), (version) => version.version.desc()])
      .first();
  }

  /**
   * Takes the right to send, before anything is sent. The unique keys decide, so parallel runs and a
   * restart cannot make a second mail. Only a send the mail server refused may be taken again.
   */
  async claim(claim: NoticeClaim, rules: RetryRules, now: Date): Promise<string | null> {
    const created = await this.prisma.orm.public.PriceChangeNotice.select('id').createAll(
      [{ ...claim, attemptedAt: now }],
      { onConflict: 'skip' },
    );
    return created[0] === undefined ? this.retry(claim, rules, now) : created[0].id;
  }

  /**
   * A refused mail waits, longer after each try. The same price published again is a new version under
   * the same term and amount: it is tried at once, with fresh tries.
   */
  private async retry(claim: NoticeClaim, rules: RetryRules, now: Date): Promise<string | null> {
    const { userId, newPriceVersionId, periodEnd, newAmountMinor } = claim;
    const row =
      (await this.prisma.orm.public.PriceChangeNotice.where({
        userId,
        newPriceVersionId,
      }).first()) ??
      (await this.prisma.orm.public.PriceChangeNotice.where({
        userId,
        periodEnd,
        newAmountMinor,
      }).first());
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
    const count = await this.prisma.orm.public.PriceChangeNotice.where({
      id: row.id,
      status: PriceChangeNoticeStatus.FAILED,
      attempts: row.attempts,
      newPriceVersionId: row.newPriceVersionId,
    }).updateAndCount({
      status: PriceChangeNoticeStatus.SENDING,
      attempts: republished ? 1 : row.attempts + 1,
      attemptedAt: now,
      newPriceVersionId,
      oldPriceVersionId: claim.oldPriceVersionId,
      oldAmountMinor: claim.oldAmountMinor,
    });
    return count === 1 ? row.id : null;
  }

  countStuck(claimedBefore: Date): Promise<number> {
    return this.prisma.orm.public.PriceChangeNotice.where({
      status: PriceChangeNoticeStatus.SENDING,
    })
      .where((notice) => notice.attemptedAt.lt(claimedBefore))
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  async toldSince(userIds: string[]): Promise<ToldNotice[]> {
    const rows = await this.prisma.orm.public.PriceChangeNotice.where({
      status: PriceChangeNoticeStatus.SENT,
    })
      .where((notice) => notice.userId.in(userIds))
      .select('userId', 'sentAt')
      .all();
    return rows.flatMap(({ userId, sentAt }) => (sentAt === null ? [] : [{ userId, sentAt }]));
  }

  async markSent(id: string, sentAt: Date): Promise<void> {
    requireRow(
      await this.prisma.orm.public.PriceChangeNotice.where({ id }).updateFirst({
        status: PriceChangeNoticeStatus.SENT,
        sentAt,
        failureCode: null,
      }),
      'PriceChangeNotice',
    );
  }

  async markFailed(id: string, failureCode: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.PriceChangeNotice.where({ id }).updateFirst({
        status: PriceChangeNoticeStatus.FAILED,
        failureCode,
      }),
      'PriceChangeNotice',
    );
  }
}
