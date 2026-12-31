import { requireRow } from '@claw/shared-utilities';
import { Injectable, Logger } from '@nestjs/common';
import { RabbitMQService, StructuredLogger } from '@claw/shared-rabbitmq';
import { EventPattern, LogLevel } from '@claw/shared-types';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  EntitlementGrantType,
  PlanAssignmentStatus,
  type UserPlanAssignment,
} from '../../../generated/prisma';
import { type PrismaSession } from '../../../generated/prisma/client';
import {
  ENTITLEMENT_GRANTING_PATTERNS,
  ENTITLEMENT_REVOKING_PATTERNS,
  FREE_PLAN_SLUG,
  PAYMENT_NOT_APPLIED_ACTION,
  PAYMENT_NOT_APPLIED_ERROR,
  RETURNED_PAYMENT_PATTERNS,
  REVOKED_GRANT_REASON_PREFIX,
} from '../constants/entitlement-inbox.constants';
import { PLAN_TRIAL_DEFAULT_DAYS } from '../../plans/constants/plan-trial.constants';
import { onSalePriceVersionId } from '../../plans/utilities/on-sale-price-version.utility';
import { addTrialDays } from '../../plans/utilities/trial-expiry.utility';
import { type ApplyEntitlementInput } from '../types/entitlement-inbox.types';
import {
  findPaidFields,
  isOlderThanApplied,
  isOutOfRevocationReach,
  isUnappliedPayment,
  markPaymentReturned,
  mayEndUnpaidPlan,
} from '../utilities/paid-terms.utility';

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

  private readonly audit: StructuredLogger;

  constructor(
    private readonly prisma: PrismaService,
    rabbitMQ: RabbitMQService,
  ) {
    this.audit = new StructuredLogger(
      rabbitMQ,
      'auth-service',
      EventPattern.LOG_SERVER,
      EntitlementApplierService.name,
    );
  }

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
    const planId = input.planId;
    let unapplied = false;
    const applied = await this.prisma.transaction(async (tx) => {
      const current = await this.lockCurrentAssignment(tx, input.userId);
      // Out-of-order delivery: an older event must never overwrite newer state.
      if (current && (await isOlderThanApplied(tx, current, input))) {
        unapplied = await this.recordIfUnapplied(tx, current, input);
        return false;
      }
      const planPriceVersionId = await this.priceVersionFor(tx, input, planId, current);
      const paidFields = await findPaidFields(tx, input, planPriceVersionId);
      if (current) {
        requireRow(
          await tx.orm.public.UserPlanAssignment.where({ id: current.id }).updateFirst({
            status: PlanAssignmentStatus.EXPIRED,
            endsAt: new Date(input.effectiveAtMs),
          }),
          'UserPlanAssignment',
        );
      }
      await tx.orm.public.UserPlanAssignment.create({
        userId: input.userId,
        planId,
        planPriceVersionId,
        ...paidFields,
        status: PlanAssignmentStatus.ACTIVE,
        // Provenance is what keeps a paid entitlement distinguishable from an
        // admin grant forever.
        grantType: EntitlementGrantType.PAID_SUBSCRIPTION,
        entitlementValidUntil: new Date(input.entitlementValidUntilMs),
        sourceSubscriptionId: input.subscriptionId,
        sourceEventId: input.sourceEventId,
        startsAt: new Date(input.effectiveAtMs),
      });
      // Super-administrator exemption, deliberate: this write is system-driven,
      // not actor-driven. A legitimate billing event that cannot be applied
      // protects nobody — it poisons the consumer retry loop. See
      // rules/35-super-administrator-and-privilege-boundaries.md rule 8.
      requireRow(
        await tx.orm.public.User.where({ id: input.userId }).updateFirst({ activePlanId: planId }),
        'User',
      );
      return true;
    });
    if (applied) {
      this.logger.log(`grant: user=${input.userId} plan=${planId}`);
    }
    if (unapplied) {
      this.alertUnapplied(input, planId);
    }
    return applied;
  }

  /** Marks the inbox row of a paid event that lost to an assignment nobody paid for. */
  private async recordIfUnapplied(
    tx: PrismaSession,
    current: UserPlanAssignment,
    input: ApplyEntitlementInput,
  ): Promise<boolean> {
    if (!isUnappliedPayment(current, input)) {
      return false;
    }
    await tx.orm.public.EntitlementInboxEvent.where({
      eventId: input.sourceEventId,
    }).updateAndCount({ lastError: PAYMENT_NOT_APPLIED_ERROR });
    return true;
  }

  /** An error in the server logs, so an administrator can give the paid plan or refund it. */
  private alertUnapplied(input: ApplyEntitlementInput, planId: string): void {
    this.audit.logAction({
      level: LogLevel.ERROR,
      message: `A payment was not applied: user ${input.userId} stays on a newer assignment`,
      action: PAYMENT_NOT_APPLIED_ACTION,
      service: EntitlementApplierService.name,
      userId: input.userId,
      metadata: { eventId: input.sourceEventId, planId, subscriptionId: input.subscriptionId },
    });
  }

  /**
   * The assignment in force, read under a lock on the user's row. Events of one user that arrive together (an
   * activation and its reconciliation) then apply one after the other and leave one ACTIVE assignment.
   */
  private async lockCurrentAssignment(
    tx: PrismaSession,
    userId: string,
  ): Promise<UserPlanAssignment | null> {
    await tx.query(
      tx.raw.sql`SELECT id FROM users WHERE id = ${userId} FOR NO KEY UPDATE`
        .returnsRow({ id: 'pg/text@1' })
        .build(),
    );
    return tx.orm.public.UserPlanAssignment.where({ userId, status: PlanAssignmentStatus.ACTIVE })
      .orderBy((assignment) => assignment.startsAt.desc())
      .first();
  }

  /**
   * What the user pays: the version the event names, when it is one of that plan's (also a retired one, bought at
   * an earlier checkout). An event without one, from an older producer, keeps the paid version the user already
   * holds on the same plan, else takes the version on sale.
   */
  private async priceVersionFor(
    tx: PrismaSession,
    input: ApplyEntitlementInput,
    planId: string,
    current: UserPlanAssignment | null,
  ): Promise<string | null> {
    if (input.planPriceVersionId !== null) {
      const named = await tx.orm.public.PlanPriceVersion.where({ id: input.planPriceVersionId })
        .select('planId')
        .first();
      if (named?.planId === planId) {
        return input.planPriceVersionId;
      }
      this.logger.warn(`grant: ${input.pattern} named a price version that is not the plan's`);
    }
    return current?.planId === planId &&
      current.grantType === EntitlementGrantType.PAID_SUBSCRIPTION &&
      current.planPriceVersionId !== null
      ? current.planPriceVersionId
      : onSalePriceVersionId(tx, planId);
  }

  private async revoke(input: ApplyEntitlementInput): Promise<boolean> {
    const freePlan = await this.prisma.orm.public.Plan.where({ slug: FREE_PLAN_SLUG }).first();
    if (!freePlan) {
      this.logger.error('revoke: no free plan configured — cannot downgrade safely');
      return false;
    }
    const startedAt = new Date();
    // The free plan's own length (ADR-140). The default only covers a free plan
    // that is not flagged as a trial, which has no length to read.
    const expiresAt = addTrialDays(
      startedAt,
      freePlan.trialDurationDays ?? PLAN_TRIAL_DEFAULT_DAYS,
    );
    const applied = await this.prisma.transaction(async (tx) => {
      const current = await this.lockCurrentAssignment(tx, input.userId);
      if (input.onlyEndsOwnSubscription && !mayEndUnpaidPlan(current, input)) {
        return false;
      }
      // Before the order check: a returned payment counts even when a newer purchase arrived first.
      if (RETURNED_PAYMENT_PATTERNS.includes(input.pattern)) {
        await markPaymentReturned(tx, input, current);
      }
      if (isOutOfRevocationReach(current, input)) {
        return false;
      }
      // Out-of-order delivery: an older event must never overwrite newer state.
      if (current && (await isOlderThanApplied(tx, current, input))) {
        return false;
      }
      await this.moveToFree(tx, input, freePlan.id, current, { startedAt, expiresAt });
      return true;
    });
    if (applied) {
      this.logger.warn(`revoke: user=${input.userId} downgraded to free by ${input.pattern}`);
    }
    return applied;
  }

  /** Ends the current assignment and starts the free plan; a trial already used keeps its own end date. */
  private async moveToFree(
    tx: PrismaSession,
    input: ApplyEntitlementInput,
    freePlanId: string,
    current: UserPlanAssignment | null,
    newTrial: { startedAt: Date; expiresAt: Date },
  ): Promise<void> {
    if (current) {
      requireRow(
        await tx.orm.public.UserPlanAssignment.where({ id: current.id }).updateFirst({
          status: PlanAssignmentStatus.CANCELLED,
          endsAt: new Date(input.effectiveAtMs),
        }),
        'UserPlanAssignment',
      );
    }
    const redemption = await tx.orm.public.PlanTrialRedemption.where({ userId: input.userId })
      .select('expiresAt')
      .first();
    const entitlementValidUntil = redemption?.expiresAt ?? newTrial.expiresAt;
    const assignment = await tx.orm.public.UserPlanAssignment.create({
      userId: input.userId,
      planId: freePlanId,
      planPriceVersionId: await onSalePriceVersionId(tx, freePlanId),
      status: PlanAssignmentStatus.ACTIVE,
      grantType: EntitlementGrantType.FREE_DEFAULT,
      grantReason: `${REVOKED_GRANT_REASON_PREFIX}${input.pattern}`,
      sourceEventId: input.sourceEventId,
      startsAt: new Date(input.effectiveAtMs),
      entitlementValidUntil,
    });
    if (redemption === null) {
      await tx.orm.public.PlanTrialRedemption.create({
        userId: input.userId,
        planId: freePlanId,
        assignmentId: assignment.id,
        ...newTrial,
      });
    }
    // Super-administrator exemption, deliberate: this write is system-driven,
    // not actor-driven. A legitimate billing event that cannot be applied
    // protects nobody — it poisons the consumer retry loop. See
    // rules/35-super-administrator-and-privilege-boundaries.md rule 8.
    requireRow(
      await tx.orm.public.User.where({ id: input.userId }).updateFirst({
        activePlanId: freePlanId,
      }),
      'User',
    );
  }
}
