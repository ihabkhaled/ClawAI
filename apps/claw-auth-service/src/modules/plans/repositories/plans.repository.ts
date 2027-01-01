import { and, or } from '@prisma/orm-postgres/orm-client';
import { requireRow, withRelation } from '@claw/shared-utilities';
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
import { toPlanMoneyColumns } from '../utilities/plan-money-columns.utility';
import { type PlanMoneyNumbers } from '../types/plan-money-columns.types';
import {
  type PlanFileAllowanceChange,
  type PlanFileAllowanceFields,
  type PlanFileRuleWrite,
} from '../types/plan-file-allowance.types';
import { toPluginCallsRule } from '../utilities/plugin-calls-rule.utility';
import { addTrialDays } from '../utilities/trial-expiry.utility';
import {
  type PlanCreateInput,
  PlanFeatureKey,
  type PlanModelAccessCreateInput,
  PlanModelAccessMode,
  type PlanRetirementMigrationStatus,
  type PlanTrialRedemption,
  type PlanUpdateInput,
  type UserPlanAssignment,
} from '../../../generated/prisma';
import { type PrismaSession } from '../../../generated/prisma/client';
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
import { sqlTextList } from '../../../common/utilities/sql-param.utility';

@Injectable()
export class PlansRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(): Promise<PlanWithAccess[]> {
    return this.prisma.orm.public.Plan.where({ lifecycleStatus: 'ACTIVE' })
      .include('modelAccess')
      .include('featureRules')
      .orderBy((plan) => plan.displayOrder.asc())
      .all();
  }

  async findById(id: string): Promise<PlanWithAccess | null> {
    return this.prisma.orm.public.Plan.where({ id })
      .include('modelAccess')
      .include('featureRules')
      .first();
  }

  async findBySlug(slug: string): Promise<PlanWithAccess | null> {
    return this.prisma.orm.public.Plan.where({ slug }).include('modelAccess').first();
  }

  async findDefault(): Promise<PlanWithAccess | null> {
    return this.prisma.orm.public.Plan.where({ isDefault: true, isActive: true })
      .include('modelAccess')
      .first();
  }

  /** The paid month the user is in; `null` = the calendar month. */
  async findPaidWindow(userId: string, now: Date): Promise<PaidWindow | null> {
    return findPaidWindow(this.prisma, userId, now);
  }

  /** Every plan the subscription in force has been on, oldest first; empty without one. */
  async findPaidPlanChanges(userId: string, now: Date): Promise<PaidPlanChange[]> {
    const current = await this.prisma.orm.public.UserPlanAssignment.where({
      userId,
      status: 'ACTIVE',
    })
      .where((assignment) =>
        or(assignment.entitlementValidUntil.isNull(), assignment.entitlementValidUntil.gt(now)),
      )
      .orderBy((assignment) => assignment.startsAt.desc())
      .first();
    if (!current?.sourceSubscriptionId) {
      return [];
    }
    const rows = await this.prisma.orm.public.UserPlanAssignment.where({
      userId,
      sourceSubscriptionId: current.sourceSubscriptionId,
      grantType: 'PAID_SUBSCRIPTION',
    })
      .include('plan', (plan) => plan.include('modelAccess'))
      .include('planPriceVersion')
      .orderBy((assignment) => assignment.startsAt.asc())
      .all();
    return rows.map((row) => ({
      at: row.startsAt,
      plan: { ...withRelation(row, 'plan').plan, pinnedPrice: row.planPriceVersion },
    }));
  }

  async findEffectiveForUser(userId: string, now: Date): Promise<PlanWithAccess | null> {
    const assignment = await this.prisma.orm.public.UserPlanAssignment.where({
      userId,
      status: 'ACTIVE',
    })
      .where((row) => or(row.entitlementValidUntil.isNull(), row.entitlementValidUntil.gt(now)))
      .include('plan', (plan) => plan.include('modelAccess'))
      .include('planPriceVersion')
      .orderBy((row) => row.startsAt.desc())
      .first();
    return assignment === null
      ? null
      : { ...withRelation(assignment, 'plan').plan, pinnedPrice: assignment.planPriceVersion };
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
    const assignment = await this.prisma.orm.public.UserPlanAssignment.where({
      userId,
      status: 'ACTIVE',
    })
      .where((row) => or(row.entitlementValidUntil.isNull(), row.entitlementValidUntil.gt(now)))
      .select('grantType')
      .include('plan', (plan) => plan.select('isTrial'))
      .orderBy((row) => row.startsAt.desc())
      .first();
    return assignment === null
      ? null
      : {
          grantType: assignment.grantType,
          isTrial: withRelation(assignment, 'plan').plan.isTrial,
        };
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
    return this.prisma.orm.public.PlanTrialRedemption.where({ userId }).first();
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
    return this.prisma.orm.public.UserPlanAssignment.where({ userId })
      .orderBy((assignment) => assignment.startsAt.desc())
      .first();
  }

  async findActiveTrialState(userId: string): Promise<ActiveTrialState | null> {
    const assignment = await this.prisma.orm.public.UserPlanAssignment.where({
      userId,
      status: 'ACTIVE',
    })
      .select('entitlementValidUntil')
      .include('plan', (plan) => plan.select('isTrial'))
      .orderBy((row) => row.startsAt.desc())
      .first();
    return assignment === null
      ? null
      : {
          isTrial: withRelation(assignment, 'plan').plan.isTrial,
          expiresAt: assignment.entitlementValidUntil,
        };
  }

  // The plan row and its PLUGIN_CALLS rule are written in ONE transaction. The
  // column is the payload an administrator sees; the rule is what the quota
  // reservation enforces. Two separate writes could commit one and lose the
  // other, leaving the payload and the enforced cap in disagreement. A new plan
  // also gets its uncapped web search and web fetch rules in the same write.
  async create(
    input: Omit<PlanCreateInput, keyof PlanMoneyNumbers> &
      PlanMoneyNumbers &
      PlanFileAllowanceFields,
  ): Promise<PlanWithAccess> {
    const { data: columns, rules } = splitFileAllowance(input);
    const data = toPlanMoneyColumns(columns);
    const planId = await this.prisma.transaction(async (tx) => {
      const plan = await tx.orm.public.Plan.create(data);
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
    tx: PrismaSession,
    planId: string,
    rules: readonly PlanFileRuleWrite[],
  ): Promise<void> {
    for (const { feature, rule } of rules) {
      if (rule === null) {
        await tx.orm.public.PlanFeatureRule.where({ planId, feature }).deleteAndCount();
      } else {
        await upsertFeatureRuleOn(tx, planId, feature, rule);
      }
    }
  }

  // Re-derives the rule only when the update touches the column, so an unrelated
  // edit (a rename) never rewrites enforcement.
  async update(
    id: string,
    input: Omit<PlanUpdateInput, keyof PlanMoneyNumbers> &
      PlanMoneyNumbers &
      PlanFileAllowanceChange,
  ): Promise<PlanWithAccess> {
    const { data: columns, rules } = splitFileAllowance(input);
    const data = toPlanMoneyColumns(columns);
    await this.prisma.transaction(async (tx) => {
      const plan = requireRow(await tx.orm.public.Plan.where({ id }).updateFirst(data), 'Plan');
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
    requireRow(await this.prisma.orm.public.Plan.where({ id }).updateFirst({ isActive }), 'Plan');
  }

  // Clears the default flag on all plans except `keepId` then sets it on keepId,
  // atomically — enforces the "exactly one default" invariant.
  async makeDefault(keepId: string): Promise<void> {
    await this.prisma.transaction(async (tx) => {
      await tx.orm.public.Plan.where((plan) => plan.id.neq(keepId)).updateAndCount({
        isDefault: false,
      });
      requireRow(
        await tx.orm.public.Plan.where({ id: keepId }).updateFirst({
          isDefault: true,
          isActive: true,
        }),
        'Plan',
      );
    });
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
    await this.prisma.transaction(async (tx) => {
      await tx.orm.public.Plan.where((plan) => plan.id.neq(keepId)).updateAndCount({
        isPopular: false,
        popularKey: null,
      });
      requireRow(
        await tx.orm.public.Plan.where({ id: keepId }).updateFirst({
          isPopular: true,
          popularKey: POPULAR_PLAN_KEY,
        }),
        'Plan',
      );
    });
  }

  /** Removes the badge entirely, leaving the pricing page with none. */
  async clearPopular(): Promise<void> {
    await this.prisma.orm.public.Plan.where({ isPopular: true }).updateAndCount({
      isPopular: false,
      popularKey: null,
    });
  }

  async reorder(orderedIds: string[]): Promise<void> {
    await this.prisma.transaction(async (tx) => {
      for (const [index, id] of orderedIds.entries()) {
        requireRow(
          await tx.orm.public.Plan.where({ id }).updateFirst({ displayOrder: index }),
          'Plan',
        );
      }
    });
  }

  async countActiveAssignments(planId: string): Promise<number> {
    return this.prisma.orm.public.UserPlanAssignment.where({ planId, status: 'ACTIVE' })
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  async replaceModelAccess(
    planId: string,
    rows: Array<Omit<PlanModelAccessCreateInput, 'planId'>>,
    modelAccessMode: PlanModelAccessMode,
    allowedCostClasses: string[],
  ): Promise<PlanWithAccess> {
    await this.prisma.transaction(async (tx) => {
      requireRow(
        await tx.orm.public.Plan.where({ id: planId }).updateFirst({
          modelAccessMode,
          allowedCostClasses,
        }),
        'Plan',
      );
      await tx.orm.public.PlanModelAccess.where({ planId }).deleteAndCount();
      if (rows.length > 0) {
        await tx.orm.public.PlanModelAccess.createAndCount(
          rows.map((row) => ({ ...row, planId })),
          { onConflict: 'skip' },
        );
      }
    });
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
    return this.prisma.orm.public.User.where({ id: userId }).select('id', 'isSuperAdmin').first();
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
  private async lockUser(tx: PrismaSession, userId: string): Promise<void> {
    await tx.query(
      tx.raw.sql`SELECT id FROM users WHERE id = ${userId} FOR NO KEY UPDATE`
        .returnsRow({ id: 'pg/text@1' })
        .build(),
    );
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
    await this.prisma.transaction(async (tx) => {
      await this.lockUser(tx, userId);
      await tx.orm.public.UserPlanAssignment.where({ userId, status: 'ACTIVE' }).updateAndCount({
        status: 'EXPIRED',
        endsAt: new Date(),
      });
      await tx.orm.public.UserPlanAssignment.create({
        userId,
        planId,
        planPriceVersionId,
        status: 'ACTIVE',
      });
      requireRow(
        await tx.orm.public.User.where({ id: userId }).updateFirst({ activePlanId: planId }),
        'User',
      );
    });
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
    await this.prisma.transaction(async (tx) => {
      await this.lockUser(tx, userId);
      await tx.orm.public.UserPlanAssignment.where({ userId, status: 'ACTIVE' }).updateAndCount({
        status: 'EXPIRED',
        endsAt: now,
      });
      await tx.orm.public.UserPlanAssignment.create({
        userId,
        planId,
        planPriceVersionId,
        status: 'ACTIVE',
        ...(assignedByUserId === undefined ? {} : { assignedByUserId }),
        grantType: 'ADMIN_GRANT',
        grantReason,
        entitlementValidUntil,
      });
      requireRow(
        await tx.orm.public.User.where({ id: userId }).updateFirst({ activePlanId: planId }),
        'User',
      );
    });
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
      return await this.prisma.transaction(async (tx) => {
        await this.lockUser(tx, userId);
        const trialPlan = await tx.orm.public.Plan.where({
          id: planId,
          isActive: true,
          isTrial: true,
        })
          .where((plan) => plan.trialDurationDays.gte(1))
          .select('id', 'trialDurationDays')
          .first();
        const trialDays = trialPlan?.trialDurationDays ?? null;
        if (trialDays === null) {
          return null;
        }
        // The length is the plan's own, set by the administrator — never a constant.
        const expiresAt = grantTrial ? addTrialDays(now, trialDays) : now;
        await tx.orm.public.UserPlanAssignment.where({ userId, status: 'ACTIVE' }).updateAndCount({
          status: 'EXPIRED',
          endsAt: now,
        });
        const assignment = await tx.orm.public.UserPlanAssignment.create({
          userId,
          planId,
          planPriceVersionId: await onSalePriceVersionId(tx, planId),
          status: 'ACTIVE',
          assignedByUserId,
          startsAt: now,
          entitlementValidUntil: expiresAt,
        });
        await tx.orm.public.PlanTrialRedemption.create({
          userId,
          planId,
          assignmentId: assignment.id,
          startedAt: now,
          expiresAt,
        });
        requireRow(
          await tx.orm.public.User.where({ id: userId }).updateFirst({ activePlanId: planId }),
          'User',
        );
        return assignment;
      });
    } catch (error) {
      // A second claim of the one-time trial is the unique violation the caller is written around
      // (PLAN_TRIAL_ALREADY_USED); anything else is a real failure.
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
    await this.prisma.transaction(async (tx) => {
      await this.lockUser(tx, userId);
      await tx.orm.public.UserPlanAssignment.where({ userId, status: 'ACTIVE' }).updateAndCount({
        status: 'EXPIRED',
        endsAt: now,
      });
      const assignment = await tx.orm.public.UserPlanAssignment.create({
        userId,
        planId,
        planPriceVersionId: await onSalePriceVersionId(tx, planId),
        status: 'ACTIVE',
        assignedByUserId,
        grantType: 'ADMIN_GRANT',
        grantReason,
        startsAt: now,
        entitlementValidUntil: expiresAt,
      });
      await tx.orm.public.PlanTrialRedemption.upsert({
        create: { userId, planId, assignmentId: assignment.id, startedAt: now, expiresAt },
        update: { planId, assignmentId: assignment.id, expiresAt },
        conflictOn: ['userId'],
      });
      requireRow(
        await tx.orm.public.User.where({ id: userId }).updateFirst({ activePlanId: planId }),
        'User',
      );
    });
  }

  /** Moves a trial's end — on both the redemption and the assignment that grants it. */
  async extendTrial(
    userId: string,
    assignmentId: string,
    planId: string,
    expiresAt: Date,
  ): Promise<void> {
    await this.prisma.transaction(async (tx) => {
      await this.lockUser(tx, userId);
      requireRow(
        await tx.orm.public.PlanTrialRedemption.where({ userId }).updateFirst({ expiresAt }),
        'PlanTrialRedemption',
      );
      requireRow(
        await tx.orm.public.UserPlanAssignment.where({ id: assignmentId }).updateFirst({
          status: 'ACTIVE',
          endsAt: null,
          entitlementValidUntil: expiresAt,
        }),
        'UserPlanAssignment',
      );
      requireRow(
        await tx.orm.public.User.where({ id: userId }).updateFirst({ activePlanId: planId }),
        'User',
      );
    });
  }

  async listUserIdsOnPlan(planId: string): Promise<string[]> {
    const rows = await this.prisma.orm.public.User.where({ activePlanId: planId })
      .select('id')
      .all();
    return rows.map((r) => r.id);
  }

  async findRetirementReplacement(sourcePlanId: string): Promise<PlanWithAccess | null> {
    const source = await this.prisma.orm.public.Plan.where({ id: sourcePlanId }).first();
    return !source
      ? null
      : this.prisma.orm.public.Plan.where({ lifecycleStatus: 'ACTIVE', isActive: true })
          .where((plan) =>
            and(plan.id.neq(sourcePlanId), plan.displayOrder.gt(source.displayOrder)),
          )
          .include('modelAccess')
          .orderBy([(plan) => plan.displayOrder.asc(), (plan) => plan.id.asc()])
          .first();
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
    const transition = await this.prisma.orm.public.Plan.where({
      id: sourcePlanId,
      lifecycleStatus: 'ACTIVE',
    }).updateAndCount({
      lifecycleStatus: 'RETIRED',
      replacementPlanId,
      retiredAt: new Date(),
      isActive: false,
      isPublic: false,
    });
    const alreadyRetired = transition === 0;
    const persisted = alreadyRetired
      ? await this.prisma.orm.public.Plan.where({ id: sourcePlanId })
          .select('replacementPlanId')
          .first()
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
      migratedAssignments: (
        await this.prisma.orm.public.PlanRetirementMigration.where({ sourcePlanId }).aggregate(
          (agg) => ({ total: agg.count() }),
        )
      ).total,
      billingPending: (
        await this.prisma.orm.public.PlanRetirementMigration.where({
          sourcePlanId,
          status: 'BILLING_SCHEDULE_PENDING',
        }).aggregate((agg) => ({ total: agg.count() }))
      ).total,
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
    const candidates = await this.prisma.orm.public.UserPlanAssignment.where(onSource)
      .select('userId')
      .orderBy((assignment) => assignment.userId.asc())
      .limit(batchSize)
      .all();
    if (candidates.length === 0) {
      return false;
    }
    const userIds = [...new Set(candidates.map((row) => row.userId))];
    await this.prisma.transaction(async (tx) => {
      // Locked BEFORE the rows are read, so a billing event cannot replace one in between.
      await tx.query(
        tx.raw
          .sql`SELECT id FROM users WHERE id = ANY(${sqlTextList(userIds)}) ORDER BY id FOR NO KEY UPDATE`
          .returnsRow({ id: 'pg/text@1' })
          .build(),
      );
      const rows = await tx.orm.public.UserPlanAssignment.where(onSource)
        .where((assignment) => assignment.userId.in(userIds))
        .orderBy((assignment) => assignment.startsAt.asc())
        .all();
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
    tx: PrismaSession,
    expiring: UserPlanAssignment[],
    carried: UserPlanAssignment[],
    move: RetirementMove,
  ): Promise<void> {
    // A billing event replaced every row between the candidate read and the lock: nothing to move.
    if (carried.length === 0) return;
    const { sourcePlanId, replacementPlanId, planPriceVersionId } = move;
    const retiredAt = new Date();
    await tx.orm.public.UserPlanAssignment.where((assignment) =>
      assignment.id.in(expiring.map((row) => row.id)),
    ).updateAndCount({ status: 'EXPIRED', endsAt: retiredAt });
    const created = await tx.orm.public.UserPlanAssignment.select('id', 'userId').createAll(
      carried.map((assignment) => ({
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
    );
    const replacementIds = new Map(created.map((row) => [row.userId, row.id]));
    await tx.orm.public.PlanRetirementMigration.createAndCount(
      carried.map((assignment) => ({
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
    );
    // Super-administrator exemption, deliberate: retiring a plan is a
    // system-driven migration, not an administrator acting on a row. See
    // rules/35-super-administrator-and-privilege-boundaries.md rule 8.
    await tx.orm.public.User.where((user) =>
      user.id.in(carried.map((row) => row.userId)),
    ).updateAndCount({ activePlanId: replacementPlanId });
  }

  async listPendingRetirementMigrations(limit: number): Promise<PendingPlanRetirementMigration[]> {
    const rows = await this.prisma.orm.public.PlanRetirementMigration.where({
      status: 'BILLING_SCHEDULE_PENDING',
    })
      .where((migration) => migration.sourceSubscriptionId.isNotNull())
      .orderBy((migration) => migration.createdAt.asc())
      .limit(limit)
      .all();
    const replacementIds = [...new Set(rows.map((row) => row.replacementPlanId))];
    const replacements = await this.prisma.orm.public.Plan.where((plan) =>
      plan.id.in(replacementIds),
    )
      .select('id', 'slug')
      .all();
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
    const result = await this.prisma.orm.public.PlanRetirementMigration.where({
      id,
      status: 'BILLING_SCHEDULE_PENDING',
    }).updateAndCount({ status, errorCode: errorCode ?? null });
    return result === 1;
  }
}
