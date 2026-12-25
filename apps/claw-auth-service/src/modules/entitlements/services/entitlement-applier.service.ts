import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  EntitlementGrantType,
  PlanAssignmentStatus,
  type Prisma,
  type UserPlanAssignment,
} from '../../../generated/prisma';
import {
  ENTITLEMENT_GRANTING_PATTERNS,
  ENTITLEMENT_REVOKING_PATTERNS,
  FREE_PLAN_SLUG,
} from '../constants/entitlement-inbox.constants';
import { PLAN_TRIAL_DEFAULT_DAYS } from '../../plans/constants/plan-trial.constants';
import { onSalePriceVersionId } from '../../plans/utilities/on-sale-price-version.utility';
import { addTrialDays } from '../../plans/utilities/trial-expiry.utility';
import { type ApplyEntitlementInput } from '../types/entitlement-inbox.types';

// Applies a verified billing event to the user's plan.
//
// The whole change — assignment row, active-plan pointer, entitlement window —
// happens in one transaction, so a user is never left pointing at a plan whose
// assignment failed to write.
//
// Grant provenance is PAID_SUBSCRIPTION and the source event id is recorded, so
// a paid entitlement remains permanently distinguishable from an admin grant in
// every downstream report.
@Injectable()
export class EntitlementApplierService {
  private readonly logger = new Logger(EntitlementApplierService.name);

  constructor(private readonly prisma: PrismaService) {}

  // Returns false when the event is older than what has already been applied.
  async apply(input: ApplyEntitlementInput): Promise<boolean> {
    if (ENTITLEMENT_REVOKING_PATTERNS.includes(input.pattern)) {
      return this.revoke(input);
    }
    if (!ENTITLEMENT_GRANTING_PATTERNS.includes(input.pattern)) {
      this.logger.warn(`apply: no entitlement effect for pattern ${input.pattern}`);
      return false;
    }
    return this.grant(input);
  }

  private async grant(input: ApplyEntitlementInput): Promise<boolean> {
    if (input.planId === null) {
      this.logger.error(`grant: ${input.pattern} carried no planId — refusing`);
      return false;
    }
    const current = await this.prisma.userPlanAssignment.findFirst({
      where: { userId: input.userId, status: PlanAssignmentStatus.ACTIVE },
      orderBy: { startsAt: 'desc' },
    });
    // Out-of-order delivery: an older event must never overwrite newer state.
    if (current && current.startsAt.getTime() > input.effectiveAtMs) {
      return false;
    }

    const planId = input.planId;
    const planPriceVersionId = await this.priceVersionFor(input, planId, current);
    await this.prisma.$transaction(async (tx) => {
      if (current) {
        await tx.userPlanAssignment.update({
          where: { id: current.id },
          data: { status: PlanAssignmentStatus.EXPIRED, endsAt: new Date(input.effectiveAtMs) },
        });
      }
      await tx.userPlanAssignment.create({
        data: {
          userId: input.userId,
          planId,
          planPriceVersionId,
          status: PlanAssignmentStatus.ACTIVE,
          // Provenance is what keeps a paid entitlement distinguishable from an
          // admin grant forever.
          grantType: EntitlementGrantType.PAID_SUBSCRIPTION,
          entitlementValidUntil: new Date(input.entitlementValidUntilMs),
          sourceSubscriptionId: input.subscriptionId,
          sourceEventId: input.sourceEventId,
          startsAt: new Date(input.effectiveAtMs),
        },
      });
      // Super-administrator exemption, deliberate: this write is system-driven,
      // not actor-driven. A legitimate billing event that cannot be applied
      // protects nobody — it poisons the consumer retry loop. See
      // rules/35-super-administrator-and-privilege-boundaries.md rule 8.
      await tx.user.update({
        where: { id: input.userId },
        data: { activePlanId: planId },
      });
    });
    this.logger.log(`grant: user=${input.userId} plan=${planId}`);
    return true;
  }

  /**
   * What the user pays: the version the event names, when it is one of that plan's (also a retired one, bought at
   * an earlier checkout). An event without one, from an older producer, keeps the paid version the user already
   * holds on the same plan, else takes the version on sale.
   */
  private async priceVersionFor(
    input: ApplyEntitlementInput,
    planId: string,
    current: UserPlanAssignment | null,
  ): Promise<string | null> {
    if (input.planPriceVersionId !== null) {
      const named = await this.prisma.planPriceVersion.findUnique({
        where: { id: input.planPriceVersionId },
        select: { planId: true },
      });
      if (named?.planId === planId) {
        return input.planPriceVersionId;
      }
      this.logger.warn(`grant: ${input.pattern} named a price version that is not the plan's`);
    }
    return current?.planId === planId &&
      current.grantType === EntitlementGrantType.PAID_SUBSCRIPTION &&
      current.planPriceVersionId !== null
      ? current.planPriceVersionId
      : onSalePriceVersionId(this.prisma, planId);
  }

  private async revoke(input: ApplyEntitlementInput): Promise<boolean> {
    const freePlan = await this.prisma.plan.findUnique({ where: { slug: FREE_PLAN_SLUG } });
    if (!freePlan) {
      this.logger.error('revoke: no free plan configured — cannot downgrade safely');
      return false;
    }
    const current = await this.prisma.userPlanAssignment.findFirst({
      where: { userId: input.userId, status: PlanAssignmentStatus.ACTIVE },
      orderBy: { startsAt: 'desc' },
    });
    if (current && current.startsAt.getTime() > input.effectiveAtMs) {
      return false;
    }

    const startedAt = new Date();
    // The free plan's own length (ADR-140). The default only covers a free plan
    // that is not flagged as a trial, which has no length to read.
    const expiresAt = addTrialDays(
      startedAt,
      freePlan.trialDurationDays ?? PLAN_TRIAL_DEFAULT_DAYS,
    );
    await this.prisma.$transaction((tx) =>
      this.moveToFree(tx, input, freePlan.id, current, { startedAt, expiresAt }),
    );
    this.logger.warn(`revoke: user=${input.userId} downgraded to free by ${input.pattern}`);
    return true;
  }

  /** Ends the current assignment and starts the free plan; a trial already used keeps its own end date. */
  private async moveToFree(
    tx: Prisma.TransactionClient,
    input: ApplyEntitlementInput,
    freePlanId: string,
    current: UserPlanAssignment | null,
    newTrial: { startedAt: Date; expiresAt: Date },
  ): Promise<void> {
    if (current) {
      await tx.userPlanAssignment.update({
        where: { id: current.id },
        data: { status: PlanAssignmentStatus.CANCELLED, endsAt: new Date(input.effectiveAtMs) },
      });
    }
    const redemption = await tx.planTrialRedemption.findUnique({
      where: { userId: input.userId },
      select: { expiresAt: true },
    });
    const entitlementValidUntil = redemption?.expiresAt ?? newTrial.expiresAt;
    const assignment = await tx.userPlanAssignment.create({
      data: {
        userId: input.userId,
        planId: freePlanId,
        planPriceVersionId: await onSalePriceVersionId(tx, freePlanId),
        status: PlanAssignmentStatus.ACTIVE,
        grantType: EntitlementGrantType.FREE_DEFAULT,
        grantReason: `Revoked by ${input.pattern}`,
        sourceEventId: input.sourceEventId,
        startsAt: new Date(input.effectiveAtMs),
        entitlementValidUntil,
      },
    });
    if (redemption === null) {
      await tx.planTrialRedemption.create({
        data: {
          userId: input.userId,
          planId: freePlanId,
          assignmentId: assignment.id,
          ...newTrial,
        },
      });
    }
    // Super-administrator exemption, deliberate: this write is system-driven,
    // not actor-driven. A legitimate billing event that cannot be applied
    // protects nobody — it poisons the consumer retry loop. See
    // rules/35-super-administrator-and-privilege-boundaries.md rule 8.
    await tx.user.update({
      where: { id: input.userId },
      data: { activePlanId: freePlanId },
    });
  }
}
