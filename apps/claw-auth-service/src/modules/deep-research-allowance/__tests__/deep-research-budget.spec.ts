// ADR-311: the money cap of one job comes from the plan, and a user can buy one extra job with a budget. Every
// money path of that purchase: held at start, spend to the cap, the unused part returned, nothing used or no
// report returns all of it, a double press or a parallel settlement moves money once, credit 0 and a budget
// outside the registry's range are refused by the server.
import {
  DeepResearchSettlement,
  DeepResearchAdmissionOutcome as Outcome,
  DeepResearchAdmissionReason as Reason,
  UserRole,
} from '@claw/shared-types';

import { DeepResearchAdmissionState } from '../../../generated/prisma';
import { authSettingsRegistry } from '../../tunable-settings/settings/auth.settings';
import {
  buildHarness,
  DOLLAR,
  type Harness,
  type HarnessOptions,
  NOW,
} from './deep-research-allowance.fixture';
import {
  budgetInRange,
  budgetKeep,
  budgetSpendCap,
  toBudgetTerms,
  toDeepResearchPlanFacts,
} from '../utilities/deep-research-decision.utility';

const { settings } = authSettingsRegistry;
const MARGIN_KEY = settings.deepResearchBudgetMarginBps.key;
const MIN_KEY = settings.deepResearchBudgetMinMicroUsd.key;
const MAX_KEY = settings.deepResearchBudgetMaxMicroUsd.key;
const MARGIN = 1060n;
const WHOLE = 10_000n;
const PLAN_CAP = 2_000_000;

type BudgetRow = { budgetMicroUsd?: bigint | null; budgetMarginBps?: number | null };

/** The shared fixture's fakes do not know the budget columns or `refundUnused`; this adds them, same rules. */
function withBudget(options: HarnessOptions = {}, planCap: number | null = PLAN_CAP): Harness {
  const h = buildHarness(options);
  const planRow = (id: string, isTrial: boolean, isDefault: boolean): Record<string, unknown> => ({
    id,
    isDefault,
    isTrial,
    deepResearchJobsPerMonth: options.plan?.limit === undefined ? 5 : options.plan.limit,
    deepResearchJobSize: 'STANDARD',
    deepResearchMaxCostMicroUsdPerJob: planCap,
  });
  h.plans.findEffectiveForUser.mockImplementation(async () =>
    planRow(
      options.plan?.id ?? 'plan-1',
      options.plan?.isTrial ?? false,
      options.plan?.isDefault ?? false,
    ),
  );
  const markActive = h.admissions.markActive.getMockImplementation();
  h.admissions.markActive.mockImplementation(async (claim, data) => {
    const done = (await markActive?.(claim, data)) ?? false;
    const row = h.rows.find((r) => r.id === claim.id) as (typeof h.rows)[number] & BudgetRow;
    if (done) {
      row.budgetMicroUsd = (data['budgetMicroUsd'] as bigint | undefined) ?? null;
      row.budgetMarginBps = (data['budgetMarginBps'] as number | undefined) ?? null;
    }
    return done;
  });
  (h.credit as unknown as Record<string, unknown>)['refundUnused'] = refundUnused(h);
  return h;
}

/** The ledger's rule: one refund per charge, whatever the number of callers. */
function refundUnused(h: Harness): ReturnType<typeof vi.fn> {
  return vi.fn(async (input: { creditRequestIds: readonly string[]; keepMicroUsd: bigint }) => {
    await Promise.resolve();
    const [charge = ''] = input.creditRequestIds;
    const paid = h.charged.get(charge) ?? 0n;
    const back = paid - input.keepMicroUsd;
    if (!h.refunded.has(charge)) {
      h.refunded.add(charge);
      h.wallet.available += back;
    }
    return { pending: false, refundedMicroUsd: paid - input.keepMicroUsd };
  });
}

const buy = (
  requestId: string,
  budgetMicroUsd: number,
  confirmedPaid = true,
  userId = 'u1',
): { userId: string; requestId: string; confirmedPaid: boolean; budgetMicroUsd: number } => ({
  userId,
  requestId,
  confirmedPaid,
  budgetMicroUsd,
});

const settle = (
  h: Harness,
  requestId: string,
  settlement: DeepResearchSettlement,
  spentMicroUsd?: number,
): ReturnType<Harness['service']['settle']> =>
  h.service.settle(
    {
      userId: 'u1',
      requestId,
      settlement,
      ...(spentMicroUsd === undefined ? {} : { spentMicroUsd }),
    },
    NOW,
  );

const keepFor = (spent: bigint, budget: bigint, margin = MARGIN): bigint => {
  const grown = (spent * (WHOLE + margin) + WHOLE - 1n) / WHOLE;
  return grown < budget ? grown : budget;
};

describe('the per-job money cap on the allowance answer', () => {
  it('returns the plan cap on an included job', async () => {
    const h = withBudget();

    const result = await h.service.admit(
      { userId: 'u1', requestId: 'r1', confirmedPaid: false },
      NOW,
    );

    expect(result).toMatchObject({
      outcome: Outcome.INCLUDED,
      maxCostMicroUsd: PLAN_CAP,
      budgetMicroUsd: null,
    });
  });

  it('returns null when the plan sets no cap, so the bounds row decides', async () => {
    const h = withBudget({}, null);

    const result = await h.service.admit(
      { userId: 'u1', requestId: 'r1', confirmedPaid: false },
      NOW,
    );

    expect(result.maxCostMicroUsd).toBeNull();
  });

  it('never caps an administrator', async () => {
    const h = withBudget({ role: UserRole.ADMIN });

    const result = await h.service.admit(
      { userId: 'u1', requestId: 'r1', confirmedPaid: false },
      NOW,
    );

    expect(result).toMatchObject({ outcome: Outcome.EXEMPT, maxCostMicroUsd: null });
  });

  it('gives a trial the Free plan cap, not the trialled plan cap', () => {
    const trial = {
      id: 't',
      isDefault: false,
      isTrial: true,
      deepResearchJobsPerMonth: 99,
      deepResearchJobSize: 'LARGE',
      deepResearchMaxCostMicroUsdPerJob: 9_000_000,
    };
    const free = {
      id: 'f',
      isDefault: true,
      isTrial: false,
      deepResearchJobsPerMonth: 2,
      deepResearchJobSize: 'STANDARD',
      deepResearchMaxCostMicroUsdPerJob: 1_000_000,
    };

    expect(toDeepResearchPlanFacts(trial, free)).toMatchObject({
      limit: 2,
      maxCostMicroUsd: 1_000_000,
    });
  });

  it.each([0, -5, 1.5, Number.NaN])('reads a cap of %s as none set', (cap) => {
    const plan = {
      id: 'p',
      isDefault: false,
      isTrial: false,
      deepResearchJobsPerMonth: 1,
      deepResearchJobSize: 'STANDARD',
      deepResearchMaxCostMicroUsdPerJob: cap,
    };

    expect(toDeepResearchPlanFacts(plan, null)?.maxCostMicroUsd).toBeNull();
  });

  it('carries the picker range and the plan cap as its default on the snapshot', async () => {
    const h = withBudget();

    const snapshot = await h.service.snapshot('u1', NOW);

    expect(snapshot.maxCostMicroUsdPerJob).toBe(PLAN_CAP);
    expect(snapshot.budget).toEqual({
      minMicroUsd: settings.deepResearchBudgetMinMicroUsd.default,
      maxMicroUsd: settings.deepResearchBudgetMaxMicroUsd.default,
      defaultMicroUsd: settings.deepResearchBudgetMinMicroUsd.default,
    });
  });

  it('gives a customer the range only: no margin, and a default that never follows a plan cap', () => {
    const range = { minMicroUsd: 1_000_000, maxMicroUsd: 20_000_000, marginBps: 1060 };

    expect(toBudgetTerms(range)).toEqual({
      minMicroUsd: 1_000_000,
      maxMicroUsd: 20_000_000,
      defaultMicroUsd: 1_000_000,
    });
  });
});

describe('buying one extra job with a budget: the hold', () => {
  it('takes the whole budget from credit, lets the job spend the budget less the margin, and says so', async () => {
    const h = withBudget({ creditMicroUsd: 10n * DOLLAR });

    const result = await h.service.admit(buy('b1', 5_000_000), NOW);

    expect(result).toMatchObject({
      outcome: Outcome.PAID,
      priceMicroUsd: 5_000_000,
      budgetMicroUsd: 5_000_000,
      maxCostMicroUsd: Number((5_000_000n * WHOLE) / (WHOLE + MARGIN)),
    });
    expect(h.wallet.available).toBe(5n * DOLLAR);
    expect([...h.charged.values()]).toEqual([5n * DOLLAR]);
    // The internal answer keeps the job's spending cap (research-service needs it) and never carries the margin.
    expect(result.maxCostMicroUsd).toBeGreaterThan(0);
    expect(JSON.stringify(result)).not.toMatch(/marginBps/iu);
  });

  it('freezes the margin on the row, so a setting changed mid-job cannot move what was bought', async () => {
    const h = withBudget({ creditMicroUsd: 10n * DOLLAR });
    await h.service.admit(buy('b1', 5_000_000), NOW);
    h.setSetting(MARGIN_KEY, 4000);

    const again = await h.service.admit(buy('b1', 5_000_000), NOW);

    expect((h.rows[0] as BudgetRow).budgetMarginBps).toBe(1060);
    expect(again.maxCostMicroUsd).toBe(Number((5_000_000n * WHOLE) / (WHOLE + MARGIN)));
  });

  it('never takes an included slot, even when slots are left: it is an extra job', async () => {
    const h = withBudget({ creditMicroUsd: 3n * DOLLAR, plan: { limit: 5 } });

    const result = await h.service.admit(buy('b1', 1_000_000), NOW);

    expect(result.outcome).toBe(Outcome.PAID);
    expect(h.usage.reserveWithinCaps).not.toHaveBeenCalled();
    expect(h.usages).toHaveLength(0);
  });

  it('asks first when the user has not agreed, and holds nothing', async () => {
    const h = withBudget({ creditMicroUsd: 10n * DOLLAR });

    const result = await h.service.admit(buy('b1', 5_000_000, false), NOW);

    expect(result).toMatchObject({ outcome: Outcome.NEEDS_CONSENT, priceMicroUsd: 5_000_000 });
    expect(h.credit.charge).not.toHaveBeenCalled();
    expect(h.wallet.available).toBe(10n * DOLLAR);
  });

  it('charges once when the same purchase is pressed twice, in a row or at the same moment', async () => {
    const h = withBudget({ creditMicroUsd: 10n * DOLLAR });

    const [first, second] = await Promise.all([
      h.service.admit(buy('b1', 2_000_000), NOW),
      h.service.admit(buy('b1', 2_000_000), NOW),
    ]);
    const third = await h.service.admit(buy('b1', 2_000_000), NOW);

    expect([first.outcome, second.outcome, third.outcome]).toEqual([
      Outcome.PAID,
      Outcome.PAID,
      Outcome.PAID,
    ]);
    expect(h.charged.size).toBe(1);
    expect(h.wallet.available).toBe(8n * DOLLAR);
  });

  it('answers a replay with a different budget by the one already bought', async () => {
    const h = withBudget({ creditMicroUsd: 30n * DOLLAR });
    await h.service.admit(buy('b1', 2_000_000), NOW);

    const replay = await h.service.admit(buy('b1', 15_000_000), NOW);

    expect(replay).toMatchObject({ outcome: Outcome.PAID, budgetMicroUsd: 2_000_000 });
    expect(h.wallet.available).toBe(28n * DOLLAR);
  });

  it.each([
    ['below the least', 999_999],
    ['one micro-dollar above the most', 20_000_001],
    ['far above the most', 9_000_000_000_000],
    ['a fraction', 1_500_000.5],
  ])('refuses a budget %s, holds nothing and writes no row', async (_name, budget) => {
    const h = withBudget({ creditMicroUsd: 100n * DOLLAR });

    const result = await h.service.admit(buy('b1', budget), NOW);

    expect(result).toMatchObject({ outcome: Outcome.REFUSED, reason: Reason.BUDGET_OUT_OF_RANGE });
    expect(h.credit.charge).not.toHaveBeenCalled();
    expect(h.rows).toHaveLength(0);
    expect(h.wallet.available).toBe(100n * DOLLAR);
  });

  it('takes both ends of the range', async () => {
    const h = withBudget({ creditMicroUsd: 100n * DOLLAR });

    const least = await h.service.admit(buy('lo', 1_000_000), NOW);
    const most = await h.service.admit(buy('hi', 20_000_000), NOW);

    expect([least.outcome, most.outcome]).toEqual([Outcome.PAID, Outcome.PAID]);
  });

  it('follows the registry when the administrator moves the range', async () => {
    const h = withBudget({ creditMicroUsd: 100n * DOLLAR });
    h.setSetting(MIN_KEY, 2_000_000);
    h.setSetting(MAX_KEY, 3_000_000);

    expect((await h.service.admit(buy('a', 1_500_000), NOW)).reason).toBe(
      Reason.BUDGET_OUT_OF_RANGE,
    );
    expect((await h.service.admit(buy('b', 3_000_001), NOW)).reason).toBe(
      Reason.BUDGET_OUT_OF_RANGE,
    );
    expect((await h.service.admit(buy('c', 2_500_000), NOW)).outcome).toBe(Outcome.PAID);
  });

  it('refuses every budget when the registry range is upside down', () => {
    expect(
      budgetInRange(2_000_000, { minMicroUsd: 5_000_000, maxMicroUsd: 1_000_000, marginBps: 0 }),
    ).toBe(false);
  });

  it('refuses with the existing "no credit or monthly limit" answer when credit is 0', async () => {
    const h = withBudget({ creditMicroUsd: 0n });

    const result = await h.service.admit(buy('b1', 1_000_000), NOW);

    expect(result).toMatchObject({ outcome: Outcome.REFUSED, reason: Reason.NO_CREDIT_OR_LIMIT });
    expect(h.rows).toHaveLength(0);
  });

  it('refuses when credit is below the budget, and charges nothing', async () => {
    const h = withBudget({ creditMicroUsd: 4_999_999n });

    const result = await h.service.admit(buy('b1', 5_000_000), NOW);

    expect(result).toMatchObject({ outcome: Outcome.REFUSED, reason: Reason.NO_CREDIT_OR_LIMIT });
    expect(h.wallet.available).toBe(4_999_999n);
  });

  it('refuses a budget for a plan that is switched off, an unverified account and a new account', async () => {
    const off = withBudget({ creditMicroUsd: 9n * DOLLAR, plan: { limit: 0 } });
    expect((await off.service.admit(buy('b1', 1_000_000), NOW)).reason).toBe(Reason.PLAN_OFF);

    const unverified = withBudget({
      creditMicroUsd: 9n * DOLLAR,
      plan: { isDefault: true },
      emailVerified: false,
    });
    expect((await unverified.service.admit(buy('b1', 1_000_000), NOW)).reason).toBe(
      Reason.EMAIL_NOT_VERIFIED,
    );

    const fresh = withBudget({
      creditMicroUsd: 9n * DOLLAR,
      plan: { isDefault: true },
      accountAgeHours: 1,
    });
    expect((await fresh.service.admit(buy('b1', 1_000_000), NOW)).reason).toBe(
      Reason.ACCOUNT_TOO_NEW,
    );
  });

  it('ignores a budget sent for an administrator: nothing is charged', async () => {
    const h = withBudget({ role: UserRole.ADMIN });

    const result = await h.service.admit(buy('b1', 5_000_000), NOW);

    expect(result.outcome).toBe(Outcome.EXEMPT);
    expect(h.credit.charge).not.toHaveBeenCalled();
  });

  it('keeps a flat-price job exactly as it was when no budget is sent (jobs already held)', async () => {
    const h = withBudget({ creditMicroUsd: 3n * DOLLAR, plan: { limit: 0 + 1 } });
    await h.service.admit({ userId: 'u1', requestId: 'inc', confirmedPaid: false }, NOW);

    const asked = await h.service.admit(
      { userId: 'u1', requestId: 'flat', confirmedPaid: false },
      NOW,
    );
    const paid = await h.service.admit(
      { userId: 'u1', requestId: 'flat', confirmedPaid: true },
      NOW,
    );

    expect(asked.outcome).toBe(Outcome.NEEDS_CONSENT);
    expect(paid).toMatchObject({
      outcome: Outcome.PAID,
      priceMicroUsd: 1_000_000,
      budgetMicroUsd: null,
    });
    expect(await settle(h, 'flat', DeepResearchSettlement.CONSUME, 10)).toMatchObject({
      refundedMicroUsd: 0,
    });
  });
});

describe('buying one extra job with a budget: the end of the job', () => {
  const BUDGET = 5_000_000;
  const bought = async (credit = 10n * DOLLAR): Promise<Harness> => {
    const h = withBudget({ creditMicroUsd: credit });
    await h.service.admit(buy('b1', BUDGET), NOW);
    return h;
  };

  it('returns what the job did not use: the budget less the spend and the margin on it', async () => {
    const h = await bought();
    const spent = 2_000_000n;

    const result = await settle(h, 'b1', DeepResearchSettlement.CONSUME, Number(spent));

    const keep = keepFor(spent, BigInt(BUDGET));
    expect(keep).toBe(2_212_000n);
    expect(result).toMatchObject({
      applied: true,
      state: DeepResearchAdmissionState.CONSUMED,
      refundedMicroUsd: Number(BigInt(BUDGET) - keep),
    });
    expect(h.wallet.available).toBe(10n * DOLLAR - keep);
  });

  it('returns nothing when the job spent up to its cap (the whole budget is used)', async () => {
    const h = await bought();
    const cap = budgetSpendCap(BigInt(BUDGET), 1060);

    const result = await settle(h, 'b1', DeepResearchSettlement.CONSUME, cap);

    expect(result.refundedMicroUsd).toBeLessThanOrEqual(1);
    expect(h.wallet.available).toBeGreaterThanOrEqual(5n * DOLLAR);
    expect(h.wallet.available).toBeLessThanOrEqual(5n * DOLLAR + 1n);
  });

  it('never charges more than the budget, whatever the spend reported', async () => {
    const h = await bought();

    const result = await settle(h, 'b1', DeepResearchSettlement.CONSUME, 900_000_000);

    expect(result.refundedMicroUsd).toBe(0);
    expect(h.wallet.available).toBe(5n * DOLLAR);
  });

  it('keeps the whole budget when CONSUME carries no spend (an older caller never over-refunds)', async () => {
    const h = await bought();

    const result = await settle(h, 'b1', DeepResearchSettlement.CONSUME);

    expect(result.refundedMicroUsd).toBe(0);
    expect(h.wallet.available).toBe(5n * DOLLAR);
  });

  it('returns the whole budget when the job delivered no report (RELEASE)', async () => {
    const h = await bought();

    const result = await settle(h, 'b1', DeepResearchSettlement.RELEASE);

    expect(result).toMatchObject({
      state: DeepResearchAdmissionState.RELEASED,
      refundedMicroUsd: BUDGET,
    });
    expect(h.wallet.available).toBe(10n * DOLLAR);
  });

  it('returns the whole budget when the job is cancelled before its first search', async () => {
    const h = await bought();

    await settle(h, 'b1', DeepResearchSettlement.RELEASE, 0);

    expect(h.wallet.available).toBe(10n * DOLLAR);
  });

  it('returns the unused part once when CONSUME is repeated or arrives twice at the same moment', async () => {
    const h = await bought();

    const [a, b] = await Promise.all([
      settle(h, 'b1', DeepResearchSettlement.CONSUME, 1_000_000),
      settle(h, 'b1', DeepResearchSettlement.CONSUME, 1_000_000),
    ]);
    const c = await settle(h, 'b1', DeepResearchSettlement.CONSUME, 4_000_000);

    const expected = Number(BigInt(BUDGET) - keepFor(1_000_000n, BigInt(BUDGET)));
    expect([a.refundedMicroUsd, b.refundedMicroUsd, c.refundedMicroUsd]).toEqual([
      expected,
      expected,
      expected,
    ]);
    expect(h.wallet.available).toBe(10n * DOLLAR - keepFor(1_000_000n, BigInt(BUDGET)));
  });

  it('answers a later CONSUME with a different spend by the first one, never refunding twice', async () => {
    const h = await bought();
    await settle(h, 'b1', DeepResearchSettlement.CONSUME, 4_000_000);

    const later = await settle(h, 'b1', DeepResearchSettlement.CONSUME, 0);

    const firstRefund = Number(BigInt(BUDGET) - keepFor(4_000_000n, BigInt(BUDGET)));
    expect(later.refundedMicroUsd).toBe(firstRefund);
    expect(h.wallet.available).toBe(10n * DOLLAR - keepFor(4_000_000n, BigInt(BUDGET)));
  });

  it("uses the margin frozen at purchase, not today's setting", async () => {
    const h = await bought();
    h.setSetting(MARGIN_KEY, 5000);

    await settle(h, 'b1', DeepResearchSettlement.CONSUME, 2_000_000);

    expect(h.wallet.available).toBe(10n * DOLLAR - keepFor(2_000_000n, BigInt(BUDGET), 1060n));
  });

  it('records a 0 refund once so a later settlement can never refund', async () => {
    const h = await bought();
    await settle(h, 'b1', DeepResearchSettlement.CONSUME, 900_000_000);

    expect(h.rows[0]?.refundedMicroUsd).toBe(0n);
  });

  it('says the refund is pending (and moves nothing) while the charge is still open', async () => {
    const h = await bought();
    (
      h.credit as unknown as { refundUnused: ReturnType<typeof vi.fn> }
    ).refundUnused.mockResolvedValueOnce({
      pending: true,
      refundedMicroUsd: 0n,
    });

    const result = await settle(h, 'b1', DeepResearchSettlement.CONSUME, 1_000_000);

    expect(result.refundPending).toBe(true);
    expect(h.rows[0]?.refundedMicroUsd).toBeNull();
  });

  it('does not touch an included job at settlement even when a spend is sent', async () => {
    const h = withBudget();
    await h.service.admit({ userId: 'u1', requestId: 'inc', confirmedPaid: false }, NOW);

    const result = await settle(h, 'inc', DeepResearchSettlement.CONSUME, 500_000);

    expect(result.refundedMicroUsd).toBe(0);
    expect(h.credit.refund).not.toHaveBeenCalled();
  });
});

describe('the budget arithmetic', () => {
  it.each([
    [1_000_000n, 904_159],
    [5_000_000n, 4_520_795],
    [20_000_000n, 18_083_182],
  ])('lets a %s budget spend %s (budget over 1.106, rounded down)', (budget, cap) => {
    expect(budgetSpendCap(budget, 1060)).toBe(cap);
  });

  it('never lets the cap plus its margin exceed the budget', () => {
    for (const budget of [1_000_000n, 1_234_567n, 20_000_000n]) {
      const cap = BigInt(budgetSpendCap(budget, 1060));
      expect(budgetKeep(budget, cap, 1060)).toBeLessThanOrEqual(budget);
    }
  });

  it('rounds the kept amount up and clamps it at the budget', () => {
    expect(budgetKeep(5_000_000n, 1n, 1060)).toBe(2n);
    expect(budgetKeep(5_000_000n, 0n, 1060)).toBe(0n);
    expect(budgetKeep(5_000_000n, 99_999_999n, 1060)).toBe(5_000_000n);
  });

  it('sells at cost when the margin is 0', () => {
    expect(budgetSpendCap(5_000_000n, 0)).toBe(5_000_000);
    expect(budgetKeep(5_000_000n, 3_000_000n, 0)).toBe(3_000_000n);
  });
});

// The budget rules as they are today, number by number, so that changing any of them is a deliberate act.
describe('the budget rules as they are today (DR-101)', () => {
  it.each([
    [0, 3_000_000],
    [1_000, 2_727_272],
    [2_500, 2_400_000],
    [5_000, 2_000_000],
  ])('at %s basis points a 3,000,000 budget lets the job spend %s', (margin, cap) => {
    expect(budgetSpendCap(3_000_000n, margin)).toBe(cap);
  });

  it.each([
    [1_000_000n, 2_500, 1_250_000n],
    [1_000_001n, 2_500, 1_250_002n],
    [2_399_999n, 2_500, 2_999_999n],
    [2_400_000n, 2_500, 3_000_000n],
    [2_400_001n, 2_500, 3_000_000n],
    [1_000_000n, 5_000, 1_500_000n],
  ])(
    'a job that spent %s at %s basis points keeps %s of a 3,000,000 budget',
    (spent, margin, keep) => {
      expect(budgetKeep(3_000_000n, spent, margin)).toBe(keep);
    },
  );

  it('accepts a margin setting from 0 to 5000 basis points and no more', () => {
    expect(settings.deepResearchBudgetMarginBps).toMatchObject({ min: 0, max: 5_000 });
  });

  it('keeps only the spend for a bought budget whose row has no stored margin', async () => {
    const h = withBudget({ creditMicroUsd: 10n * DOLLAR });
    await h.service.admit(buy('b1', 5_000_000), NOW);
    (h.rows[0] as BudgetRow).budgetMarginBps = null;

    const result = await settle(h, 'b1', DeepResearchSettlement.CONSUME, 2_000_000);

    expect(result.refundedMicroUsd).toBe(3_000_000);
    expect(h.wallet.available).toBe(8n * DOLLAR);
  });
});
