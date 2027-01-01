// Two releases on one database: this image beside rows of the previous release, and the previous release's own code
// beside rows this image must never have to share. Real PostgreSQL, real Redis, real credit wallet and ledger.
//
//   DEEP_RESEARCH_COMPAT_PG_URL       a THROWAWAY database with this release's auth migrations applied
//   DEEP_RESEARCH_COMPAT_REDIS_URL    a throwaway Redis (it is flushed)
//   DEEP_RESEARCH_PREVIOUS_AUTH_SRC   optional: `src` of claw-auth-service checked out at the previous release, with
//                                     its client generated from ITS schema (git archive <tag>, then prisma generate)
// Skipped without the first two; the previous-release cases are skipped without the third. Never prod or dev data.
import {
  DeepResearchPriceLineKey,
  DeepResearchSettleCause,
  DeepResearchAdmissionOutcome as Outcome,
  DeepResearchPricePolicyVersion as Policy,
  DeepResearchSettlement as Settle,
} from '@claw/shared-types';
import { requireRow } from '@claw/shared-utilities';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import { authSettingsRegistry } from '../../tunable-settings/settings/auth.settings';
import { DEEP_RESEARCH_CUTOVER_SETTING_KEY as CUTOVER } from '../constants/deep-research-price-policy.constants';
import { WALLET_SETTINGS } from './deep-research-allowance.fixture';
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
const WALLET = { pricePolicyVersion: V2, budgetMicroUsd: BUDGET };
const WALLET_FACTS = {
  pricePolicyVersion: V2,
  cause: DeepResearchSettleCause.DELIVERED,
  lines: [
    {
      key: DeepResearchPriceLineKey.BASE,
      usedCostMicroUsd: 300_000,
      ran: true,
      countedUnits: 1,
      doneUnits: 1,
    },
  ],
};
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
      // The table name is one of the fixed names above; only the user id is a value.
      const text = [`SELECT to_jsonb(t) AS row FROM ${table} t WHERE user_id = `, ' ORDER BY id'];
      dump[table] = await now.prisma.query(
        now.prisma.raw
          .sql(Object.assign(text, { raw: text }), userId)
          .returnsRow({ row: 'pg/jsonb@1' })
          .build(),
      );
    }
    return dump;
  };
  const rowOf = async (userId: string, requestId: string) =>
    requireRow(
      await now.prisma.orm.public.DeepResearchAdmission.where({ userId, requestId }).first(),
      'DeepResearchAdmission',
    );
  const person = async (credit = 10n * DOLLAR, slug = 'starter'): Promise<string> => {
    const userId = await createUser(now);
    const planId = await assignPlan(now, userId, slug);
    requireRow(
      await now.prisma.orm.public.Plan.where({ id: planId }).updateFirst({
        deepResearchStartAllowed: true,
      }),
      'Plan',
    );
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
    await now.prisma.orm.public.SystemSetting.where({ key: CUTOVER }).deleteAndCount();
  });
  afterAll(async () => {
    await now?.stop();
    await previous?.stop();
  });

  describe('a wallet row on this release', () => {
    it.each([
      ['the claim', false],
      ['the charge', true],
    ])(
      'already says WALLET when the process dies after %s, and gives everything back',
      async (_step, chargeFirst) => {
        const userId = await person();
        const service = now.build(WALLET_SETTINGS, BOTH);
        const { credit } = service as unknown as {
          credit: Record<string, (...a: unknown[]) => Promise<unknown>>;
        };
        const real = credit['charge']!.bind(credit);
        credit['charge'] = async (...args) => {
          if (chargeFirst) await real(...args);
          throw new Error('process died');
        };
        const started = new Date();
        try {
          await expect(service.admit(ask(userId, 'job', WALLET), started)).rejects.toThrow(
            'process died',
          );
        } finally {
          credit['charge'] = real;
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
      await now.build(WALLET_SETTINGS, BOTH).admit(ask(userId, 'job', WALLET));
      const before = await stored(userId);

      for (const extra of [{}, { pricePolicyVersion: V2 }]) {
        await expect(
          now.build().settle(end(userId, 'job', Settle.CONSUME, extra)),
        ).rejects.toMatchObject({ code: 'DEEP_RESEARCH_PRICE_POLICY_UNKNOWN' });
      }
      expect(await stored(userId)).toEqual(before);

      const results = await Promise.all(
        Array.from({ length: 4 }, () =>
          now.build(WALLET_SETTINGS, BOTH).settle(end(userId, 'job', Settle.CONSUME, WALLET_FACTS)),
        ),
      );
      expect(results.filter((r) => r.applied)).toHaveLength(1);
      // $0.30 of work at a margin of a quarter.
      expect(await balanced(userId)).toBe(400_000n);
    });

    it('is refunded in full, once, by any image that can read it', async () => {
      const userId = await person();
      await now.build(WALLET_SETTINGS, BOTH).admit(ask(userId, 'job', WALLET));
      await Promise.all(
        Array.from({ length: 4 }, () => now.build().settle(end(userId, 'job', Settle.RELEASE))),
      );
      expect(await balanced(userId)).toBe(0n);
      expect(await rowOf(userId, 'job')).toMatchObject({ refundedMicroUsd: BigInt(BUDGET) });
    });

    it('starts again after a release with none of the old terms in the table', async () => {
      const userId = await person();
      const service = now.build(WALLET_SETTINGS, BOTH);
      await service.admit(ask(userId, 'job', WALLET));
      await now.prisma.orm.public.DeepResearchAdmission.where({ userId }).updateAndCount({
        priceFormula: 'old',
        grossMarginBps: 1,
        maxCostMicroUsd: 5n,
        settleReason: 'old',
      });
      await service.settle(end(userId, 'job', Settle.RELEASE));

      await service.admit(ask(userId, 'job', WALLET));

      expect(await rowOf(userId, 'job')).toMatchObject({
        attempt: 1,
        priceFormula: 'GROSS_MARGIN',
        grossMarginBps: 2500,
        maxCostMicroUsd: 1_500_000n,
        settleReason: null,
      });
      expect(await balanced(userId)).toBe(BigInt(BUDGET));
    });
  });

  it('keeps the cap, the charge and the refund of a running job when every setting changes', async () => {
    const jobs = [
      { extra: { budgetMicroUsd: BUDGET }, implemented: undefined, facts: {} },
      { extra: WALLET, implemented: BOTH, facts: WALLET_FACTS },
    ];
    const changed = {
      [KEYS.deepResearchBudgetMarginBps.key]: 5000,
      [KEYS.deepResearchOveragePriceMicroUsd.key]: 3_000_000,
      [KEYS.deepResearchGrossMarginBps.key]: 9000,
    };
    for (const { extra, implemented, facts } of jobs) {
      const [same, moved] = [await person(), await person()];
      const caps: unknown[] = [];
      for (const [userId, settings] of [
        [same, WALLET_SETTINGS],
        [moved, changed],
      ] as const) {
        await now.build(WALLET_SETTINGS, implemented).admit(ask(userId, 'job', extra));
        const service = now.build({ ...WALLET_SETTINGS, ...settings }, implemented);
        const again = await service.admit(ask(userId, 'job', extra));
        caps.push([again.maxCostMicroUsd, again.priceMicroUsd, again.outcome]);
        await service.settle(
          end(userId, 'job', Settle.CONSUME, {
            spentMicroUsd: 500_000,
            ...facts,
          }),
        );
      }
      expect(caps[1]).toEqual(caps[0]);
      expect(await balanced(moved)).toBe(await balanced(same));
    }
  });

  describe('after the stored cutover', () => {
    const cutOver = () =>
      now.prisma.orm.public.SystemSetting.create({ key: CUTOVER, value: '2027-01-01T00:00:00Z' });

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

    it.each(['ACTIVE', 'PENDING'])(
      'keeps no money of a %s wallet row: it fails, changes nothing, and settles the older row beside it',
      async (state) => {
        const userId = await person();
        await previous.build().admit(ask(userId, 'older', { budgetMicroUsd: BUDGET }));
        await now
          .build(WALLET_SETTINGS, BOTH)
          .admit(ask(userId, 'job', { ...WALLET, confirmedPaid: true }));
        if (state === 'PENDING') {
          await now.prisma.orm.public.DeepResearchAdmission.where({
            userId,
            requestId: 'job',
          }).updateAndCount({ state });
        }
        expect(await rowOf(userId, 'job')).toMatchObject({ billing: 'WALLET', state });
        const before = await stored(userId);
        const old = previous.build();

        // A release that knows the word WALLET answers a 409; an older one cannot read the row. Both keep it owed.
        for (const call of [
          () => old.settle(end(userId, 'job', Settle.CONSUME, { spentMicroUsd: 1 })),
          () => old.admit(ask(userId, 'job')),
        ]) {
          await expect(call()).rejects.toThrow();
        }
        expect(await stored(userId)).toEqual(before);

        await old.settle(end(userId, 'older', Settle.RELEASE));
        expect((await rowOf(userId, 'older')).refundedMicroUsd).toBe(BigInt(BUDGET));
        await now
          .build(WALLET_SETTINGS, BOTH)
          .settle(end(userId, 'job', Settle.RELEASE), new Date(Date.now() + 10 * 60_000));
        expect(await balanced(userId)).toBe(0n);
      },
    );
  });
});
