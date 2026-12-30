// Two releases on one database: this image beside rows of the previous release, and the previous release's own code
// beside rows this image must never have to share. Real PostgreSQL, real Redis, real credit wallet and ledger.
//
//   DEEP_RESEARCH_COMPAT_PG_URL       a THROWAWAY database with this release's auth migrations applied
//   DEEP_RESEARCH_COMPAT_REDIS_URL    a throwaway Redis (it is flushed)
//   DEEP_RESEARCH_PREVIOUS_AUTH_SRC   optional: `src` of claw-auth-service checked out at the previous release, with
//                                     its client generated from ITS schema (git archive <tag>, then prisma generate)
// Skipped without the first two; the previous-release cases are skipped without the third. Never prod or dev data.
import {
  DeepResearchAdmissionOutcome as Outcome,
  DeepResearchPricePolicyVersion as Policy,
  DeepResearchSettlement as Settle,
} from '@claw/shared-types';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { authSettingsRegistry } from '../../tunable-settings/settings/auth.settings';
import { DEEP_RESEARCH_CUTOVER_SETTING_KEY as CUTOVER } from '../constants/deep-research-price-policy.constants';
import {
  assignPlan,
  createUser,
  DOLLAR,
  ledgerOf,
  type MoneyStack,
  openStack,
  topUp,
} from './deep-research-money.harness';

const PG = process.env['DEEP_RESEARCH_COMPAT_PG_URL'];
const REDIS = process.env['DEEP_RESEARCH_COMPAT_REDIS_URL'];
const PREVIOUS = process.env['DEEP_RESEARCH_PREVIOUS_AUTH_SRC'];
const HARNESS = 'modules/deep-research-allowance/__tests__/deep-research-money.harness.ts';
const BOTH = [Policy.INCLUDED_OR_BOUGHT, Policy.ACCEPTED_LIMIT];
const V2 = Policy.ACCEPTED_LIMIT;
const BUDGET = 2_000_000;
const { settings: KEYS } = authSettingsRegistry;
const enabled = PG !== undefined && REDIS !== undefined;

const ask = (userId: string, requestId: string, extra: Record<string, unknown> = {}) => ({
  userId,
  requestId,
  confirmedPaid: true,
  ...extra,
});
const end = (
  userId: string,
  requestId: string,
  settlement: Settle,
  extra: Record<string, unknown> = {},
) => ({ userId, requestId, settlement, ...extra });

describe.skipIf(!enabled)('two releases on one admissions table', () => {
  let now: MoneyStack;
  let previous: MoneyStack;

  /** Every row of one user that a settlement could touch, exactly as stored. */
  const stored = async (userId: string): Promise<unknown> => {
    const tables = [
      'deep_research_admissions',
      'feature_usage_records',
      'user_credit_wallets',
      'credit_ledger_entries',
      'weighted_usage_records',
    ];
    const dump: Record<string, unknown> = {};
    for (const table of tables) {
      dump[table] = await now.prisma.$queryRawUnsafe(
        `SELECT to_jsonb(t) AS row FROM ${table} t WHERE user_id = $1 ORDER BY id`,
        userId,
      );
    }
    return dump;
  };
  const rowOf = (userId: string, requestId: string) =>
    now.prisma.deepResearchAdmission.findUniqueOrThrow({
      where: { userId_requestId: { userId, requestId } },
    });
  const person = async (credit = 10n * DOLLAR, slug = 'starter'): Promise<string> => {
    const userId = await createUser(now);
    await assignPlan(now, userId, slug);
    await topUp(now, userId, credit);
    await now.grants.ensureCurrentPeriod(userId);
    return userId;
  };
  const balanced = async (userId: string): Promise<bigint> => {
    const ledger = await ledgerOf(now, userId);
    expect(ledger.reserved).toBe(0n);
    expect(ledger.sumMicroUsd).toBe(ledger.available);
    return ledger.drawn;
  };

  beforeAll(async () => {
    now = await openStack({ pg: PG!, redis: REDIS!, owned: [] });
    if (PREVIOUS !== undefined) {
      const harness = (await import(/* @vite-ignore */ `${PREVIOUS}/${HARNESS}`)) as {
        openStack: typeof openStack;
      };
      previous = await harness.openStack({ pg: PG!, redis: REDIS!, owned: [] });
    }
  }, 120_000);
  afterEach(async () => {
    await now.prisma.systemSetting.deleteMany({ where: { key: CUTOVER } });
  });
  afterAll(async () => {
    await now?.stop();
    await previous?.stop();
  });

  describe('a wallet row on this release', () => {
    it.each([
      ['the claim', 'availableMicroUsd'],
      ['the charge', 'charge'],
    ])(
      'already says WALLET when the process dies after %s, and gives everything back',
      async (_step, method) => {
        const userId = await person();
        const service = now.build({}, BOTH);
        const { credit } = service as unknown as {
          credit: Record<string, (...a: unknown[]) => Promise<unknown>>;
        };
        const real = credit[method]!.bind(credit);
        credit[method] = async (...args) => {
          if (method === 'charge') await real(...args);
          throw new Error('process died');
        };
        const started = new Date();
        try {
          await expect(
            service.admit(ask(userId, 'job', { pricePolicyVersion: V2 }), started),
          ).rejects.toThrow('process died');
        } finally {
          credit[method] = real;
        }

        expect(await rowOf(userId, 'job')).toMatchObject({
          billing: 'WALLET',
          state: 'PENDING',
          pricePolicyVersion: V2,
        });
        const later = new Date(started.getTime() + 10 * 60_000);
        await now.build().settle(end(userId, 'job', Settle.RELEASE), later);
        expect(await balanced(userId)).toBe(0n);
      },
    );

    it('is left owed by an image without its rule, and settles once on an image that has it', async () => {
      const userId = await person();
      await now.build({}, BOTH).admit(ask(userId, 'job', { pricePolicyVersion: V2 }));
      const before = await stored(userId);

      for (const extra of [{}, { pricePolicyVersion: V2 }]) {
        await expect(
          now.build().settle(end(userId, 'job', Settle.CONSUME, extra)),
        ).rejects.toMatchObject({ code: 'DEEP_RESEARCH_PRICE_POLICY_UNKNOWN' });
      }
      expect(await stored(userId)).toEqual(before);

      const results = await Promise.all(
        Array.from({ length: 4 }, () =>
          now
            .build({}, BOTH)
            .settle(end(userId, 'job', Settle.CONSUME, { pricePolicyVersion: V2 })),
        ),
      );
      expect(results.filter((r) => r.applied)).toHaveLength(1);
      expect(await balanced(userId)).toBe(DOLLAR);
    });

    it('is refunded in full, once, by any image that can read it', async () => {
      const userId = await person();
      await now.build({}, BOTH).admit(ask(userId, 'job', { pricePolicyVersion: V2 }));
      await Promise.all(
        Array.from({ length: 4 }, () => now.build().settle(end(userId, 'job', Settle.RELEASE))),
      );
      expect(await balanced(userId)).toBe(0n);
      expect(await rowOf(userId, 'job')).toMatchObject({ refundedMicroUsd: DOLLAR });
    });

    it('starts again after a release with none of the old terms in the table', async () => {
      const userId = await person();
      const service = now.build({}, BOTH);
      await service.admit(ask(userId, 'job', { pricePolicyVersion: V2 }));
      await now.prisma.deepResearchAdmission.updateMany({
        where: { userId },
        data: { priceFormula: 'old', grossMarginBps: 1, maxCostMicroUsd: 5n, settleReason: 'old' },
      });
      await service.settle(end(userId, 'job', Settle.RELEASE));

      await service.admit(ask(userId, 'job', { pricePolicyVersion: V2 }));

      expect(await rowOf(userId, 'job')).toMatchObject({
        attempt: 1,
        priceFormula: null,
        grossMarginBps: null,
        maxCostMicroUsd: null,
        settleReason: null,
      });
      expect(await balanced(userId)).toBe(DOLLAR);
    });
  });

  it('keeps the cap, the charge and the refund of a running job when every setting changes', async () => {
    const jobs = [
      { extra: { budgetMicroUsd: BUDGET }, implemented: undefined },
      { extra: { pricePolicyVersion: V2 }, implemented: BOTH },
    ];
    const changed = {
      [KEYS.deepResearchBudgetMarginBps.key]: 5000,
      [KEYS.deepResearchOveragePriceMicroUsd.key]: 3_000_000,
      [KEYS.deepResearchGrossMarginBps.key]: 9000,
    };
    for (const { extra, implemented } of jobs) {
      const [same, moved] = [await person(), await person()];
      const caps: unknown[] = [];
      for (const [userId, settings] of [
        [same, {}],
        [moved, changed],
      ] as const) {
        await now.build({}, implemented).admit(ask(userId, 'job', extra));
        const service = now.build(settings, implemented);
        const again = await service.admit(ask(userId, 'job', extra));
        caps.push([again.maxCostMicroUsd, again.priceMicroUsd, again.outcome]);
        await service.settle(
          end(userId, 'job', Settle.CONSUME, {
            ...extra,
            budgetMicroUsd: undefined,
            spentMicroUsd: 500_000,
          }),
        );
      }
      expect(caps[1]).toEqual(caps[0]);
      expect(await balanced(moved)).toBe(await balanced(same));
    }
  });

  describe('after the stored cutover', () => {
    const cutOver = () =>
      now.prisma.systemSetting.create({ data: { key: CUTOVER, value: '2027-01-01T00:00:00Z' } });

    it('refuses every start by the older rule on every replica, after a restart too, and takes nothing', async () => {
      const people = [await person(), await person(0n, 'free'), await person(10n * DOLLAR, 'pro')];
      // A replica that has already read "not over" a moment ago must not keep admitting from a cache.
      const warm = now.build();
      await warm.admit(ask(await person(), 'warm'));
      await cutOver();
      const restarted = await openStack({ pg: PG!, redis: REDIS!, owned: [] });
      try {
        for (const service of [warm, now.build(), restarted.build()]) {
          for (const userId of people) {
            const before = await stored(userId);
            for (const extra of [{ confirmedPaid: false }, {}, { budgetMicroUsd: BUDGET }]) {
              const answer = await service.admit(ask(userId, 'job', extra));
              expect(answer.outcome).toBe(Outcome.REFUSED);
            }
            expect(await stored(userId)).toEqual(before);
          }
        }
      } finally {
        await restarted.stop();
      }
    });

    it('lets included, paid and budget jobs that were running finish by the rules they started under', async () => {
      const [open, cut] = [await person(), await person()];
      const drawn: bigint[] = [];
      for (const userId of [open, cut]) {
        await now.build().admit(ask(userId, 'included', { confirmedPaid: false }));
        await now.build().admit(ask(userId, 'budget', { budgetMicroUsd: BUDGET }));
        await now.build().admit(ask(userId, 'released', { budgetMicroUsd: BUDGET }));
        if (userId === cut) await cutOver();
        const service = now.build();
        expect(await service.settle(end(userId, 'included', Settle.CONSUME))).toMatchObject({
          applied: true,
        });
        await service.settle(end(userId, 'budget', Settle.CONSUME, { spentMicroUsd: 500_000 }));
        await service.settle(end(userId, 'released', Settle.RELEASE));
        drawn.push(await balanced(userId));
      }
      expect(drawn[0]).toBe(drawn[1]);
      expect(drawn[0]).toBeGreaterThan(0n);
    });
  });

  describe.skipIf(PREVIOUS === undefined)('beside the previous release', () => {
    it('reads, replays and settles every kind of row the previous release left', async () => {
      const userId = await person(10n * DOLLAR, 'free');
      const admin = await createUser(now, { admin: true });
      const old = previous.build();
      for (const [requestId, extra] of [
        ['included', { confirmedPaid: false }],
        ['included-2', { confirmedPaid: false }],
        ['quoted', { confirmedPaid: false }],
        ['paid', {}],
        ['paid-released', {}],
        ['budget', { budgetMicroUsd: BUDGET }],
      ] as const) {
        await old.admit(ask(userId, requestId, extra));
      }
      await old.settle(end(userId, 'burned', Settle.RELEASE));
      await old.admit(ask(admin, 'exempt'));
      const service = now.build();

      const outcomes: Record<string, Outcome> = {};
      for (const requestId of ['included', 'paid', 'budget']) {
        outcomes[requestId] = (await service.admit(ask(userId, requestId))).outcome;
      }
      expect(outcomes).toEqual({
        included: Outcome.INCLUDED,
        paid: Outcome.PAID,
        budget: Outcome.PAID,
      });
      expect((await service.admit(ask(admin, 'exempt'))).outcome).toBe(Outcome.EXEMPT);
      await expect(service.admit(ask(userId, 'burned'))).rejects.toMatchObject({
        code: 'DEEP_RESEARCH_REQUEST_RELEASED',
      });
      const settled = [
        await service.settle(end(userId, 'included', Settle.CONSUME)),
        await service.settle(end(userId, 'included-2', Settle.RELEASE)),
        await service.settle(end(userId, 'paid', Settle.CONSUME)),
        await service.settle(end(userId, 'paid-released', Settle.RELEASE)),
        await service.settle(end(userId, 'budget', Settle.CONSUME, { spentMicroUsd: 0 })),
        await service.settle(end(admin, 'exempt', Settle.CONSUME)),
      ];
      expect(settled.every((r) => r.applied)).toBe(true);
      // The one flat price that was kept; the released one and the unused budget came back.
      expect(await balanced(userId)).toBe(DOLLAR);
    });

    it.each(Array.from({ length: 10 }, (_, index) => index + 1))(
      'returns the unused part of a budget once when both releases settle it together (round %d)',
      async () => {
        const userId = await person();
        await previous.build().admit(ask(userId, 'job', { budgetMicroUsd: BUDGET }));

        const answers = await Promise.all(
          Array.from({ length: 8 }, (_, index) =>
            (index % 2 === 0 ? now : previous)
              .build()
              .settle(end(userId, 'job', Settle.CONSUME, { spentMicroUsd: 500_000 })),
          ),
        );

        const refunded = answers[0]?.refundedMicroUsd ?? 0;
        expect(refunded).toBeGreaterThan(0);
        expect(new Set(answers.map((answer) => answer.refundedMicroUsd))).toEqual(
          new Set([refunded]),
        );
        expect(await balanced(userId)).toBe(BigInt(BUDGET - refunded));
      },
    );

    it.each(['ACTIVE', 'QUOTED', 'PENDING'])(
      'cannot read a %s wallet row: it fails, changes nothing, and settles the older row beside it',
      async (state) => {
        const userId = await person();
        await previous.build().admit(ask(userId, 'older', { budgetMicroUsd: BUDGET }));
        await now
          .build({}, BOTH)
          .admit(ask(userId, 'job', { pricePolicyVersion: V2, confirmedPaid: state !== 'QUOTED' }));
        if (state === 'PENDING') {
          await now.prisma.deepResearchAdmission.updateMany({
            where: { userId, requestId: 'job' },
            data: { state },
          });
        }
        expect(await rowOf(userId, 'job')).toMatchObject({ billing: 'WALLET', state });
        const before = await stored(userId);
        const old = previous.build();

        for (const call of [
          () => old.settle(end(userId, 'job', Settle.CONSUME, { spentMicroUsd: 1 })),
          () => old.settle(end(userId, 'job', Settle.RELEASE)),
          () => old.admit(ask(userId, 'job')),
        ]) {
          const error = await call().then(
            () => null,
            (thrown: unknown) => thrown as { code?: string; message: string; getStatus?: unknown },
          );
          expect(error?.message).toContain("Value 'WALLET' not found in enum");
          expect(error?.code).toBe('P2023');
          // Not an HTTP exception, so the previous release's filter answers 500 and its caller keeps the job owed.
          expect(error?.getStatus).toBeUndefined();
        }
        expect(await stored(userId)).toEqual(before);

        await old.settle(end(userId, 'older', Settle.RELEASE));
        expect((await rowOf(userId, 'older')).refundedMicroUsd).toBe(BigInt(BUDGET));
        await now
          .build({}, BOTH)
          .settle(end(userId, 'job', Settle.RELEASE), new Date(Date.now() + 10 * 60_000));
        expect(await balanced(userId)).toBe(0n);
      },
    );
  });
});
