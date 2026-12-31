// The races against a REAL PostgreSQL: the unique (user, request id) key, the conditional updates and the
// per-user advisory lock that orders two requests for the last included job. Runs only when
// DEEP_RESEARCH_PG_URL names a THROWAWAY database whose auth migrations are applied (never prod or dev
// data); everything else in this module is tested in memory.
import { randomUUID } from 'node:crypto';
import {
  DeepResearchAdmissionOutcome as Outcome,
  DeepResearchSettlement as Settle,
} from '@claw/shared-types';
import { requireRow } from '@claw/shared-utilities';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { createPrismaDatabase, type PrismaDatabase } from '../../../generated/prisma/client';
import { AuthRepository } from '../../auth/repositories/auth.repository';
import { FeatureUsageRepository } from '../../quota/repositories/feature-usage.repository';
import { DeepResearchAdmissionRepository } from '../repositories/deep-research-admission.repository';
import { DeepResearchAllowanceService } from '../services/deep-research-allowance.service';
import { DeepResearchPricePolicyService } from '../services/deep-research-price-policy.service';
import { DeepResearchSubjectService } from '../services/deep-research-subject.service';
import { DeepResearchWalletService } from '../services/deep-research-wallet.service';
import { SystemSettingRepository } from '../../system-settings/repositories/system-setting.repository';
import { SystemSettingService } from '../../system-settings/services/system-setting.service';

const URL = process.env['DEEP_RESEARCH_PG_URL'] ?? process.env['CLAW_SPEC_DATABASE_URL'];
const NOW = new Date('2026-12-20T12:00:00.000Z');

describe.skipIf(URL === undefined)('Deep research allowance on a real PostgreSQL', () => {
  let prisma: PrismaDatabase;
  let wallet: bigint;
  let charged: Set<string>;
  let refunded: Set<string>;
  // Runs inside the next charge, after the money moved: where a test makes the process die or stall.
  let afterCharge: (() => Promise<void>) | null;
  let limit: number;

  const build = (): DeepResearchAllowanceService => {
    const credit = {
      availableMicroUsd: vi.fn(async () => Promise.resolve(wallet)),
      charge: vi.fn(async (input: { creditRequestId: string; priceMicroUsd: bigint }) => {
        await Promise.resolve();
        if (charged.has(input.creditRequestId)) return input.priceMicroUsd;
        if (wallet < input.priceMicroUsd) return null;
        wallet -= input.priceMicroUsd;
        charged.add(input.creditRequestId);
        const hook = afterCharge;
        afterCharge = null;
        await hook?.();
        return input.priceMicroUsd;
      }),
      refund: vi.fn(async (input: { creditRequestId: string }) => {
        await Promise.resolve();
        const paid = charged.has(input.creditRequestId) ? 1_000_000n : 0n;
        if (!refunded.has(input.creditRequestId)) {
          refunded.add(input.creditRequestId);
          wallet += paid;
        }
        return { pending: false, refundedMicroUsd: paid };
      }),
    };
    const plans = {
      findEffectiveForUser: vi.fn(async () =>
        Promise.resolve({
          id: 'plan-pg',
          isDefault: false,
          isTrial: false,
          deepResearchJobsPerMonth: limit,
          deepResearchJobSize: 'STANDARD',
        }),
      ),
      findDefault: vi.fn(),
    };
    const admissions = new DeepResearchAdmissionRepository(prisma as never);
    const tunables = { get: (setting: { default: number }) => setting.default } as never;
    const users = new AuthRepository(prisma as never);
    return new DeepResearchAllowanceService(
      users,
      new DeepResearchSubjectService(users, plans as never),
      new FeatureUsageRepository(prisma as never),
      admissions,
      credit as never,
      { getBalances: async () => Promise.resolve({ availableMicroUsd: wallet }) } as never,
      tunables,
      new DeepResearchPricePolicyService(
        new SystemSettingService(new SystemSettingRepository(prisma as never)),
        tunables,
      ),
      new DeepResearchWalletService(tunables, credit as never, admissions),
      { closeLeftovers: async () => Promise.resolve(false) } as never,
    );
  };

  const newUser = async (): Promise<string> => {
    const id = `pg-${randomUUID()}`;
    await prisma.execute(
      prisma.raw.sql`INSERT INTO users (id, email, username, password_hash, updated_at)
      VALUES (${id}, ${`${id}@example.test`}, ${id}, 'x', now())`
        .affectedCount()
        .build(),
    );
    return id;
  };

  const featureRecords = async (userId: string, state?: 'RESERVED'): Promise<number> => {
    const records = prisma.orm.public.FeatureUsageRecord.where({
      userId,
      feature: 'DEEP_RESEARCH' as never,
      ...(state === undefined ? {} : { state }),
    });
    return (await records.aggregate((agg) => ({ total: agg.count() }))).total;
  };

  const admissionOf = async (userId: string, requestId: string) =>
    requireRow(
      await prisma.orm.public.DeepResearchAdmission.where({ userId, requestId }).first(),
      'DeepResearchAdmission',
    );

  beforeAll(() => {
    prisma = createPrismaDatabase(URL as string);
  });
  afterAll(async () => {
    await prisma.close();
  });
  beforeEach(() => {
    wallet = 5_000_000n;
    charged = new Set();
    refunded = new Set();
    afterCharge = null;
    limit = 1;
  });

  it('holds once for the same id admitted in parallel, and once for the last slot across two ids', async () => {
    const userId = await newUser();
    const service = build();

    const same = await Promise.all(
      Array.from({ length: 8 }, () =>
        service.admit({ userId, requestId: 'same', confirmedPaid: false }, NOW),
      ),
    );
    const racing = await Promise.all(
      ['a', 'b', 'c'].map((requestId) =>
        service.admit({ userId, requestId, confirmedPaid: false }, NOW),
      ),
    );

    expect(same.every((r) => r.outcome === Outcome.INCLUDED)).toBe(true);
    expect(racing.every((r) => r.outcome === Outcome.NEEDS_CONSENT)).toBe(true);
    const held = await featureRecords(userId);
    expect(held).toBe(1);
  });

  it('charges once for the same paid id in parallel and refunds once on RELEASE', async () => {
    const userId = await newUser();
    const service = build();
    await service.admit({ userId, requestId: 'first', confirmedPaid: false }, NOW);

    const paid = await Promise.all(
      Array.from({ length: 8 }, () =>
        service.admit({ userId, requestId: 'pay', confirmedPaid: true }, NOW),
      ),
    );
    expect(wallet).toBe(4_000_000n);
    const released = await Promise.all([
      service.settle({ userId, requestId: 'pay', settlement: Settle.RELEASE }),
      service.settle({ userId, requestId: 'pay', settlement: Settle.RELEASE }),
      service.settle({ userId, requestId: 'pay', settlement: Settle.CONSUME }),
    ]);

    expect(paid.every((r) => r.outcome === Outcome.PAID)).toBe(true);
    // Whoever won the race decides: a RELEASE gives the dollar back once, a CONSUME keeps it.
    const winner = released.find((r) => r.applied);
    expect(wallet).toBe(winner?.state === 'RELEASED' ? 5_000_000n : 4_000_000n);
    expect(released.filter((r) => r.applied)).toHaveLength(1);
    const row = await admissionOf(userId, 'pay');
    expect(row.state).toBe(released.find((r) => r.applied)?.state);
  });

  it('decides a released id afresh: a new slot, the old one stays released, nobody else gets the slot', async () => {
    const userId = await newUser();
    const service = build();
    await service.admit({ userId, requestId: 'job', confirmedPaid: false }, NOW);
    await service.settle({ userId, requestId: 'job', settlement: Settle.RELEASE });

    const again = await service.admit({ userId, requestId: 'job', confirmedPaid: false }, NOW);
    const other = await service.admit({ userId, requestId: 'next', confirmedPaid: false }, NOW);

    expect(again.outcome).toBe(Outcome.INCLUDED);
    expect(other.outcome).toBe(Outcome.NEEDS_CONSENT);
    const states = await prisma.orm.public.FeatureUsageRecord.where({
      userId,
      feature: 'DEEP_RESEARCH' as never,
    })
      .select('state')
      .all();
    expect(states.map((r) => r.state).sort()).toEqual(['RELEASED', 'RESERVED']);
    const row = await admissionOf(userId, 'job');
    expect(row).toMatchObject({ attempt: 1, state: 'ACTIVE' });
  });

  it('charges a re-admitted paid id twice and refunds each attempt once', async () => {
    const userId = await newUser();
    const service = build();
    await service.admit({ userId, requestId: 'first', confirmedPaid: false }, NOW);
    await service.admit({ userId, requestId: 'pay', confirmedPaid: true }, NOW);
    await service.settle({ userId, requestId: 'pay', settlement: Settle.RELEASE });
    expect(wallet).toBe(5_000_000n);

    const again = await Promise.all(
      Array.from({ length: 4 }, () =>
        service.admit({ userId, requestId: 'pay', confirmedPaid: true }, NOW),
      ),
    );

    expect(again.every((r) => r.outcome === Outcome.PAID)).toBe(true);
    expect(charged.size).toBe(2);
    expect(wallet).toBe(4_000_000n);
    await service.settle({ userId, requestId: 'pay', settlement: Settle.RELEASE });
    await service.settle({ userId, requestId: 'pay', settlement: Settle.RELEASE });
    expect(wallet).toBe(5_000_000n);
    expect(refunded.size).toBe(2);
  });

  const LATER = new Date(NOW.getTime() + 5 * 60_000);
  const release = (
    userId: string,
    requestId: string,
  ): { userId: string; requestId: string; settlement: Settle } => ({
    userId,
    requestId,
    settlement: Settle.RELEASE,
  });

  it('gives back a dollar from a worker that died after the charge, once, however many RELEASE calls race', async () => {
    const userId = await newUser();
    const service = build();
    await service.admit({ userId, requestId: 'first', confirmedPaid: false }, NOW);
    afterCharge = async (): Promise<void> => {
      await Promise.resolve();
      throw new Error('process died');
    };
    await expect(
      service.admit({ userId, requestId: 'crash', confirmedPaid: true }, NOW),
    ).rejects.toThrow('process died');
    expect(wallet).toBe(4_000_000n);

    const results = await Promise.all(
      Array.from({ length: 3 }, () => service.settle(release(userId, 'crash'), LATER)),
    );
    const unknown = await service.settle(release(userId, 'never'), LATER);

    expect(results.filter((r) => r.applied)).toHaveLength(1);
    expect(wallet).toBe(5_000_000n);
    expect(refunded.size).toBe(1);
    expect(unknown).toMatchObject({ applied: false, state: null });
  });

  it('undoes the old charge when the same id is admitted again after the crash, with no consent', async () => {
    const userId = await newUser();
    const service = build();
    await service.admit({ userId, requestId: 'first', confirmedPaid: false }, NOW);
    afterCharge = async (): Promise<void> => {
      await Promise.resolve();
      throw new Error('process died');
    };
    await expect(
      service.admit({ userId, requestId: 'crash', confirmedPaid: true }, NOW),
    ).rejects.toThrow('process died');

    const again = await service.admit({ userId, requestId: 'crash', confirmedPaid: false }, LATER);

    expect(again.outcome).toBe(Outcome.NEEDS_CONSENT);
    expect(wallet).toBe(5_000_000n);
    expect(refunded.size).toBe(1);
  });

  it('a slow owner whose claim was taken over cannot overwrite the new owner and takes its own charge back', async () => {
    const userId = await newUser();
    const service = build();
    await service.admit({ userId, requestId: 'first', confirmedPaid: false }, NOW);
    let release$ = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release$ = resolve;
    });
    let reached = (): void => undefined;
    const newOwnerWaiting = new Promise<void>((resolve) => {
      reached = resolve;
    });
    let newOwner: Promise<unknown> = Promise.resolve();
    afterCharge = async (): Promise<void> => {
      // The slow owner's charge landed; now another caller finds its claim stale and decides again,
      // and stops inside its own charge with its claim still PENDING.
      afterCharge = async (): Promise<void> => {
        reached();
        await gate;
      };
      newOwner = service.admit({ userId, requestId: 'slow', confirmedPaid: true }, LATER);
      await newOwnerWaiting;
    };

    await expect(
      service.admit({ userId, requestId: 'slow', confirmedPaid: true }, NOW),
    ).rejects.toMatchObject({ status: 409 });
    release$();
    expect(((await newOwner) as { outcome: Outcome }).outcome).toBe(Outcome.PAID);

    const row = await admissionOf(userId, 'slow');
    expect(row).toMatchObject({ attempt: 1, state: 'ACTIVE', billing: 'PAID' });
    expect(charged.size).toBe(2);
    expect(refunded.size).toBe(1);
    expect(wallet).toBe(4_000_000n);
  });

  it('burns a request key that was released before it was admitted, in both orders', async () => {
    const userId = await newUser();
    const service = build();

    const early = await service.settle(release(userId, 'late'), NOW);
    await expect(
      service.admit({ userId, requestId: 'late', confirmedPaid: true }, NOW),
    ).rejects.toMatchObject({ status: 409, code: 'DEEP_RESEARCH_REQUEST_RELEASED' });
    await expect(
      service.settle({ userId, requestId: 'late', settlement: Settle.CONSUME }, NOW),
    ).rejects.toMatchObject({ status: 404, code: 'DEEP_RESEARCH_REQUEST_UNKNOWN' });

    expect(early).toMatchObject({ applied: false, state: null });
    expect(await featureRecords(userId)).toBe(0);
    expect(wallet).toBe(5_000_000n);
    // The other order: a real admit, then its RELEASE, is a normal release and no tombstone.
    await service.admit({ userId, requestId: 'real', confirmedPaid: false }, NOW);
    expect(await service.settle(release(userId, 'real'), NOW)).toMatchObject({ applied: true });
    const row = await admissionOf(userId, 'real');
    expect(row.tombstone).toBe(false);
  });

  it('parallel admit and RELEASE of the same new key never leave a hold behind', async () => {
    const userId = await newUser();
    const service = build();

    await Promise.all(
      Array.from({ length: 6 }, (_v, i) => [
        service
          .admit({ userId, requestId: `r${String(i)}`, confirmedPaid: false }, NOW)
          .catch(() => null),
        service.settle(release(userId, `r${String(i)}`), NOW).catch(() => null),
      ]).flat(),
    );
    for (let i = 0; i < 6; i += 1) {
      await service.settle(release(userId, `r${String(i)}`), LATER).catch(() => null);
    }

    expect(await featureRecords(userId, 'RESERVED')).toBe(0);
  });
});
