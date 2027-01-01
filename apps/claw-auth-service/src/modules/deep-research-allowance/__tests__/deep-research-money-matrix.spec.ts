// The Deep research money matrix (PLAN.md 8.2, round T5): every plan x every money situation, run through the
// REAL allowance, credit and refund code on a REAL PostgreSQL and a REAL Redis, never mocks. After every cell
// the credit ledger must balance: no hold left open, SUM(ledger) equal to the wallet, and the money the user
// is out for jobs equal to exactly the paid jobs that were kept.
//
// Opt-in, because it starts two throwaway containers (about a minute):
//   DEEP_RESEARCH_MATRIX=1 npx vitest run src/modules/deep-research-allowance/__tests__/deep-research-money-matrix.spec.ts
// or point it at your own throwaway databases with DEEP_RESEARCH_MATRIX_PG_URL (auth migrations applied) and
// DEEP_RESEARCH_MATRIX_REDIS_URL. DEEP_RESEARCH_MATRIX_REPORT=<file> writes the result table as Markdown.
// With neither, or with no docker daemon, the whole file is skipped. It never touches any other database.
import { writeFileSync } from 'node:fs';
import {
  DeepResearchAdmissionOutcome as Outcome,
  DeepResearchAdmissionReason as Reason,
  DeepResearchSettlement as Settle,
} from '@claw/shared-types';
import { requireRow } from '@claw/shared-utilities';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { authSettingsRegistry } from '../../tunable-settings/settings/auth.settings';
import {
  assignPlan,
  available,
  createUser,
  dockerAvailable,
  DOLLAR,
  emptyWallet,
  ledgerOf,
  type MoneyStack,
  openStack,
  removeContainers,
  type StackUrls,
  startDatabases,
  topUp,
} from './deep-research-money.harness';

const PRICE_KEY = authSettingsRegistry.settings.deepResearchOveragePriceMicroUsd.key;
const MARGIN_KEY = authSettingsRegistry.settings.deepResearchBudgetMarginBps.key;
const GIVEN = process.env['DEEP_RESEARCH_MATRIX_PG_URL'] !== undefined;
const ENABLED =
  (GIVEN && process.env['DEEP_RESEARCH_MATRIX_REDIS_URL'] !== undefined) ||
  (process.env['DEEP_RESEARCH_MATRIX'] === '1' && dockerAvailable());

type Subject = {
  label: string;
  slug: string | null;
  /** Included jobs a month; null = no cap. */
  cap: number | null;
  kind: 'plan' | 'trial' | 'admin';
  up: string | null;
  down: string | null;
};

// The plan numbers are asserted against the seeded catalogue below, so a ladder change fails loudly here.
const LADDER: [slug: string, cap: number | null][] = [
  ['free', 2],
  ['starter', 10],
  ['plus', 15],
  ['pro', 20],
  ['team', 25],
  ['scale', 30],
  ['unlimited', 50],
];
const planSubject = (slug: string, cap: number | null, index: number): Subject => ({
  label: slug[0]!.toUpperCase() + slug.slice(1),
  slug,
  cap,
  kind: 'plan',
  up: LADDER[index + 1]?.[0] ?? null,
  down: LADDER[index - 1]?.[0] ?? null,
});
const SUBJECTS: Subject[] = [
  ...LADDER.map(([slug, cap], index) => planSubject(slug, cap, index)),
  { label: 'Trial (of Pro)', slug: 'pro-trial', cap: 2, kind: 'trial', up: 'pro', down: null },
  { label: 'Admin', slug: null, cap: null, kind: 'admin', up: null, down: null },
];

type Cell = { detail: string } | { na: string };
type Row = { subject: string; scenario: string; verdict: string; detail: string };
const rows: Row[] = [];

describe.skipIf(!ENABLED)('Deep research money matrix on a real PostgreSQL and Redis', () => {
  let stack: MoneyStack;
  let urls: StackUrls;
  const settings: Record<string, number> = {};

  beforeAll(async () => {
    urls = await startDatabases();
    stack = await openStack(urls);
    // A trial plan that lends nothing: a paid plan's numbers on a plan flagged as a trial.
    const pro = requireRow(
      await stack.prisma.orm.public.Plan.where({ slug: 'pro' }).first(),
      'Plan',
    );
    const { id: _id, createdAt: _c, updatedAt: _u, ...copy } = pro;
    const data = {
      ...copy,
      slug: 'pro-trial',
      name: 'Pro trial',
      isTrial: true,
      isDefault: false,
      isPopular: false,
      popularKey: null,
    };
    await stack.prisma.orm.public.Plan.upsert({
      create: data,
      update: data,
      conflictOn: ['slug'],
    });
  }, 360_000);

  afterAll(async () => {
    await stack?.stop();
    await removeContainers(urls?.owned ?? []);
    const table = [
      '| Plan | Situation | Result | What was proven |',
      '| ---- | --------- | ------ | --------------- |',
      ...rows.map((r) => `| ${r.subject} | ${r.scenario} | ${r.verdict} | ${r.detail} |`),
    ].join('\n');
    const target = process.env['DEEP_RESEARCH_MATRIX_REPORT'];
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- an opt-in report path chosen by the person running the spec
    if (target !== undefined && rows.length > 0) writeFileSync(target, `${table}\n`, 'utf8');
  }, 60_000);

  // ── helpers ────────────────────────────────────────────────────────────────

  const priceNow = (): bigint => BigInt(settings[PRICE_KEY] ?? DOLLAR);

  async function person(
    subject: Subject,
  ): Promise<{ userId: string; svc: ReturnType<MoneyStack['build']> }> {
    const userId = await createUser(stack, { admin: subject.kind === 'admin' });
    if (subject.slug !== null) await assignPlan(stack, userId, subject.slug);
    // A wallet exists from the user's first visit to any money screen. Creating it is not part of the matrix:
    // the first-wallet race is a finding of its own (see the QA record).
    await stack.wallets.ensure(userId);
    return { userId, svc: stack.build(settings) };
  }

  /** Runs `count` jobs to their end (admitted, then settled as delivered), one after another. */
  async function fill(
    p: { userId: string; svc: ReturnType<MoneyStack['build']> },
    count: number,
  ): Promise<void> {
    for (let i = 0; i < count; i += 1) {
      const requestId = `fill-${String(i)}`;
      const answer = await p.svc.admit({ userId: p.userId, requestId, confirmedPaid: false });
      expect([Outcome.INCLUDED, Outcome.EXEMPT]).toContain(answer.outcome);
      await p.svc.settle({ userId: p.userId, requestId, settlement: Settle.CONSUME });
    }
  }

  /** The ledger must balance after every cell: nothing held, every identity true, owed = kept paid jobs. */
  async function balanced(userId: string, owedMicroUsd: bigint): Promise<void> {
    const ledger = await ledgerOf(stack, userId);
    expect(ledger.reserved, 'a hold was left open').toBe(0n);
    expect(ledger.sumMicroUsd, 'SUM(ledger) must equal the wallet').toBe(ledger.available);
    expect(ledger.grantSum).toBe(ledger.wallet.grant);
    expect(ledger.purchasedSum).toBe(ledger.wallet.purchased);
    expect(ledger.drawn, 'money owed for jobs').toBe(owedMicroUsd);
  }

  const cell = (
    scenario: string,
    run: (subject: Subject) => Promise<Cell>,
    only: (subject: Subject) => boolean = () => true,
  ): void => {
    describe(scenario, () => {
      it.each(SUBJECTS.filter(only).map((s) => [s.label, s] as const))(
        '%s',
        async (_label, subject) => {
          const result = await run(subject);
          if ('na' in result) {
            rows.push({ subject: subject.label, scenario, verdict: 'N/A', detail: result.na });
            return;
          }
          rows.push({ subject: subject.label, scenario, verdict: 'PASS', detail: result.detail });
        },
        180_000,
      );
    });
  };

  const exemptOrIncluded = (subject: Subject): Outcome =>
    subject.kind === 'admin' ? Outcome.EXEMPT : Outcome.INCLUDED;
  const limited = (subject: Subject): number | null =>
    subject.kind === 'admin' ? null : subject.cap;

  // ── the matrix ─────────────────────────────────────────────────────────────

  it('seeds the seven real plans with the ladder of PLAN.md 0.1 (the matrix rows rest on it)', async () => {
    for (const [slug, cap] of LADDER) {
      const plan = requireRow(await stack.prisma.orm.public.Plan.where({ slug }).first(), 'Plan');
      expect(plan.deepResearchJobsPerMonth, slug).toBe(cap);
    }
    const sizes = await stack.prisma.orm.public.Plan.select('slug', 'deepResearchJobSize').all();
    const large = sizes
      .filter((p) => p.deepResearchJobSize === 'LARGE')
      .map((p) => p.slug)
      .sort();
    expect(large.filter((s) => s !== 'pro-trial')).toEqual(['scale', 'team', 'unlimited']);
  });

  it('the first wallet of a user made by parallel callers is one row and nobody fails', async () => {
    const userId = await createUser(stack);
    const wallets = await Promise.all(
      Array.from({ length: 12 }, () => stack.wallets.ensure(userId)),
    );
    expect(new Set(wallets.map((w) => w.id)).size).toBe(1);
    const owned = await stack.prisma.orm.public.UserCreditWallet.where({ userId }).aggregate(
      (agg) => ({ total: agg.count() }),
    );
    expect(owned.total).toBe(1);
  });

  cell('inside the cap', async (subject) => {
    const p = await person(subject);
    const answer = await p.svc.admit({ userId: p.userId, requestId: 'a', confirmedPaid: false });
    expect(answer.outcome).toBe(exemptOrIncluded(subject));
    expect(answer.used).toBe(1);
    expect(answer.limit).toBe(limited(subject));
    const done = await p.svc.settle({
      userId: p.userId,
      requestId: 'a',
      settlement: Settle.CONSUME,
    });
    expect(done).toMatchObject({ applied: true, state: 'CONSUMED', refundedMicroUsd: 0 });
    await balanced(p.userId, 0n);
    return {
      detail: `${answer.outcome} ${String(answer.used)}/${String(answer.limit ?? 'no cap')}, size ${answer.size}, no money moved`,
    };
  });

  cell(
    'the last included job',
    async (subject) => {
      const cap = limited(subject);
      if (cap === null) return { na: 'no cap, so there is no last one' };
      const p = await person(subject);
      await fill(p, cap - 1);
      const last = await p.svc.admit({ userId: p.userId, requestId: 'last', confirmedPaid: false });
      expect(last).toMatchObject({ outcome: Outcome.INCLUDED, used: cap, remaining: 0 });
      await p.svc.settle({ userId: p.userId, requestId: 'last', settlement: Settle.CONSUME });
      await balanced(p.userId, 0n);
      return {
        detail: `job ${String(cap)} of ${String(cap)} is still INCLUDED, remaining 0, no money moved`,
      };
    },
    (s) => s.kind !== 'admin',
  );

  cell(
    'cap used, user has credit',
    async (subject) => {
      const cap = limited(subject);
      if (cap === null) return { na: 'no cap, never asks for money' };
      const p = await person(subject);
      await fill(p, cap);
      await topUp(stack, p.userId, 5n * DOLLAR);
      const before = await available(stack, p.userId);
      const quote = await p.svc.admit({
        userId: p.userId,
        requestId: 'extra',
        confirmedPaid: false,
      });
      expect(quote.outcome).toBe(Outcome.NEEDS_CONSENT);
      expect(quote.priceMicroUsd).toBe(Number(priceNow()));
      expect(await available(stack, p.userId)).toBe(before);
      const paid = await p.svc.admit({ userId: p.userId, requestId: 'extra', confirmedPaid: true });
      expect(paid.outcome).toBe(Outcome.PAID);
      expect(paid.used, 'a paid job never takes an included slot').toBe(cap);
      expect(await available(stack, p.userId)).toBe(before - priceNow());
      await p.svc.settle({ userId: p.userId, requestId: 'extra', settlement: Settle.CONSUME });
      await balanced(p.userId, priceNow());
      return {
        detail: `asked first (NEEDS_CONSENT $${String(Number(priceNow()) / 1e6)}), wallet untouched; after consent PAID, wallet -$${String(Number(priceNow()) / 1e6)} once, count stays ${String(cap)}`,
      };
    },
    (s) => s.kind !== 'admin',
  );

  cell(
    'cap used, no credit',
    async (subject) => {
      const cap = limited(subject);
      if (cap === null) return { na: 'no cap, never asks for money' };
      const p = await person(subject);
      await fill(p, cap);
      await emptyWallet(stack, p.userId);
      const asked = await p.svc.admit({
        userId: p.userId,
        requestId: 'extra',
        confirmedPaid: false,
      });
      const forced = await p.svc.admit({
        userId: p.userId,
        requestId: 'forced',
        confirmedPaid: true,
      });
      for (const answer of [asked, forced]) {
        expect(answer).toMatchObject({
          outcome: Outcome.REFUSED,
          reason: Reason.NO_CREDIT_OR_LIMIT,
        });
      }
      const view = await p.svc.snapshot(p.userId);
      expect(view.blockedBy).toBe(Reason.NO_CREDIT_OR_LIMIT);
      await balanced(p.userId, 0n);
      return {
        detail:
          'REFUSED NO_CREDIT_OR_LIMIT even with consent; nothing held or charged; snapshot says blocked',
      };
    },
    (s) => s.kind !== 'admin',
  );

  /** A paid job needs the cap used and some credit; an included job needs neither. */
  async function startJob(
    subject: Subject,
    p: { userId: string; svc: ReturnType<MoneyStack['build']> },
    requestId: string,
    paid: boolean,
  ): Promise<void> {
    if (paid) {
      await fill(p, subject.cap ?? 0);
      await topUp(stack, p.userId, 5n * DOLLAR);
      const answer = await p.svc.admit({ userId: p.userId, requestId, confirmedPaid: true });
      expect(answer.outcome).toBe(Outcome.PAID);
    } else {
      const answer = await p.svc.admit({ userId: p.userId, requestId, confirmedPaid: false });
      expect(answer.outcome).toBe(exemptOrIncluded(subject));
    }
  }

  cell('cancelled before the first search', async (subject) => {
    const included = await person(subject);
    await startJob(subject, included, 'cancelled', false);
    const back = await included.svc.settle({
      userId: included.userId,
      requestId: 'cancelled',
      settlement: Settle.RELEASE,
    });
    expect(back).toMatchObject({ applied: true, state: 'RELEASED' });
    const view = await included.svc.snapshot(included.userId);
    expect(view.used, 'the count came back').toBe(0);
    await balanced(included.userId, 0n);
    if (limited(subject) === null)
      return { detail: 'RELEASED, the count came back, nothing was ever charged' };
    const payer = await person(subject);
    await startJob(subject, payer, 'cancelled-paid', true);
    const wallet = await available(stack, payer.userId);
    const refund = await payer.svc.settle({
      userId: payer.userId,
      requestId: 'cancelled-paid',
      settlement: Settle.RELEASE,
    });
    expect(refund).toMatchObject({
      applied: true,
      state: 'RELEASED',
      refundedMicroUsd: Number(priceNow()),
    });
    expect(await available(stack, payer.userId)).toBe(wallet + priceNow());
    await balanced(payer.userId, 0n);
    return {
      detail: `included: count back (0 used); paid: RELEASED and the $${String(Number(priceNow()) / 1e6)} came back, ledger owes 0`,
    };
  });

  cell('cancelled after the first search', async (subject) => {
    const p = await person(subject);
    await startJob(subject, p, 'searched', limited(subject) !== null && subject.kind !== 'admin');
    const kept = await p.svc.settle({
      userId: p.userId,
      requestId: 'searched',
      settlement: Settle.CONSUME,
    });
    expect(kept).toMatchObject({ applied: true, state: 'CONSUMED' });
    // A cancel that arrives after the job already counted must give nothing back.
    const late = await p.svc.settle({
      userId: p.userId,
      requestId: 'searched',
      settlement: Settle.RELEASE,
    });
    expect(late).toMatchObject({ applied: false, state: 'CONSUMED', refundedMicroUsd: 0 });
    const paid = limited(subject) !== null;
    await balanced(p.userId, paid ? priceNow() : 0n);
    return {
      detail: `counted (CONSUMED); a late cancel changes nothing${paid ? '; the dollar is kept' : ''}`,
    };
  });

  cell('partial report', async (subject) => {
    const p = await person(subject);
    const paid = limited(subject) !== null;
    await startJob(subject, p, 'partial', paid);
    const first = await p.svc.settle({
      userId: p.userId,
      requestId: 'partial',
      settlement: Settle.CONSUME,
    });
    const again = await p.svc.settle({
      userId: p.userId,
      requestId: 'partial',
      settlement: Settle.CONSUME,
    });
    expect(first.applied).toBe(true);
    expect(again).toMatchObject({ applied: false, state: 'CONSUMED' });
    const view = await p.svc.snapshot(p.userId);
    expect(view.used, 'a partial report counts once').toBe(paid ? (limited(subject) as number) : 1);
    await balanced(p.userId, paid ? priceNow() : 0n);
    return {
      detail: `counts once, a repeated CONSUME changes nothing${paid ? ', the dollar is kept' : ''}`,
    };
  });

  cell('failed and refunded', async (subject) => {
    const included = await person(subject);
    await startJob(subject, included, 'failed', false);
    const first = await included.svc.settle({
      userId: included.userId,
      requestId: 'failed',
      settlement: Settle.RELEASE,
    });
    expect(first).toMatchObject({ applied: true, state: 'RELEASED' });
    // The freed slot is usable again.
    const next = await included.svc.admit({
      userId: included.userId,
      requestId: 'after',
      confirmedPaid: false,
    });
    expect(next.outcome).toBe(exemptOrIncluded(subject));
    expect(next.used).toBe(1);
    await included.svc.settle({
      userId: included.userId,
      requestId: 'after',
      settlement: Settle.RELEASE,
    });
    await balanced(included.userId, 0n);
    if (limited(subject) === null)
      return { detail: 'RELEASED, the slot is usable again, nothing was ever charged' };
    const payer = await person(subject);
    await startJob(subject, payer, 'failed-paid', true);
    const releases = await Promise.all([
      payer.svc.settle({
        userId: payer.userId,
        requestId: 'failed-paid',
        settlement: Settle.RELEASE,
      }),
      payer.svc.settle({
        userId: payer.userId,
        requestId: 'failed-paid',
        settlement: Settle.RELEASE,
      }),
      payer.svc.settle({
        userId: payer.userId,
        requestId: 'failed-paid',
        settlement: Settle.RELEASE,
      }),
    ]);
    expect(releases.filter((r) => r.applied)).toHaveLength(1);
    await payer.svc.settle({
      userId: payer.userId,
      requestId: 'failed-paid',
      settlement: Settle.RELEASE,
    });
    const { total: refunds } = await stack.prisma.orm.public.CreditLedgerEntry.where({
      userId: payer.userId,
      kind: 'PROVIDER_FAILURE_REFUND',
    }).aggregate((agg) => ({ total: agg.count() }));
    expect(refunds, 'one refund row however many releases').toBe(1);
    await balanced(payer.userId, 0n);
    return {
      detail: `slot and $${String(Number(priceNow()) / 1e6)} returned; 3 parallel + 1 later RELEASE made exactly 1 refund row; ledger owes 0`,
    };
  });

  cell('month rollover', async (subject) => {
    const p = await person(subject);
    const cap = limited(subject);
    await fill(p, cap ?? 2);
    const now = new Date();
    const january = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 30));
    const fresh = await p.svc.admit(
      { userId: p.userId, requestId: 'new-month', confirmedPaid: false },
      january,
    );
    expect(fresh.outcome).toBe(exemptOrIncluded(subject));
    expect(fresh.used, 'a new UTC month starts at 0').toBe(1);
    const old = await p.svc.snapshot(p.userId, now);
    expect(old.used, 'the old month keeps its count').toBe(
      subject.kind === 'admin' ? 2 : (cap ?? 2),
    );
    await p.svc.settle({ userId: p.userId, requestId: 'new-month', settlement: Settle.RELEASE });
    await balanced(p.userId, 0n);
    return {
      detail: `first job of the next UTC month is ${fresh.outcome} 1/${String(cap ?? 'no cap')}; the old month still shows ${String(old.used)}`,
    };
  });

  cell('plan changed in the middle of the month', async (subject) => {
    if (subject.kind === 'admin') return { na: 'an administrator has no plan' };
    const notes: string[] = [];
    if (subject.up !== null) {
      const p = await person(subject);
      const cap = subject.cap ?? 3;
      await fill(p, cap);
      await topUp(stack, p.userId, 5n * DOLLAR);
      const planId = await assignPlan(stack, p.userId, subject.up);
      expect(planId).toBeTruthy();
      const next = await p.svc.admit({
        userId: p.userId,
        requestId: 'upgraded',
        confirmedPaid: false,
      });
      expect(next.outcome, 'the larger cap applies at once').toBe(Outcome.INCLUDED);
      expect(next.used).toBe(cap + 1);
      await p.svc.settle({ userId: p.userId, requestId: 'upgraded', settlement: Settle.RELEASE });
      await balanced(p.userId, 0n);
      notes.push(
        `up to ${subject.up}: cap ${String(next.limit ?? 'none')} applies at once, ${String(cap)} used carry over`,
      );
    }
    if (subject.down !== null) {
      const lower = LADDER.find(([slug]) => slug === subject.down)?.[1] as number;
      const p = await person(subject);
      await fill(p, lower + 1);
      await topUp(stack, p.userId, 5n * DOLLAR);
      await assignPlan(stack, p.userId, subject.down);
      const next = await p.svc.admit({
        userId: p.userId,
        requestId: 'downgraded',
        confirmedPaid: false,
      });
      expect(next.outcome, 'the smaller cap applies at once').toBe(Outcome.NEEDS_CONSENT);
      expect(next.limit).toBe(lower);
      await balanced(p.userId, 0n);
      notes.push(
        `down to ${subject.down}: cap ${String(lower)} applies at once, ${String(lower + 1)} used so the next asks for $1`,
      );
    }
    return notes.length === 0 ? { na: 'no plan above or below' } : { detail: notes.join('; ') };
  });

  cell('two starts at the same moment', async (subject) => {
    const cap = limited(subject);
    const same = await person(subject);
    const twins = await Promise.all(
      Array.from({ length: 6 }, () =>
        same.svc.admit({ userId: same.userId, requestId: 'twin', confirmedPaid: false }),
      ),
    );
    expect(twins.every((t) => t.outcome === exemptOrIncluded(subject))).toBe(true);
    expect(
      twins.every((t) => t.used === 1),
      'one id is one hold',
    ).toBe(true);
    if (cap === null) {
      const p = await person(subject);
      const pair = await Promise.all(
        ['x', 'y'].map((id) =>
          p.svc.admit({ userId: p.userId, requestId: id, confirmedPaid: false }),
        ),
      );
      expect(pair.map((a) => a.outcome)).toEqual([
        exemptOrIncluded(subject),
        exemptOrIncluded(subject),
      ]);
      await balanced(p.userId, 0n);
      return {
        detail: '6 parallel with one id = 1 hold; 2 different ids = 2 jobs (no cap to race)',
      };
    }
    const racer = await person(subject);
    await fill(racer, cap - 1);
    const race = await Promise.all(
      ['x', 'y', 'z'].map((id) =>
        racer.svc.admit({ userId: racer.userId, requestId: id, confirmedPaid: false }),
      ),
    );
    expect(race.filter((a) => a.outcome === Outcome.INCLUDED)).toHaveLength(1);
    expect((await racer.svc.snapshot(racer.userId)).used).toBe(cap);
    // Credit for exactly one extra job, cap full: two consenting starts can only buy one.
    const buyer = await person(subject);
    await fill(buyer, cap);
    await emptyWallet(stack, buyer.userId);
    await topUp(stack, buyer.userId, priceNow());
    const buys = await Promise.all(
      ['p', 'q'].map((id) =>
        buyer.svc.admit({ userId: buyer.userId, requestId: id, confirmedPaid: true }),
      ),
    );
    expect(buys.filter((a) => a.outcome === Outcome.PAID)).toHaveLength(1);
    expect(buys.filter((a) => a.outcome === Outcome.REFUSED)).toHaveLength(1);
    expect(await available(stack, buyer.userId)).toBe(0n);
    const won = buys[0]?.outcome === Outcome.PAID ? 'p' : 'q';
    await buyer.svc.settle({ userId: buyer.userId, requestId: won, settlement: Settle.CONSUME });
    await balanced(buyer.userId, priceNow());
    await balanced(racer.userId, 0n);
    return {
      detail:
        '6 parallel same id = 1 hold; 3 ids for the last slot = exactly 1 INCLUDED; 2 consenting starts with credit for one = 1 PAID + 1 REFUSED, wallet 0, never negative',
    };
  });

  cell(
    'price changed between consent and start',
    async (subject) => {
      const cap = limited(subject);
      if (cap === null) return { na: 'no cap, so no price is ever shown' };
      try {
        const p = await person(subject);
        await fill(p, cap);
        await topUp(stack, p.userId, 10n * DOLLAR);
        const before = await available(stack, p.userId);
        const quoted = await p.svc.admit({
          userId: p.userId,
          requestId: 'rise',
          confirmedPaid: false,
        });
        expect(quoted.priceMicroUsd).toBe(Number(DOLLAR));
        settings[PRICE_KEY] = 1_500_000;
        const asked = await p.svc.admit({
          userId: p.userId,
          requestId: 'rise',
          confirmedPaid: true,
        });
        expect(asked.outcome, 'a price that rose asks again').toBe(Outcome.NEEDS_CONSENT);
        expect(asked.priceMicroUsd).toBe(1_500_000);
        expect(await available(stack, p.userId), 'nothing was charged at the new price').toBe(
          before,
        );
        const agreed = await p.svc.admit({
          userId: p.userId,
          requestId: 'rise',
          confirmedPaid: true,
        });
        expect(agreed.outcome).toBe(Outcome.PAID);
        expect(await available(stack, p.userId)).toBe(before - 1_500_000n);

        settings[PRICE_KEY] = 1_000_000;
        await p.svc.admit({ userId: p.userId, requestId: 'fall', confirmedPaid: false });
        settings[PRICE_KEY] = 500_000;
        const mid = await available(stack, p.userId);
        const cheaper = await p.svc.admit({
          userId: p.userId,
          requestId: 'fall',
          confirmedPaid: true,
        });
        expect(cheaper.outcome).toBe(Outcome.PAID);
        expect(await available(stack, p.userId), 'a price that fell charges the lower price').toBe(
          mid - 500_000n,
        );
        for (const id of ['rise', 'fall'])
          await p.svc.settle({ userId: p.userId, requestId: id, settlement: Settle.CONSUME });
        await balanced(p.userId, 2_000_000n);
      } finally {
        Reflect.deleteProperty(settings, PRICE_KEY);
      }
      return {
        detail:
          'quoted $1.00, raised to $1.50: asked again, nothing charged, then charged $1.50; quoted $1.00, cut to $0.50: charged $0.50 (never more than shown)',
      };
    },
    (s) => s.kind !== 'admin',
  );

  cell(
    'a price set on the plan (B2)',
    async (subject) => {
      const cap = limited(subject);
      if (cap === null) return { na: 'no cap, so no price is ever shown' };
      const slug = subject.kind === 'trial' ? 'free' : (subject.slug as string);
      const own = 2_000_000n;
      requireRow(
        await stack.prisma.orm.public.Plan.where({ slug }).updateFirst({
          deepResearchOveragePriceMicroUsd: Number(own),
        }),
        'Plan',
      );
      try {
        const p = await person(subject);
        await fill(p, cap);
        await topUp(stack, p.userId, 10n * DOLLAR);
        const before = await available(stack, p.userId);
        const asked = await p.svc.admit({
          userId: p.userId,
          requestId: 'dear',
          confirmedPaid: false,
        });
        expect(asked).toMatchObject({ outcome: Outcome.NEEDS_CONSENT, priceMicroUsd: Number(own) });
        const paid = await p.svc.admit({
          userId: p.userId,
          requestId: 'dear',
          confirmedPaid: true,
        });
        expect(paid.outcome).toBe(Outcome.PAID);
        expect(await available(stack, p.userId)).toBe(before - own);
        await p.svc.settle({ userId: p.userId, requestId: 'dear', settlement: Settle.RELEASE });
        expect(await available(stack, p.userId), 'the refund is the price that was charged').toBe(
          before,
        );
        await balanced(p.userId, 0n);
        const view = await p.svc.snapshot(p.userId);
        expect(view.priceMicroUsd).toBe(Number(own));
      } finally {
        requireRow(
          await stack.prisma.orm.public.Plan.where({ slug }).updateFirst({
            deepResearchOveragePriceMicroUsd: null,
          }),
          'Plan',
        );
      }
      return {
        detail:
          'plan price $2.00 over the global $1.00: quoted $2.00, charged $2.00, refunded $2.00, usage snapshot shows $2.00',
      };
    },
    (s) => s.kind !== 'admin',
  );

  cell('a bought budget (DR-101)', async (subject) => {
    const p = await person(subject);
    const budget = 3n * DOLLAR;
    const buy = (requestId: string, confirmedPaid: boolean) =>
      p.svc.admit({
        userId: p.userId,
        requestId,
        confirmedPaid,
        budgetMicroUsd: Number(budget),
      });
    if (subject.kind === 'admin') {
      expect((await buy('b', true)).outcome).toBe(Outcome.EXEMPT);
      await balanced(p.userId, 0n);
      return { detail: 'the budget is ignored: EXEMPT, no money moved' };
    }
    settings[MARGIN_KEY] = 2_500;
    try {
      await topUp(stack, p.userId, 10n * DOLLAR);
      const before = await available(stack, p.userId);
      const quote = await buy('used', false);
      expect(quote).toMatchObject({ outcome: Outcome.NEEDS_CONSENT, used: 0 });
      expect(await available(stack, p.userId), 'a quote moves nothing').toBe(before);
      const paid = await buy('used', true);
      expect(paid).toMatchObject({
        outcome: Outcome.PAID,
        used: 0,
        budgetMicroUsd: Number(budget),
        maxCostMicroUsd: 2_400_000,
      });
      expect(await available(stack, p.userId)).toBe(before - budget);
      const end = {
        userId: p.userId,
        requestId: 'used',
        settlement: Settle.CONSUME,
        spentMicroUsd: 1_000_000,
      };
      expect(await p.svc.settle(end)).toMatchObject({
        applied: true,
        refundedMicroUsd: 1_750_000,
      });
      expect(await p.svc.settle(end)).toMatchObject({
        applied: false,
        refundedMicroUsd: 1_750_000,
      });
      expect((await buy('undelivered', true)).outcome).toBe(Outcome.PAID);
      expect(
        await p.svc.settle({
          userId: p.userId,
          requestId: 'undelivered',
          settlement: Settle.RELEASE,
        }),
      ).toMatchObject({ applied: true, refundedMicroUsd: Number(budget) });
      expect(await available(stack, p.userId)).toBe(before - 1_250_000n);
      await balanced(p.userId, 1_250_000n);
    } finally {
      Reflect.deleteProperty(settings, MARGIN_KEY);
    }
    return {
      detail:
        'quoted, then the whole budget charged, no included slot used; spend plus margin kept and the rest returned once; an undelivered job returned in full',
    };
  });

  cell('replayed request', async (subject) => {
    const paid = limited(subject) !== null;
    const p = await person(subject);
    await startJob(subject, p, 'job', paid);
    const again = await p.svc.admit({ userId: p.userId, requestId: 'job', confirmedPaid: paid });
    expect(again.outcome).toBe(paid ? Outcome.PAID : exemptOrIncluded(subject));
    await p.svc.settle({ userId: p.userId, requestId: 'job', settlement: Settle.CONSUME });
    const afterSettle = await p.svc.admit({
      userId: p.userId,
      requestId: 'job',
      confirmedPaid: paid,
    });
    expect(afterSettle.outcome).toBe(again.outcome);
    const second = await p.svc.settle({
      userId: p.userId,
      requestId: 'job',
      settlement: Settle.CONSUME,
    });
    expect(second.applied).toBe(false);
    const view = await p.svc.snapshot(p.userId);
    expect(view.used).toBe(paid ? (limited(subject) as number) : 1);
    await balanced(p.userId, paid ? priceNow() : 0n);
    return {
      detail: `admit twice, settle, admit and settle again: one ${paid ? 'charge' : 'hold'}, the same answer every time`,
    };
  });

  cell('Free guards', async (subject) => {
    if (subject.kind === 'admin') return { na: 'an administrator is exempt from every guard' };
    const unverified = await createUser(stack, { verified: false });
    await assignPlan(stack, unverified, subject.slug as string);
    const young = await createUser(stack, { ageDays: 0 });
    await assignPlan(stack, young, subject.slug as string);
    const svc = stack.build(settings);
    const a = await svc.admit({ userId: unverified, requestId: 'g', confirmedPaid: false });
    const b = await svc.admit({ userId: young, requestId: 'g', confirmedPaid: false });
    const guarded = subject.slug === 'free' || subject.kind === 'trial';
    if (guarded) {
      expect(a).toMatchObject({ outcome: Outcome.REFUSED, reason: Reason.EMAIL_NOT_VERIFIED });
      expect(b).toMatchObject({ outcome: Outcome.REFUSED, reason: Reason.ACCOUNT_TOO_NEW });
      await balanced(unverified, 0n);
      return {
        detail:
          'unverified email REFUSED EMAIL_NOT_VERIFIED; account under 24h REFUSED ACCOUNT_TOO_NEW; nothing held',
      };
    }
    expect([a.outcome, b.outcome]).toEqual([Outcome.INCLUDED, Outcome.INCLUDED]);
    return { detail: 'a paid plan has no Free guard: both admitted' };
  });

  it('writes a table of every cell (the QA record quotes it)', () => {
    expect(rows.length).toBeGreaterThan(0);
  });
});
