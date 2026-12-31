// Retiring a plan with many users, and a payment that arrives after an administrator's assignment, on a REAL
// PostgreSQL. Opt-in: PLAN_RETIRE_PG=1 starts two throwaway containers and removes them again.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EventPattern } from '@claw/shared-types';
import { requireRow } from '@claw/shared-utilities';
import { Client } from 'pg';

import {
  createUser,
  dockerAvailable,
  type MoneyStack,
  openStack,
  removeContainers,
  type StackUrls,
  startDatabases,
} from '../../../deep-research-allowance/__tests__/deep-research-money.harness';
import { EntitlementInboxRepository } from '../../../entitlements/repositories/entitlement-inbox.repository';
import { EntitlementApplierService } from '../../../entitlements/services/entitlement-applier.service';
import { EntitlementInboxService } from '../../../entitlements/services/entitlement-inbox.service';
import { PlansRepository } from '../../repositories/plans.repository';

const ENABLED = process.env['PLAN_RETIRE_PG'] === '1' && dockerAvailable();
const DAY = 86_400_000;
const BATCH = 100;

describe.skipIf(!ENABLED)('plan retirement and unapplied payments, on a real PostgreSQL', () => {
  let stack: MoneyStack;
  let urls: StackUrls;
  let plans: PlansRepository;
  let inbox: EntitlementInboxService;
  const alerts: unknown[] = [];

  beforeAll(async () => {
    urls = await startDatabases();
    stack = await openStack(urls);
    const prisma = stack.prisma as never;
    plans = new PlansRepository(prisma);
    const rabbit = {
      publish: async (_pattern: unknown, payload: unknown) => {
        alerts.push(payload);
      },
    };
    inbox = new EntitlementInboxService(
      new EntitlementInboxRepository(prisma),
      new EntitlementApplierService(prisma, rabbit as never),
    );
  }, 300_000);

  afterAll(async () => {
    await stack?.stop();
    await removeContainers(urls?.owned ?? []);
  }, 60_000);

  const planBySlug = async (slug: string) =>
    requireRow(await stack.prisma.orm.public.Plan.where({ slug }).first(), 'Plan');
  const runSql = async (sql: string) => {
    const client = new Client({ connectionString: urls.pg });
    await client.connect();
    try {
      await client.query(sql);
    } finally {
      await client.end();
    }
  };
  const activeAssignments = async (userId: string) =>
    stack.prisma.orm.public.UserPlanAssignment.where({ userId, status: 'ACTIVE' })
      .include('plan')
      .all();
  const activeCount = async (ids: string[]) => {
    const { total } = await stack.prisma.orm.public.UserPlanAssignment.where({ status: 'ACTIVE' })
      .where((row) => row.userId.in(ids))
      .aggregate((agg) => ({ total: agg.count() }));
    return total;
  };
  const migrationCount = async (sourcePlanId: string) => {
    const { total } = await stack.prisma.orm.public.PlanRetirementMigration.where({
      sourcePlanId,
    }).aggregate((agg) => ({ total: agg.count() }));
    return total;
  };

  const retiringPlanWithUsers = async (count: number) => {
    const { id: _id, createdAt: _c, updatedAt: _u, ...base } = await planBySlug('pro');
    const plan = await stack.prisma.orm.public.Plan.create({
      ...base,
      slug: `retiring-${randomUUID()}`,
      name: `Retiring ${randomUUID()}`,
      popularKey: null,
      isPopular: false,
    } as never);
    const ids = Array.from({ length: count }, () => `ret-${randomUUID()}`);
    await stack.prisma.orm.public.User.createAndCount(
      ids.map((id) => ({
        id,
        email: `${id}@example.test`,
        username: id,
        passwordHash: 'x',
        activePlanId: plan.id,
      })),
    );
    await stack.prisma.orm.public.UserPlanAssignment.createAndCount(
      ids.map((userId, index) => ({
        userId,
        planId: plan.id,
        status: 'ACTIVE' as const,
        sourceSubscriptionId: index % 2 === 0 ? `sub-${userId}` : null,
      })),
    );
    return { plan, ids };
  };

  /** Each user has exactly one ACTIVE assignment, on the replacement, and one migration row. */
  const expectMigrated = async (sourcePlanId: string, targetId: string, ids: string[]) => {
    const active = await stack.prisma.orm.public.UserPlanAssignment.where({ status: 'ACTIVE' })
      .where((row) => row.userId.in(ids))
      .groupBy('userId', 'planId')
      .aggregate((agg) => ({ total: agg.count() }));
    expect(active).toHaveLength(ids.length);
    expect(active.every((row) => row.total === 1 && row.planId === targetId)).toBe(true);
    await expect(migrationCount(sourcePlanId)).resolves.toBe(ids.length);
    const { total } = await stack.prisma.orm.public.User.where({ activePlanId: targetId })
      .where((user) => user.id.in(ids))
      .aggregate((agg) => ({ total: agg.count() }));
    expect(total).toBe(ids.length);
  };

  it('retires a plan with 2,500 users, and a repeat changes nothing', async () => {
    const { plan, ids } = await retiringPlanWithUsers(2500);
    const pro = await planBySlug('pro');
    const first = await plans.retirePlan(plan.id, pro.id, BATCH);
    expect(first).toMatchObject({ migratedAssignments: 2500, billingPending: 1250 });
    await expectMigrated(plan.id, pro.id, ids);
    const again = await plans.retirePlan(plan.id, pro.id, BATCH);
    expect(again).toMatchObject({ migratedAssignments: 2500, alreadyRetired: true });
    await expectMigrated(plan.id, pro.id, ids);
  }, 300_000);

  it('finishes on a second call after it stopped half way', async () => {
    const { plan, ids } = await retiringPlanWithUsers(250);
    const pro = await planBySlug('pro');
    const stopAt = [...ids].sort()[150];
    await runSql(
      `CREATE FUNCTION stop_retire() RETURNS trigger AS $$ BEGIN IF NEW.user_id = '${stopAt}' THEN RAISE EXCEPTION 'stop'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`,
    );
    await runSql(
      'CREATE TRIGGER stop_retire BEFORE INSERT ON plan_retirement_migrations FOR EACH ROW EXECUTE FUNCTION stop_retire()',
    );
    await expect(plans.retirePlan(plan.id, pro.id, BATCH)).rejects.toThrow();
    await expect(migrationCount(plan.id)).resolves.toBe(100);
    await expect(activeCount(ids)).resolves.toBe(250);
    await runSql('DROP TRIGGER stop_retire ON plan_retirement_migrations');
    await runSql('DROP FUNCTION stop_retire');

    const resumed = await plans.retirePlan(plan.id, pro.id, BATCH);
    expect(resumed).toMatchObject({ migratedAssignments: 250, alreadyRetired: true });
    await expectMigrated(plan.id, pro.id, ids);
  }, 120_000);

  it('moves each user once when two administrators retire the plan together', async () => {
    const { plan, ids } = await retiringPlanWithUsers(350);
    const pro = await planBySlug('pro');
    await Promise.all([
      plans.retirePlan(plan.id, pro.id, BATCH),
      plans.retirePlan(plan.id, pro.id, BATCH),
    ]);
    await expectMigrated(plan.id, pro.id, ids);
  }, 120_000);

  const activation = async (userId: string, paidAt: number, until: number) => ({
    eventId: randomUUID(),
    producer: 'claw-payment-service',
    schemaVersion: 1,
    userId,
    planId: (await planBySlug('pro')).id,
    subscriptionId: `sub-${userId}`,
    effectiveAt: new Date(paidAt).toISOString(),
    entitlementValidUntil: new Date(until).toISOString(),
  });
  const deliver = async (event: Awaited<ReturnType<typeof activation>>) => {
    const outcome = await inbox.handle(EventPattern.BILLING_SUBSCRIPTION_ACTIVATED, event);
    const row = requireRow(
      await stack.prisma.orm.public.EntitlementInboxEvent.where({ eventId: event.eventId }).first(),
      'EntitlementInboxEvent',
    );
    return { outcome, row };
  };

  it('keeps an administrator plan and records the payment it did not apply', async () => {
    const userId = await createUser(stack);
    await plans.assignUserToPlan(
      userId,
      (await planBySlug('starter')).id,
      undefined,
      new Date(Date.now() + 30 * DAY),
      'gift',
      new Date(),
    );
    alerts.length = 0;
    const event = await activation(userId, Date.now() - DAY, Date.now() + 30 * DAY);
    const { outcome, row } = await deliver(event);
    expect(outcome).toBe('SKIPPED_STALE');
    expect(row.lastError).toContain('PAYMENT_NOT_APPLIED');
    expect(alerts).toEqual([
      expect.objectContaining({ level: 'ERROR', action: 'payment_not_applied', userId }),
    ]);
    const active = await activeAssignments(userId);
    expect(active.map((a) => a.grantType)).toEqual(['ADMIN_GRANT']);
  });

  const paidUserMovedOffRetiredPlan = async () => {
    const { plan, ids } = await retiringPlanWithUsers(1);
    const userId = ids[0] as string;
    await stack.prisma.orm.public.UserPlanAssignment.where({ userId }).updateAndCount({
      grantType: 'PAID_SUBSCRIPTION',
      sourceSubscriptionId: `sub-${userId}`,
      startsAt: new Date(Date.now() - 10 * DAY),
    });
    const madeBeforeTheMove = Date.now() - 60_000;
    await plans.retirePlan(plan.id, (await planBySlug('starter')).id, BATCH);
    const event = await activation(userId, madeBeforeTheMove, Date.now() + 20 * DAY);
    return { plan, userId, event };
  };
  const activeSlugs = async (userId: string) => {
    const rows = await activeAssignments(userId);
    return rows.map((row) => row.plan?.slug);
  };

  it('applies a refund made before the move and processed after it', async () => {
    const { plan, userId, event } = await paidUserMovedOffRetiredPlan();
    await inbox.handle(EventPattern.BILLING_PAYMENT_REFUNDED, {
      ...event,
      planId: plan.id,
      isFullRefund: true,
    });
    await expect(activeSlugs(userId)).resolves.toEqual(['free']);
  });

  it('applies an upgrade paid before the move and processed after it', async () => {
    const { userId, event } = await paidUserMovedOffRetiredPlan();
    const { outcome } = await deliver(event);
    expect(outcome).toBe('APPLIED');
    await expect(activeSlugs(userId)).resolves.toEqual(['pro']);
  });

  it('does not put a moved user back on the retired plan', async () => {
    const { plan, userId, event } = await paidUserMovedOffRetiredPlan();
    const { outcome } = await deliver({ ...event, planId: plan.id });
    expect(outcome).toBe('SKIPPED_STALE');
    await expect(activeSlugs(userId)).resolves.toEqual(['starter']);
  });

  it('records nothing for an old payment that was refunded or has run out', async () => {
    const refunded = await createUser(stack);
    await inbox.handle(EventPattern.BILLING_PAYMENT_REFUNDED, {
      ...(await activation(refunded, Date.now(), Date.now() + 30 * DAY)),
      isFullRefund: true,
    });
    const lapsed = await createUser(stack);
    await plans.assignDefaultPlan(lapsed, (await planBySlug('free')).id);
    alerts.length = 0;
    for (const event of [
      await activation(refunded, Date.now() - DAY, Date.now() + 30 * DAY),
      await activation(lapsed, Date.now() - 60 * DAY, Date.now() - DAY),
    ]) {
      const { outcome, row } = await deliver(event);
      expect(outcome).toBe('SKIPPED_STALE');
      expect(row.lastError).toBeNull();
    }
    expect(alerts).toEqual([]);
  });
});
