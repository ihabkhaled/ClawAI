import { Injectable } from '@nestjs/common';
import { isUniqueViolationOnUser } from '../utilities/prisma-error.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { POPULAR_PLAN_KEY } from '../constants/popular-plan.constants';
import {
  OPEN_RESEARCH_ALLOWANCE_RULE,
  RESEARCH_ALLOWANCE_FEATURES,
} from '../constants/research-allowance.constants';
import { upsertFeatureRuleOn } from '../utilities/feature-rule-write.utility';
import { splitFileAllowance } from '../utilities/file-allowance-rule.utility';
import {
  type PlanFileAllowanceChange,
  type PlanFileAllowanceFields,
  type PlanFileRuleWrite,
} from '../types/plan-file-allowance.types';
import { toPluginCallsRule } from '../utilities/plugin-calls-rule.utility';
import { addTrialDays } from '../utilities/trial-expiry.utility';
import {
  PlanFeatureKey,
  PlanModelAccessMode,
  type PlanRetirementMigrationStatus,
  type PlanTrialRedemption,
  Prisma,
  type UserPlanAssignment,
} from '../../../generated/prisma';
import {
  type ActiveTrialState,
  type EffectiveAssignmentProvenance,
  type PaidPlanChange,
  type PendingPlanRetirementMigration,
  type PlanRetirementResult,
  type PlanWithAccess,
  type RetirementMove,
} from '../types/plans.types';
import { onSalePriceVersionId } from '../utilities/on-sale-price-version.utility';
import { type PaidWindow } from '../types/paid-period.types';
import { findPaidWindow } from '../utilities/paid-window.utility';

@Injectable()
export class PlansRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(): Promise<PlanWithAccess[]> {
    return this.prisma.plan.findMany({
      where: { lifecycleStatus: 'ACTIVE' },
      include: { modelAccess: true, featureRules: true },
      orderBy: { displayOrder: 'asc' },
    });
  }

  async findById(id: string): Promise<PlanWithAccess | null> {
    return this.prisma.plan.findUnique({
      where: { id },
      include: { modelAccess: true, featureRules: true },
    });
  }

  async findBySlug(slug: string): Promise<PlanWithAccess | null> {
    return this.prisma.plan.findUnique({ where: { slug }, include: { modelAccess: true } });
  }

  async findDefault(): Promise<PlanWithAccess | null> {
    return this.prisma.plan.findFirst({
      where: { isDefault: true, isActive: true },
      include: { modelAccess: true },
    });
  }

  /** The paid month the user is in; `null` = the calendar month. */
  async findPaidWindow(userId: string, now: Date): Promise<PaidWindow | null> {
    return findPaidWindow(this.prisma, userId, now);
  }

  /** Every plan the subscription in force has been on, oldest first; empty without one. */
  async findPaidPlanChanges(userId: string, now: Date): Promise<PaidPlanChange[]> {
    const current = await this.prisma.userPlanAssignment.findFirst({
      where: {
        userId,
        status: 'ACTIVE',
        OR: [{ entitlementValidUntil: null }, { entitlementValidUntil: { gt: now } }],
      },
      orderBy: { startsAt: 'desc' },
    });
    if (!current?.sourceSubscriptionId) {
      return [];
    }
    const rows = await this.prisma.userPlanAssignment.findMany({
      where: {
        userId,
        sourceSubscriptionId: current.sourceSubscriptionId,
        grantType: 'PAID_SUBSCRIPTION',
      },
      orderBy: { startsAt: 'asc' },
      include: { plan: { include: { modelAccess: true } }, planPriceVersion: true },
    });
    return rows.map((row) => ({
      at: row.startsAt,
      plan: { ...row.plan, pinnedPrice: row.planPriceVersion },
    }));
  }

  async findEffectiveForUser(userId: string, now: Date): Promise<PlanWithAccess | null> {
    const assignment = await this.prisma.userPlanAssignment.findFirst({
      where: {
        userId,
        status: 'ACTIVE',
        OR: [{ entitlementValidUntil: null }, { entitlementValidUntil: { gt: now } }],
      },
      orderBy: { startsAt: 'desc' },
      include: { plan: { include: { modelAccess: true } }, planPriceVersion: true },
    });
    return assignment === null
      ? null
      : { ...assignment.plan, pinnedPrice: assignment.planPriceVersion };
  }

  /**
   * How the assignment in force was obtained, and whether its plan is a trial.
   *
   * Same selection as `findEffectiveForUser` (ACTIVE, not past its validity,
   * newest first) so the answer describes the SAME plan the entitlement gate
   * enforces. Selects two scalars only: this runs on the PAYG settlement path
   * and must not pull the plan's model-access rows to learn a provenance.
   */
  async findEffectiveProvenance(
    userId: string,
    now: Date,
  ): Promise<EffectiveAssignmentProvenance | null> {
    const assignment = await this.prisma.userPlanAssignment.findFirst({
      where: {
        userId,
        status: 'ACTIVE',
        OR: [{ entitlementValidUntil: null }, { entitlementValidUntil: { gt: now } }],
      },
      orderBy: { startsAt: 'desc' },
      select: { grantType: true, plan: { select: { isTrial: true } } },
    });
    return assignment === null
      ? null
      : { grantType: assignment.grantType, isTrial: assignment.plan.isTrial };
  }

  /**
   * The lifetime trial record, for the admin panel.
   *
   * Distinct from `findActiveTrialState`, which reads the ACTIVE assignment's
   * `entitlementValidUntil` and therefore answers "is this account inside a
   * trial right now". This reads `PlanTrialRedemption`, the row written once
   * per user when the trial is granted, and so still answers "when did they
   * trial, and when did it end" after the assignment has lapsed or been
   * replaced by a paid plan — which is exactly the history an operator is
   * looking at the panel to reconstruct.
   */
  async findTrialRedemption(userId: string): Promise<PlanTrialRedemption | null> {
    return this.prisma.planTrialRedemption.findUnique({ where: { userId } });
  }

  /**
   * The assignment currently in force, with its provenance.
   *
   * Deliberately NOT filtered on `entitlementValidUntil > now` the way
   * `findEffectiveForUser` is: an expired grant is precisely what an operator
   * needs to see when a user reports losing access, and hiding it would answer
   * their question with a blank panel.
   */
  async findLatestAssignmentForUser(userId: string): Promise<UserPlanAssignment | null> {
    return this.prisma.userPlanAssignment.findFirst({
      where: { userId },
      orderBy: { startsAt: 'desc' },
    });
  }

  async findActiveTrialState(userId: string): Promise<ActiveTrialState | null> {
    const assignment = await this.prisma.userPlanAssignment.findFirst({
      where: { userId, status: 'ACTIVE' },
      select: { entitlementValidUntil: true, plan: { select: { isTrial: true } } },
      orderBy: { startsAt: 'desc' },
    });
    return assignment === null
      ? null
      : { isTrial: assignment.plan.isTrial, expiresAt: assignment.entitlementValidUntil };
  }

  // The plan row and its PLUGIN_CALLS rule are written in ONE transaction. The
  // column is the payload an administrator sees; the rule is what the quota
  // reservation enforces. Two separate writes could commit one and lose the
  // other, leaving the payload and the enforced cap in disagreement. A new plan
  // also gets its uncapped web search and web fetch rules in the same write.
  async create(input: Prisma.PlanCreateInput & PlanFileAllowanceFields): Promise<PlanWithAccess> {
    const { data, rules } = splitFileAllowance(input);
    const planId = await this.prisma.$transaction(async (tx) => {
      const plan = await tx.plan.create({ data });
      await upsertFeatureRuleOn(
        tx,
        plan.id,
        PlanFeatureKey.PLUGIN_CALLS,
        toPluginCallsRule(plan.maxPluginCallsPerDay),
      );
      for (const feature of RESEARCH_ALLOWANCE_FEATURES) {
        await upsertFeatureRuleOn(tx, plan.id, feature, OPEN_RESEARCH_ALLOWANCE_RULE);
      }
      // A custom plan with no number given keeps no row: the registry default applies, live.
      await this.writeFileRules(tx, plan.id, rules);
      return plan.id;
    });
    return this.findById(planId) as Promise<PlanWithAccess>;
  }

  private async writeFileRules(
    tx: Prisma.TransactionClient,
    planId: string,
    rules: readonly PlanFileRuleWrite[],
  ): Promise<void> {
    for (const { feature, rule } of rules) {
      if (rule === null) {
        await tx.planFeatureRule.deleteMany({ where: { planId, feature } });
      } else {
        await upsertFeatureRuleOn(tx, planId, feature, rule);
      }
    }
  }

  // Re-derives the rule only when the update touches the column, so an unrelated
  // edit (a rename) never rewrites enforcement.
  async update(
    id: string,
    input: Prisma.PlanUpdateInput & PlanFileAllowanceChange,
  ): Promise<PlanWithAccess> {
    const { data, rules } = splitFileAllowance(input);
    await this.prisma.$transaction(async (tx) => {
      const plan = await tx.plan.update({ where: { id }, data });
      if (data.maxPluginCallsPerDay !== undefined) {
        await upsertFeatureRuleOn(
          tx,
          id,
          PlanFeatureKey.PLUGIN_CALLS,
          toPluginCallsRule(plan.maxPluginCallsPerDay),
        );
      }
      await this.writeFileRules(tx, id, rules);
    });
    return this.findById(id) as Promise<PlanWithAccess>;
  }

  async setActive(id: string, isActive: boolean): Promise<void> {
    await this.prisma.plan.update({ where: { id }, data: { isActive } });
  }

  // Clears the default flag on all plans except `keepId` then sets it on keepId,
  // atomically — enforces the "exactly one default" invariant.
  async makeDefault(keepId: string): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.plan.updateMany({ where: { id: { not: keepId } }, data: { isDefault: false } }),
      this.prisma.plan.update({ where: { id: keepId }, data: { isDefault: true, isActive: true } }),
    ]);
  }

  /**
   * Moves the "Most popular" badge to one plan.
   *
   * Clearing `popularKey` on every other row first is what makes the unique
   * index usable: without it, granting the badge to a second plan would collide
   * with the literal 'popular' the first one still holds. Doing both inside one
   * transaction is what stops two administrators racing to a state where the
   * badge is on nobody.
   *
   * A retired or inactive plan is not force-activated here, unlike makeDefault:
   * badging a plan is a marketing statement, not a decision that anybody is
   * about to be subscribed to it.
   */
  async makePopular(keepId: string): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.plan.updateMany({
        where: { id: { not: keepId } },
        data: { isPopular: false, popularKey: null },
      }),
      this.prisma.plan.update({
        where: { id: keepId },
        data: { isPopular: true, popularKey: POPULAR_PLAN_KEY },
      }),
    ]);
  }

  /** Removes the badge entirely, leaving the pricing page with none. */
  async clearPopular(): Promise<void> {
    await this.prisma.plan.updateMany({
      where: { isPopular: true },
      data: { isPopular: false, popularKey: null },
    });
  }

  async reorder(orderedIds: string[]): Promise<void> {
    await this.prisma.$transaction(
      orderedIds.map((id, index) =>
        this.prisma.plan.update({ where: { id }, data: { displayOrder: index } }),
      ),
    );
  }

  async countActiveAssignments(planId: string): Promise<number> {
    return this.prisma.userPlanAssignment.count({ where: { planId, status: 'ACTIVE' } });
  }

  async replaceModelAccess(
    planId: string,
    rows: Array<Omit<Prisma.PlanModelAccessCreateManyInput, 'planId'>>,
    modelAccessMode: PlanModelAccessMode,
    allowedCostClasses: string[],
  ): Promise<PlanWithAccess> {
    const operations = [
      this.prisma.plan.update({
        where: { id: planId },
        data: { modelAccessMode, allowedCostClasses },
      }),
      this.prisma.planModelAccess.deleteMany({ where: { planId } }),
    ];
    if (rows.length > 0) {
      operations.push(
        this.prisma.planModelAccess.createMany({
          data: rows.map((row) => ({ ...row, planId })),
          skipDuplicates: true,
        }),
      );
    }
    await this.prisma.$transaction(operations);
    return this.findById(planId) as Promise<PlanWithAccess>;
  }

  // Atomically: expire the user's prior ACTIVE assignment, create a new ACTIVE
  // one, and point User.activePlanId at the new plan.
  /**
   * Reads the two facts the super-administrator target rule needs.
   *
   * Read here rather than through UsersService because UsersModule already
   * imports PlansModule (an administrator-created account needs the signup
   * plan), so the reverse dependency would be a cycle. Same service, same
   * database, so this stays inside the ownership boundary.
   */
  async findUserMutabilityFacts(
    userId: string,
  ): Promise<{ id: string; isSuperAdmin: boolean } | null> {
    return this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, isSuperAdmin: true },
    });
  }

  /**
   * Assigns the platform's default (signup) plan — no admin actor, no reason,
   * never expires. Preserves `assignUserToPlan`'s old, unattributed behavior
   * byte-for-byte, kept as its own method now that `assignUserToPlan` is
   * exclusively the attributed, time-limited admin-grant path: an automatic
   * signup grant is not an administrator's discretionary action and must not
   * be mislabeled `ADMIN_GRANT` or forced to expire on a clock. Called by
   * `AuthManager.register` and `UsersService.assignSignupPlan`.
   */
  /**
   * The lock a billing event takes first (`EntitlementApplierService`). Every plan write takes it before the
   * assignment rows, so the two wait for each other instead of deadlocking.
   */
  private lockUser(
    client: Prisma.TransactionClient,
    userId: string,
  ): Prisma.PrismaPromise<unknown> {
    return client.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR NO KEY UPDATE`;
  }

  /**
   * Puts a user on the DEFAULT plan — a new signup, or an admin downgrade.
   *
   * No entitlementValidUntil and no trial redemption row: the baseline plan is
   * where a user lands when nothing else applies, so an expiry on it would mean
   * the account expires into nothing, and a downgrade must leave a spent trial
   * spent rather than consuming or restoring one.
   */
  async assignDefaultPlan(userId: string, planId: string): Promise<void> {
    const planPriceVersionId = await onSalePriceVersionId(this.prisma, planId);
    await this.prisma.$transaction([
      this.lockUser(this.prisma, userId),
      this.prisma.userPlanAssignment.updateMany({
        where: { userId, status: 'ACTIVE' },
        data: { status: 'EXPIRED', endsAt: new Date() },
      }),
      this.prisma.userPlanAssignment.create({
        data: { userId, planId, planPriceVersionId, status: 'ACTIVE', assignedByUserId: undefined },
      }),
      this.prisma.user.update({ where: { id: userId }, data: { activePlanId: planId } }),
    ]);
  }

  async assignUserToPlan(
    userId: string,
    planId: string,
    assignedByUserId: string | undefined,
    entitlementValidUntil: Date,
    grantReason: string,
    now: Date,
  ): Promise<void> {
    const planPriceVersionId = await onSalePriceVersionId(this.prisma, planId);
    await this.prisma.$transaction([
      this.lockUser(this.prisma, userId),
      this.prisma.userPlanAssignment.updateMany({
        where: { userId, status: 'ACTIVE' },
        data: { status: 'EXPIRED', endsAt: now },
      }),
      this.prisma.userPlanAssignment.create({
        data: {
          userId,
          planId,
          planPriceVersionId,
          status: 'ACTIVE',
          assignedByUserId,
          grantType: 'ADMIN_GRANT',
          grantReason,
          entitlementValidUntil,
        },
      }),
      this.prisma.user.update({ where: { id: userId }, data: { activePlanId: planId } }),
    ]);
  }

  /**
   * `grantTrial: false` writes the same rows with the trial already over
   * (expiresAt = startedAt = now): the one-trial-per-device rule at sign-up.
   * The redemption still exists, so the user cannot claim a trial later, and the
   * entitlement read treats it exactly like a trial that ran out.
   */
  async assignTrialPlanOnce(
    userId: string,
    planId: string,
    assignedByUserId: string | undefined,
    now: Date,
    grantTrial = true,
  ): Promise<UserPlanAssignment | null> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        await this.lockUser(tx, userId);
        const trialPlan = await tx.plan.findFirst({
          where: { id: planId, isActive: true, isTrial: true, trialDurationDays: { gte: 1 } },
          select: { id: true, trialDurationDays: true },
        });
        const trialDays = trialPlan?.trialDurationDays ?? null;
        if (trialDays === null) {
          return null;
        }
        // The length is the plan's own, set by the administrator — never a constant.
        const expiresAt = grantTrial ? addTrialDays(now, trialDays) : now;
        await tx.userPlanAssignment.updateMany({
          where: { userId, status: 'ACTIVE' },
          data: { status: 'EXPIRED', endsAt: now },
        });
        const assignment = await tx.userPlanAssignment.create({
          data: {
            userId,
            planId,
            planPriceVersionId: await onSalePriceVersionId(tx, planId),
            status: 'ACTIVE',
            assignedByUserId,
            startsAt: now,
            entitlementValidUntil: expiresAt,
          },
        });
        await tx.planTrialRedemption.create({
          data: { userId, planId, assignmentId: assignment.id, startedAt: now, expiresAt },
        });
        await tx.user.update({ where: { id: userId }, data: { activePlanId: planId } });
        return assignment;
      });
    } catch (error) {
      // Matched STRUCTURALLY, not with `instanceof`.
      //
      // Two things broke the old guard. Postgres reports the CONSTRAINT NAME as
      // a string here ("plan_trial_redemptions_user_id_key"), not the array of
      // column names it required. And `instanceof
      // Prisma.PrismaClientKnownRequestError` is false in the dev container:
      // the error comes from the runtime client under dist/generated while the
      // class is imported from src/generated, so the two are different objects
      // and the check silently never matches.
      //
      // Either way the unique violation escaped and a re-grant became a 500
      // instead of the PLAN_TRIAL_ALREADY_USED the caller is written around.
      return isUniqueViolationOnUser(error) ? null : Promise.reject(error);
    }
  }

  /**
   * An administrator putting a user on a trial plan for an explicit number of
   * days, which the one-time self-service path cannot do once a trial is spent.
   *
   * The lifetime redemption row is re-pointed at the new assignment rather than
   * duplicated (it is unique per user). That is what makes the admin panel read
   * the grant as an ACTIVE trial: the row names the assignment that created it,
   * so it stays correct for a later Pro grant, which will name a different one.
   * `startedAt` keeps its original value; `expiresAt` is the new end.
   */
  async assignAdminTrialGrant(
    userId: string,
    planId: string,
    assignedByUserId: string,
    expiresAt: Date,
    grantReason: string,
    now: Date,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.lockUser(tx, userId);
      await tx.userPlanAssignment.updateMany({
        where: { userId, status: 'ACTIVE' },
        data: { status: 'EXPIRED', endsAt: now },
      });
      const assignment = await tx.userPlanAssignment.create({
        data: {
          userId,
          planId,
          planPriceVersionId: await onSalePriceVersionId(tx, planId),
          status: 'ACTIVE',
          assignedByUserId,
          grantType: 'ADMIN_GRANT',
          grantReason,
          startsAt: now,
          entitlementValidUntil: expiresAt,
        },
      });
      await tx.planTrialRedemption.upsert({
        where: { userId },
        update: { planId, assignmentId: assignment.id, expiresAt },
        create: { userId, planId, assignmentId: assignment.id, startedAt: now, expiresAt },
      });
      await tx.user.update({ where: { id: userId }, data: { activePlanId: planId } });
    });
  }

  /** Moves a trial's end — on both the redemption and the assignment that grants it. */
  async extendTrial(
    userId: string,
    assignmentId: string,
    planId: string,
    expiresAt: Date,
  ): Promise<void> {
    await this.prisma.$transaction([
      this.lockUser(this.prisma, userId),
      this.prisma.planTrialRedemption.update({ where: { userId }, data: { expiresAt } }),
      this.prisma.userPlanAssignment.update({
        where: { id: assignmentId },
        data: { status: 'ACTIVE', endsAt: null, entitlementValidUntil: expiresAt },
      }),
      this.prisma.user.update({ where: { id: userId }, data: { activePlanId: planId } }),
    ]);
  }

  async listUserIdsOnPlan(planId: string): Promise<string[]> {
    const rows = await this.prisma.user.findMany({
      where: { activePlanId: planId },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  async findRetirementReplacement(sourcePlanId: string): Promise<PlanWithAccess | null> {
    const source = await this.prisma.plan.findUnique({ where: { id: sourcePlanId } });
    return !source
      ? null
      : this.prisma.plan.findFirst({
          where: {
            id: { not: sourcePlanId },
            lifecycleStatus: 'ACTIVE',
            isActive: true,
            displayOrder: { gt: source.displayOrder },
          },
          include: { modelAccess: true },
          orderBy: [{ displayOrder: 'asc' }, { id: 'asc' }],
        });
  }

  /**
   * Retires a plan and moves its users in batches, one transaction each, so it works for any number of users.
   * Calling it again moves whoever is still on the plan: that is also how a run that stopped is finished. Each
   * moved assignment has one `plan_retirement_migrations` row.
   */
  async retirePlan(
    sourcePlanId: string,
    replacementPlanId: string,
    batchSize: number,
  ): Promise<PlanRetirementResult> {
    const transition = await this.prisma.plan.updateMany({
      where: { id: sourcePlanId, lifecycleStatus: 'ACTIVE' },
      data: {
        lifecycleStatus: 'RETIRED',
        replacementPlanId,
        retiredAt: new Date(),
        isActive: false,
        isPublic: false,
      },
    });
    const alreadyRetired = transition.count === 0;
    const persisted = alreadyRetired
      ? await this.prisma.plan.findUnique({
          where: { id: sourcePlanId },
          select: { replacementPlanId: true },
        })
      : null;
    const targetPlanId = persisted?.replacementPlanId ?? replacementPlanId;
    const priceVersionId = await onSalePriceVersionId(this.prisma, targetPlanId);
    let moved = true;
    while (moved) {
      moved = await this.moveRetiredBatch(sourcePlanId, targetPlanId, priceVersionId, batchSize);
    }
    return {
      sourcePlanId,
      replacementPlanId: targetPlanId,
      migratedAssignments: await this.prisma.planRetirementMigration.count({
        where: { sourcePlanId },
      }),
      billingPending: await this.prisma.planRetirementMigration.count({
        where: { sourcePlanId, status: 'BILLING_SCHEDULE_PENDING' },
      }),
      alreadyRetired,
    };
  }

  /** Moves one batch of users; false when nobody is left on the retired plan. */
  private async moveRetiredBatch(
    sourcePlanId: string,
    replacementPlanId: string,
    planPriceVersionId: string | null,
    batchSize: number,
  ): Promise<boolean> {
    const onSource = { planId: sourcePlanId, status: 'ACTIVE' as const };
    const candidates = await this.prisma.userPlanAssignment.findMany({
      where: onSource,
      select: { userId: true },
      orderBy: { userId: 'asc' },
      take: batchSize,
    });
    if (candidates.length === 0) {
      return false;
    }
    const userIds = [...new Set(candidates.map((row) => row.userId))];
    await this.prisma.$transaction(async (tx) => {
      // Locked BEFORE the rows are read, so a billing event cannot replace one in between.
      await tx.$queryRaw`SELECT id FROM users WHERE id = ANY(${userIds}) ORDER BY id FOR NO KEY UPDATE`;
      const rows = await tx.userPlanAssignment.findMany({
        where: { ...onSource, userId: { in: userIds } },
        orderBy: { startsAt: 'asc' },
      });
      // One replacement per user: the newest row wins.
      await this.replaceAssignments(
        tx,
        rows,
        [...new Map(rows.map((row) => [row.userId, row])).values()],
        { sourcePlanId, replacementPlanId, planPriceVersionId },
      );
    });
    return true;
  }

  private async replaceAssignments(
    tx: Prisma.TransactionClient,
    expiring: UserPlanAssignment[],
    carried: UserPlanAssignment[],
    move: RetirementMove,
  ): Promise<void> {
    const { sourcePlanId, replacementPlanId, planPriceVersionId } = move;
    const retiredAt = new Date();
    await tx.userPlanAssignment.updateMany({
      where: { id: { in: expiring.map((row) => row.id) } },
      data: { status: 'EXPIRED', endsAt: retiredAt },
    });
    const created = await tx.userPlanAssignment.createManyAndReturn({
      data: carried.map((assignment) => ({
        userId: assignment.userId,
        planId: replacementPlanId,
        planPriceVersionId,
        status: 'ACTIVE' as const,
        assignedByUserId: assignment.assignedByUserId,
        grantType: assignment.grantType,
        grantReason: assignment.grantReason,
        entitlementValidUntil: assignment.entitlementValidUntil,
        sourceSubscriptionId: assignment.sourceSubscriptionId,
        sourceEventId: assignment.sourceEventId,
        // The same payment, so the same paid months.
        paidPeriodAnchorAt: assignment.paidPeriodAnchorAt,
        paidThroughAt: assignment.paidThroughAt,
        startsAt: retiredAt,
      })),
      select: { id: true, userId: true },
    });
    const replacementIds = new Map(created.map((row) => [row.userId, row.id]));
    await tx.planRetirementMigration.createMany({
      data: carried.map((assignment) => ({
        sourceAssignmentId: assignment.id,
        replacementAssignmentId: replacementIds.get(assignment.userId) ?? '',
        userId: assignment.userId,
        sourcePlanId,
        replacementPlanId,
        sourceSubscriptionId: assignment.sourceSubscriptionId,
        status:
          assignment.sourceSubscriptionId === null
            ? ('APPLIED' as const)
            : ('BILLING_SCHEDULE_PENDING' as const),
      })),
    });
    // Super-administrator exemption, deliberate: retiring a plan is a
    // system-driven migration, not an administrator acting on a row. See
    // rules/35-super-administrator-and-privilege-boundaries.md rule 8.
    await tx.user.updateMany({
      where: { id: { in: carried.map((row) => row.userId) } },
      data: { activePlanId: replacementPlanId },
    });
  }

  async listPendingRetirementMigrations(limit: number): Promise<PendingPlanRetirementMigration[]> {
    const rows = await this.prisma.planRetirementMigration.findMany({
      where: { status: 'BILLING_SCHEDULE_PENDING', sourceSubscriptionId: { not: null } },
      orderBy: { createdAt: 'asc' },
      take: limit,
    });
    const replacementIds = [...new Set(rows.map((row) => row.replacementPlanId))];
    const replacements = await this.prisma.plan.findMany({
      where: { id: { in: replacementIds } },
      select: { id: true, slug: true },
    });
    const slugs = new Map(replacements.map((plan) => [plan.id, plan.slug]));
    return rows.flatMap((row) =>
      row.sourceSubscriptionId === null || !slugs.has(row.replacementPlanId)
        ? []
        : [
            {
              id: row.id,
              userId: row.userId,
              sourcePlanId: row.sourcePlanId,
              replacementPlanId: row.replacementPlanId,
              replacementPlanSlug: slugs.get(row.replacementPlanId) ?? '',
              sourceSubscriptionId: row.sourceSubscriptionId,
            },
          ],
    );
  }

  async recordRetirementMigrationOutcome(
    id: string,
    status: PlanRetirementMigrationStatus,
    errorCode?: string,
  ): Promise<boolean> {
    const result = await this.prisma.planRetirementMigration.updateMany({
      where: { id, status: 'BILLING_SCHEDULE_PENDING' },
      data: { status, errorCode: errorCode ?? null },
    });
    return result.count === 1;
  }
}
