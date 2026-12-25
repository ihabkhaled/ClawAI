import { vi } from 'vitest';

import { EntitlementApplierService } from '../entitlement-applier.service';
import {
  ENTITLEMENT_GRANTING_PATTERNS,
  ENTITLEMENT_REVOKING_PATTERNS,
} from '../../constants/entitlement-inbox.constants';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';

const DAY = 86_400_000;

function build(trialDurationDays: number | null) {
  const redemptionCreate = vi.fn().mockResolvedValue({});
  const tx = {
    planPriceVersion: { findUnique: vi.fn().mockResolvedValue(null) },
    userPlanAssignment: {
      update: vi.fn().mockResolvedValue({}),
      create: vi.fn().mockResolvedValue({ id: 'a1' }),
    },
    planTrialRedemption: {
      findUnique: vi.fn().mockResolvedValue(null),
      create: redemptionCreate,
    },
    user: { update: vi.fn().mockResolvedValue({}) },
    $queryRaw: vi.fn().mockResolvedValue([]),
  };
  Object.assign(tx.userPlanAssignment, { findFirst: vi.fn().mockResolvedValue(null) });
  const prisma = {
    plan: { findUnique: vi.fn().mockResolvedValue({ id: 'free', trialDurationDays }) },
    $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<void>) => fn(tx)),
  } as unknown as PrismaService;
  return { service: new EntitlementApplierService(prisma, {} as never), redemptionCreate };
}

const revoke = {
  userId: 'u1',
  pattern: ENTITLEMENT_REVOKING_PATTERNS[0],
  planId: null,
  subscriptionId: 's1',
  sourceEventId: 'e1',
  effectiveAtMs: Date.now(),
} as never;

describe('EntitlementApplierService revoke trial length', () => {
  it.each([14, 90, 365])('writes a %i-day trial read from the free plan', async (days) => {
    const { service, redemptionCreate } = build(days);
    await service.apply(revoke);
    const data = redemptionCreate.mock.calls[0]?.[0].data;
    expect(data.expiresAt.getTime() - data.startedAt.getTime()).toBe(days * DAY);
  });

  it('falls back to the 30-day default only when the free plan has no length', async () => {
    const { service, redemptionCreate } = build(null);
    await service.apply(revoke);
    const data = redemptionCreate.mock.calls[0]?.[0].data;
    expect(data.expiresAt.getTime() - data.startedAt.getTime()).toBe(30 * DAY);
  });
});

describe('EntitlementApplierService price version', () => {
  const HELD = {
    planId: 'pro',
    grantType: 'PAID_SUBSCRIPTION',
    planPriceVersionId: 'held',
    startsAt: new Date(0),
    id: 'a0',
  };

  async function pinned(named: string | null, current: unknown, namedPlanId = 'pro') {
    const create = vi.fn().mockResolvedValue({ id: 'a1' });
    const findUnique = vi.fn(async ({ where }: { where: { id?: string } }) =>
      where.id === undefined ? { id: 'on-sale' } : { planId: namedPlanId },
    );
    const tx = {
      planPriceVersion: { findUnique },
      userPlanAssignment: {
        findFirst: vi.fn().mockResolvedValue(current),
        findMany: vi.fn().mockResolvedValue([]),
        update: vi.fn().mockResolvedValue({}),
        create,
      },
      user: { update: vi.fn().mockResolvedValue({}) },
      $queryRaw: vi.fn().mockResolvedValue([]),
    };
    const prisma = {
      $transaction: vi.fn(async (fn: (client: typeof tx) => Promise<boolean>) => fn(tx)),
    } as unknown as PrismaService;
    await new EntitlementApplierService(prisma, {} as never).apply({
      userId: 'u1',
      pattern: ENTITLEMENT_GRANTING_PATTERNS[0],
      planId: 'pro',
      planPriceVersionId: named,
      subscriptionId: 's1',
      sourceEventId: 'e1',
      effectiveAtMs: Date.now(),
      entitlementValidUntilMs: Date.now() + DAY,
    } as never);
    return create.mock.calls[0]?.[0].data.planPriceVersionId;
  }

  it('takes the version the payment was for', async () => {
    await expect(pinned('bought', HELD)).resolves.toBe('bought');
  });

  it('keeps the held paid version when an event names none', async () => {
    await expect(pinned(null, HELD)).resolves.toBe('held');
  });

  it('takes the version on sale for a first purchase that names none', async () => {
    await expect(pinned(null, null)).resolves.toBe('on-sale');
  });

  it('ignores a version of another plan', async () => {
    await expect(pinned('bought', null, 'starter')).resolves.toBe('on-sale');
  });
});
