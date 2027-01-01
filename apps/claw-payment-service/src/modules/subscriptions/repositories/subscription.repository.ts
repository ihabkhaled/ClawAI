import { and } from '@prisma/orm-postgres/orm-client';
import { Injectable, Logger } from '@nestjs/common';
import { SubscriptionStatus } from '@claw/shared-types';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { resolveUniqueActiveKey } from '../../../common/utilities/subscription-state-machine.utility';
import type { Subscription } from '../../../generated/prisma';
import type {
  CreateSubscriptionData,
  SchedulePlanRetirementInput,
  SubscriptionStatusChange,
} from '../types/subscription-repository.types';

// Pure data access. No business rules, no throwing — the service decides what a
// null means. Status is never written here without a caller having already run
// it through assertTransition().
@Injectable()
export class SubscriptionRepository {
  private readonly logger = new Logger(SubscriptionRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  async create(data: CreateSubscriptionData): Promise<Subscription> {
    this.logger.debug(`create: user=${data.userId} plan=${data.planSlug} gateway=${data.gateway}`);
    return this.prisma.orm.public.Subscription.create({
      ...data,
      // Derived, never caller-supplied: this column is the database-level
      // guarantee of one effective subscription per user.
      uniqueActiveKey: resolveUniqueActiveKey(data.status as SubscriptionStatus, data.userId),
    });
  }

  async findById(id: string): Promise<Subscription | null> {
    this.logger.debug(`findById: ${id}`);
    return this.prisma.orm.public.Subscription.where({ id }).first();
  }

  // The user's one effective subscription, or null for a free user.
  async findActiveByUserId(userId: string): Promise<Subscription | null> {
    this.logger.debug(`findActiveByUserId: ${userId}`);
    return this.prisma.orm.public.Subscription.where({ uniqueActiveKey: userId }).first();
  }

  async findAllByUserId(userId: string): Promise<Subscription[]> {
    this.logger.debug(`findAllByUserId: ${userId}`);
    return this.prisma.orm.public.Subscription.where({ userId })
      .orderBy((subscription) => subscription.createdAt.desc())
      .all();
  }

  async schedulePlanRetirementIfUnchanged(input: SchedulePlanRetirementInput): Promise<boolean> {
    this.logger.debug(`schedulePlanRetirementIfUnchanged: id=${input.subscriptionId}`);
    const result = await this.prisma.orm.public.Subscription.where({
      id: input.subscriptionId,
      version: input.expectedVersion,
      scheduledPlanId: null,
      scheduledEffectiveAt: null,
    }).updateAndCount((subscription, { fns }) => ({
      scheduledPlanId: input.replacementPlanId,
      scheduledPlanSlug: input.replacementPlanSlug,
      scheduledPlanPriceVersionId: input.replacementPlanPriceVersionId,
      scheduledAmountMinor: input.replacementAmountMinor,
      scheduledBillingInterval: input.billingInterval,
      scheduledEffectiveAt: input.effectiveAt,
      scheduledChangeReason: input.reason,
      version: fns.add(subscription.version, 1),
    }));
    return result === 1;
  }

  // Looks a subscription up from a webhook by the blind index of its gateway
  // id, so the plaintext provider id is never stored or queried.
  async findByGatewayLookupHash(gateway: string, lookupHash: string): Promise<Subscription | null> {
    this.logger.debug(`findByGatewayLookupHash: gateway=${gateway}`);
    return this.prisma.orm.public.Subscription.where({
      gateway,
      gatewaySubscriptionLookupHash: lookupHash,
    }).first();
  }

  // Optimistic-concurrency update. Matching on the expected `version` is what
  // stops two simultaneous upgrades from both committing: the loser matches
  // zero rows and gets null back, which the service turns into a conflict.
  async updateStatusIfVersionMatches(
    change: SubscriptionStatusChange,
  ): Promise<Subscription | null> {
    this.logger.debug(
      `updateStatusIfVersionMatches: id=${change.id} to=${change.status} v=${String(change.expectedVersion)}`,
    );
    const result = await this.prisma.orm.public.Subscription.where({
      id: change.id,
      version: change.expectedVersion,
    }).updateAndCount((subscription, { fns }) => ({
      ...change.data,
      status: change.status,
      uniqueActiveKey: resolveUniqueActiveKey(change.status, change.userId),
      version: fns.add(subscription.version, 1),
    }));
    if (result === 0) {
      this.logger.warn(`updateStatusIfVersionMatches: version conflict on ${change.id}`);
      return null;
    }
    return this.findById(change.id);
  }

  // Subscriptions whose grace window has closed, for the downgrade sweep.
  async findGraceExpired(now: Date, limit: number): Promise<Subscription[]> {
    this.logger.debug(`findGraceExpired: before=${now.toISOString()} limit=${String(limit)}`);
    return this.prisma.orm.public.Subscription.where({ status: SubscriptionStatus.PAST_DUE })
      .where((subscription) =>
        and(subscription.gracePeriodEndsAt.isNotNull(), subscription.gracePeriodEndsAt.lte(now)),
      )
      .orderBy((subscription) => subscription.gracePeriodEndsAt.asc())
      .limit(limit)
      .all();
  }

  async countGraceExpired(now: Date): Promise<number> {
    return this.prisma.orm.public.Subscription.where({ status: SubscriptionStatus.PAST_DUE })
      .where((subscription) =>
        and(subscription.gracePeriodEndsAt.isNotNull(), subscription.gracePeriodEndsAt.lte(now)),
      )
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  // Downgrades that have come due.
  async findDueScheduledChanges(now: Date, limit: number): Promise<Subscription[]> {
    this.logger.debug(`findDueScheduledChanges: before=${now.toISOString()}`);
    return this.prisma.orm.public.Subscription.where((subscription) =>
      and(
        subscription.uniqueActiveKey.isNotNull(),
        subscription.scheduledEffectiveAt.isNotNull(),
        subscription.scheduledEffectiveAt.lte(now),
      ),
    )
      .orderBy((subscription) => subscription.scheduledEffectiveAt.asc())
      .limit(limit)
      .all();
  }

  async countDueScheduledChanges(now: Date): Promise<number> {
    return this.prisma.orm.public.Subscription.where((subscription) =>
      and(
        subscription.uniqueActiveKey.isNotNull(),
        subscription.scheduledEffectiveAt.isNotNull(),
        subscription.scheduledEffectiveAt.lte(now),
      ),
    )
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  // Entitlement-bearing subscriptions whose window has lapsed without renewal —
  // the reconciliation job's "should this still be active?" query.
  async findLapsedEntitlements(now: Date, limit: number): Promise<Subscription[]> {
    this.logger.debug(`findLapsedEntitlements: before=${now.toISOString()}`);
    return this.prisma.orm.public.Subscription.where((subscription) =>
      and(subscription.uniqueActiveKey.isNotNull(), subscription.entitlementValidUntil.lte(now)),
    )
      .orderBy((subscription) => subscription.entitlementValidUntil.asc())
      .limit(limit)
      .all();
  }

  async countLapsedEntitlements(now: Date): Promise<number> {
    return this.prisma.orm.public.Subscription.where((subscription) =>
      and(subscription.uniqueActiveKey.isNotNull(), subscription.entitlementValidUntil.lte(now)),
    )
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  async countByStatus(status: SubscriptionStatus): Promise<number> {
    this.logger.debug(`countByStatus: ${status}`);
    return this.prisma.orm.public.Subscription.where({ status })
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  async findProviderBoundNonTerminal(limit: number): Promise<Subscription[]> {
    return this.prisma.orm.public.Subscription.where((subscription) =>
      and(
        subscription.encryptedGatewaySubscriptionId.isNotNull(),
        subscription.status.in([
          SubscriptionStatus.PENDING,
          SubscriptionStatus.INCOMPLETE,
          SubscriptionStatus.ACTIVE,
          SubscriptionStatus.PAST_DUE,
          SubscriptionStatus.PAUSED,
          SubscriptionStatus.CANCEL_AT_PERIOD_END,
        ]),
      ),
    )
      .orderBy((subscription) => subscription.updatedAt.asc())
      .limit(limit)
      .all();
  }

  async countProviderBoundNonTerminal(): Promise<number> {
    return this.prisma.orm.public.Subscription.where((subscription) =>
      and(
        subscription.encryptedGatewaySubscriptionId.isNotNull(),
        subscription.status.in([
          SubscriptionStatus.PENDING,
          SubscriptionStatus.INCOMPLETE,
          SubscriptionStatus.ACTIVE,
          SubscriptionStatus.PAST_DUE,
          SubscriptionStatus.PAUSED,
          SubscriptionStatus.CANCEL_AT_PERIOD_END,
        ]),
      ),
    )
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }
}
