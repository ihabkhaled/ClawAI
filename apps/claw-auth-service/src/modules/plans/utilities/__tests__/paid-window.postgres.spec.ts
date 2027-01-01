import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import {
  seedPlan,
  seedUser,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-factories.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { isOlderThanApplied } from '../../../entitlements/utilities/paid-terms.utility';
import { findPaidWindow } from '../paid-window.utility';

const at = (day: string): Date => new Date(`${day}T00:00:00.000Z`);

describe.skipIf(!specDatabaseUrl)('paid months on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    close = database.close;
  });

  afterAll(async () => close());

  const assign = async (userId: string, fields: Record<string, unknown>) => {
    const plan = await seedPlan(prisma);
    return prisma.orm.public.UserPlanAssignment.create({
      userId,
      planId: plan.id,
      grantType: 'PAID_SUBSCRIPTION',
      ...fields,
    });
  };

  it('takes the anchor from the subscription when the row in force has none', async () => {
    const { id: userId } = await seedUser(prisma);
    const sourceSubscriptionId = randomUUID();
    await assign(userId, {
      status: 'EXPIRED',
      sourceSubscriptionId,
      startsAt: at('2026-12-05'),
      paidPeriodAnchorAt: at('2026-12-05'),
      paidThroughAt: at('2027-01-05'),
    });
    await assign(userId, { status: 'ACTIVE', sourceSubscriptionId, startsAt: at('2026-12-07') });

    expect(await findPaidWindow(prisma, userId, at('2026-12-20'))).toMatchObject({
      start: at('2026-12-05'),
      end: at('2027-01-05'),
    });
  });

  it('keeps counting from a refunded month that had not run out', async () => {
    const { id: userId } = await seedUser(prisma);
    await assign(userId, {
      status: 'EXPIRED',
      startsAt: at('2026-12-02'),
      paidRefundedAt: at('2026-12-10'),
    });
    await assign(userId, {
      status: 'EXPIRED',
      startsAt: at('2026-12-03'),
      paidPeriodAnchorAt: at('2026-12-03'),
      paidRefundedAt: at('2026-12-11'),
    });
    await assign(userId, {
      status: 'ACTIVE',
      startsAt: at('2026-12-12'),
      paidPeriodAnchorAt: at('2026-12-12'),
    });

    const window = await findPaidWindow(prisma, userId, at('2026-12-20'));
    expect(window?.countFrom).toEqual(at('2026-12-01'));
  });

  it('is the calendar month without a payment or an anchor', async () => {
    const { id: userId } = await seedUser(prisma);
    expect(await findPaidWindow(prisma, userId, at('2026-12-20'))).toBeNull();
    await assign(userId, { status: 'ACTIVE' });
    expect(await findPaidWindow(prisma, userId, at('2026-12-20'))).toBeNull();
  });

  it('compares an event with the state a retired plan carried over', async () => {
    const { id: userId } = await seedUser(prisma);
    const before = await assign(userId, { status: 'EXPIRED', startsAt: at('2026-11-01') });
    const moved = await assign(userId, { status: 'ACTIVE', startsAt: at('2026-12-15') });
    await prisma.orm.public.PlanRetirementMigration.create({
      sourceAssignmentId: before.id,
      replacementAssignmentId: moved.id,
      userId,
      sourcePlanId: before.planId,
      replacementPlanId: moved.planId,
      status: 'APPLIED',
    });
    const older = (effective: string) =>
      isOlderThanApplied(prisma, moved, {
        effectiveAtMs: at(effective).getTime(),
        planId: 'another',
        pattern: 'billing.entitlement.granted' as never,
      });

    expect(await older('2026-12-01')).toBe(false);
    expect(await older('2026-10-01')).toBe(true);
  });
});
