// The wallet rule through the real allowance service, in memory: who may start, what is frozen, and what a cancel, a
// delivered report, a failed option and a weak report cost. Every number here is made up.
// The same money on a real PostgreSQL: deep-research-wallet.postgres.spec.ts.
import {
  DeepResearchSettleCause as Cause,
  type DeepResearchLineFacts,
  DeepResearchPriceLineKey as Key,
  DeepResearchAdmissionOutcome as Outcome,
  DeepResearchPricePolicyVersion as Policy,
  DeepResearchAdmissionReason as Reason,
  DeepResearchSettlement as Settle,
  DeepResearchEligibilityReason as Why,
} from '@claw/shared-types';

import {
  ask,
  buildHarness,
  DOLLAR,
  type Harness,
  type HarnessOptions,
  NOW,
  WALLET_SETTINGS,
} from './deep-research-allowance.fixture';
import { topUpRangeOf } from '../utilities/deep-research-quote.utility';

const V2 = Policy.ACCEPTED_LIMIT;
const START = 20n * DOLLAR;
const BUDGET = 5_000_000;
const VIDEO = { key: Key.AUDIOVISUAL_VIDEO, priceMicroUsd: 1_000_000, plannedUnits: 10 };
const LANGUAGES = { key: Key.EXTRA_LANGUAGES, priceMicroUsd: 1_000_000, plannedUnits: 4 };

const build = (options: HarnessOptions = {}): Harness =>
  buildHarness({
    creditMicroUsd: START,
    implemented: [Policy.INCLUDED_OR_BOUGHT, V2],
    ...options,
    settings: { ...WALLET_SETTINGS, ...options.settings },
  });
const start = (over: Record<string, unknown> = {}) => ({
  ...ask('job', true),
  pricePolicyVersion: V2,
  budgetMicroUsd: BUDGET,
  options: [VIDEO, LANGUAGES],
  ...over,
});
/** `dollars` is the customer price of the work; the platform's cost of it is three quarters. */
const used = (key: Key, dollars: number, counted = 10, done = counted): DeepResearchLineFacts => ({
  key,
  usedCostMicroUsd: Math.round(dollars * 750_000),
  ran: dollars > 0,
  countedUnits: counted,
  doneUnits: done,
});
const consume = (cause: Cause, lines: DeepResearchLineFacts[], extra = {}) => ({
  userId: 'u1',
  requestId: 'job',
  settlement: Settle.CONSUME,
  pricePolicyVersion: V2,
  cause,
  lines,
  ...extra,
});
const release = { userId: 'u1', requestId: 'job', settlement: Settle.RELEASE };
const running = async (options?: HarnessOptions): Promise<Harness> => {
  const h = build(options);
  expect((await h.service.admit(start(), NOW)).outcome).toBe(Outcome.PAID);
  return h;
};
/** What the user is out of pocket. */
const paid = (h: Harness): bigint => START - h.wallet.available;

describe('a start under the wallet rule', () => {
  it('takes the accepted limit once and freezes its terms and its lines', async () => {
    const h = build();

    const answer = await h.service.admit(start(), NOW);
    const again = await h.service.admit(start(), NOW);

    expect(answer).toMatchObject({
      outcome: Outcome.PAID,
      priceMicroUsd: BUDGET,
      budgetMicroUsd: BUDGET,
      maxCostMicroUsd: 3_750_000,
      limit: null,
      pricePolicyVersion: V2,
    });
    expect(again).toMatchObject({ outcome: Outcome.PAID, maxCostMicroUsd: 3_750_000 });
    expect(paid(h)).toBe(5n * DOLLAR);
    expect(h.rows[0]).toMatchObject({
      billing: 'WALLET',
      priceFormula: 'GROSS_MARGIN',
      grossMarginBps: 2500,
      acceptedCeilingMicroUsd: 5n * DOLLAR,
      refundThresholdBps: 3000,
      fullPriceBps: 5000,
      successCoverageBps: 3000,
    });
    expect(h.lines.map((line) => [line.lineKey, line.priceMicroUsd])).toEqual([
      [Key.BASE, 3n * DOLLAR],
      [Key.AUDIOVISUAL_VIDEO, DOLLAR],
      [Key.EXTRA_LANGUAGES, DOLLAR],
    ]);
    expect(h.usages).toEqual([]);
  });

  it.each<[string, HarnessOptions, Record<string, unknown>, Outcome, Reason | null, Why]>([
    [
      'no limit',
      {},
      { budgetMicroUsd: undefined, options: undefined },
      Outcome.NEEDS_CONSENT,
      null,
      Why.CONSENT_REQUIRED,
    ],
    [
      'an unconfirmed limit',
      {},
      { confirmedPaid: false },
      Outcome.NEEDS_CONSENT,
      null,
      Why.CONSENT_REQUIRED,
    ],
    [
      'the default plan with money',
      { plan: { isDefault: true } },
      {},
      Outcome.REFUSED,
      Reason.PLAN_OFF,
      Why.NOT_PAID_PLAN,
    ],
    [
      'a trial with money',
      { plan: { isTrial: true } },
      {},
      Outcome.REFUSED,
      Reason.PLAN_OFF,
      Why.NOT_PAID_PLAN,
    ],
    [
      'a plan nobody decided about',
      { plan: { startAllowed: null } },
      {},
      Outcome.REFUSED,
      Reason.PLAN_UNREADABLE,
      Why.PLAN_UNREADABLE,
    ],
    [
      'a suspended account',
      { suspended: true },
      {},
      Outcome.REFUSED,
      Reason.PLAN_UNREADABLE,
      Why.ACCOUNT_NOT_ACTIVE,
    ],
    [
      'an unconfirmed address',
      { emailVerified: false },
      {},
      Outcome.REFUSED,
      Reason.EMAIL_NOT_VERIFIED,
      Why.EMAIL_NOT_VERIFIED,
    ],
    [
      'no margin set',
      { settings: { 'auth.deepResearchGrossMarginBps': 0 } },
      {},
      Outcome.REFUSED,
      Reason.PLAN_UNREADABLE,
      Why.PRICING_UNAVAILABLE,
    ],
    [
      'a limit out of range',
      {},
      { budgetMicroUsd: 1, options: [] },
      Outcome.REFUSED,
      Reason.BUDGET_OUT_OF_RANGE,
      Why.LIMIT_OUT_OF_RANGE,
    ],
    [
      'options that leave nothing to search with',
      {},
      { options: [{ ...VIDEO, priceMicroUsd: BUDGET }] },
      Outcome.REFUSED,
      Reason.BUDGET_OUT_OF_RANGE,
      Why.LIMIT_OUT_OF_RANGE,
    ],
    [
      'an option twice',
      {},
      { options: [VIDEO, VIDEO] },
      Outcome.REFUSED,
      Reason.BUDGET_OUT_OF_RANGE,
      Why.LIMIT_OUT_OF_RANGE,
    ],
    [
      'an option named as the base',
      {},
      { options: [{ ...VIDEO, key: Key.BASE }] },
      Outcome.REFUSED,
      Reason.BUDGET_OUT_OF_RANGE,
      Why.LIMIT_OUT_OF_RANGE,
    ],
    [
      'an option for nothing',
      {},
      { options: [{ ...VIDEO, priceMicroUsd: 0 }] },
      Outcome.REFUSED,
      Reason.BUDGET_OUT_OF_RANGE,
      Why.LIMIT_OUT_OF_RANGE,
    ],
    [
      'too little credit',
      { creditMicroUsd: 4n * DOLLAR },
      {},
      Outcome.REFUSED,
      Reason.NO_CREDIT_OR_LIMIT,
      Why.NO_CREDIT,
    ],
    [
      'the daily limit',
      { settings: { 'auth.deepResearchUserDailyChargeCapMicroUsd': 4_999_999 } },
      {},
      Outcome.REFUSED,
      Reason.NO_CREDIT_OR_LIMIT,
      Why.DAILY_SPEND_LIMIT,
    ],
  ])(
    'with %s takes nothing and writes nothing',
    async (_name, options, over, outcome, reason, eligibility) => {
      const h = build(options);
      const before = h.wallet.available;

      const answer = await h.service.admit(start(over), NOW);

      expect(answer).toMatchObject({ outcome, reason, eligibility });
      expect([h.rows, h.lines, h.usages, h.wallet.available]).toEqual([[], [], [], before]);
    },
  );

  it.each([
    ['above the largest budget', 20_000_001, true],
    ['at the largest budget', 20_000_000, false],
    ['less than the smallest top-up above the first', BUDGET + 999_999, true],
    ['the smallest top-up above the first', BUDGET + 1_000_000, false],
    ['below the first', BUDGET - 1, true],
  ])('asks nothing of the credit for a second limit %s', async (_name, second, isRefused) => {
    const h = build();
    const answer = await h.service.admit(start({ secondLimitMicroUsd: second }), NOW);
    if (isRefused) {
      expect(answer).toMatchObject({
        outcome: Outcome.REFUSED,
        reason: Reason.BUDGET_OUT_OF_RANGE,
      });
      expect(h.rows).toEqual([]);
    } else {
      expect(answer.outcome).toBe(Outcome.PAID);
    }
    expect(paid(h)).toBe(isRefused ? 0n : 5n * DOLLAR);
  });

  it('follows the admin switch: off means the older rule, also for a caller that can run the newer', async () => {
    const h = build({
      settings: { 'auth.deepResearchWalletPolicyEnabled': false },
      plan: { limit: 5 },
    });
    await h.service.admit(start({ budgetMicroUsd: undefined, options: undefined }), NOW);
    expect(h.rows[0]).toMatchObject({ billing: 'INCLUDED', pricePolicyVersion: null });
  });

  it('lets one of two starts at the same moment through a daily limit with room for one', async () => {
    const h = build({ settings: { 'auth.deepResearchUserDailyChargeCapMicroUsd': 9_000_000 } });

    const answers = await Promise.all(
      ['a', 'b'].map((requestId) => h.service.admit(start({ requestId }), NOW)),
    );

    expect(answers.map((a) => a.outcome).sort()).toEqual([Outcome.PAID, Outcome.REFUSED]);
    expect(paid(h)).toBe(5n * DOLLAR);
  });
});

describe('what the end of a job costs', () => {
  // The worked example of the option rule: the job itself $2.20, video $0.10, languages $0.60 of their $1.00.
  const WORK = [
    used(Key.BASE, 2.2),
    used(Key.AUDIOVISUAL_VIDEO, 0.1),
    used(Key.EXTRA_LANGUAGES, 0.6),
  ];

  it('a delivered report: each part past the full-price line pays its price, the others what they used', async () => {
    const h = await running();
    await h.service.settle(consume(Cause.DELIVERED, WORK), NOW);
    expect(paid(h)).toBe(4_100_000n);
    expect(h.rows[0]).toMatchObject({ settleReason: 'DELIVERED', keepMicroUsd: 4_100_000n });
    expect(h.lines.map((line) => line.chargedMicroUsd)).toEqual([3n * DOLLAR, 100_000n, DOLLAR]);
  });

  // The job itself is $3.00 of the $5.00: its half is $1.50.
  it.each([Cause.DELIVERED, Cause.CANCELLED_BY_OWNER])(
    'the job itself pays its use up to exactly half of its price, and all of it above (%s)',
    async (cause) => {
      const cost = async (usedCostMicroUsd: number): Promise<bigint> => {
        const h = await running();
        const base = { ...used(Key.BASE, 1), usedCostMicroUsd };
        await h.service.settle(consume(cause, [base]), NOW);
        return paid(h);
      };
      // 30%, 50%, one micro-dollar of cost above 50%.
      expect(await cost(675_000)).toBe(900_000n);
      expect(await cost(1_125_000)).toBe(1_500_000n);
      expect(await cost(1_125_001)).toBe(3n * DOLLAR);
    },
  );

  it.each([
    ['too few of its searches were answered', [used(Key.BASE, 2, 10, 3)]],
    ['no search of its own was answered', [used(Key.BASE, 2, 1, 0), used(VIDEO.key, 0, 10)]],
  ])('a cancelled job past half pays only its use when %s', async (_name, lines) => {
    const h = await running();
    await h.service.settle(consume(Cause.CANCELLED_BY_OWNER, lines), NOW);
    expect(paid(h)).toBe(2n * DOLLAR);
  });

  it('a delivered job whose own searches all failed never pays its full price', async () => {
    const h = await running();
    // The option's units alone lift the report over the 30% line: both are counted together.
    const lines = [used(Key.BASE, 2, 1, 0), used(VIDEO.key, 0.2, 10)];
    await h.service.settle(consume(Cause.DELIVERED, lines), NOW);
    expect(h.rows[0]).toMatchObject({ settleReason: 'DELIVERED' });
    expect(paid(h)).toBe(2_200_000n);
  });

  it('a partial failure of ours adds nothing to the use: only the answered work is compared', async () => {
    const h = await running();
    // 4 of 10 answered. The six failed calls are in the count and, by contract, not in the cost.
    await h.service.settle(consume(Cause.DELIVERED, [used(Key.BASE, 1.5, 10, 4)]), NOW);
    expect(paid(h)).toBe(1_500_000n);
  });

  it('a cancel at the same moment costs the same as the report, for good', async () => {
    const h = await running();
    const cancelledAt = '2026-12-20T12:34:56.000Z';

    await h.service.settle(consume(Cause.CANCELLED_BY_OWNER, WORK, { cancelledAt }), NOW);

    expect(paid(h)).toBe(4_100_000n);
    expect(h.rows[0]).toMatchObject({
      settleReason: 'CANCELLED_BY_OWNER',
      cancelledAt: new Date(cancelledAt),
    });
    // The charged work is final: neither a release nor another reason moves money again.
    await h.service.settle(release, NOW);
    await h.service.settle(consume(Cause.DELIVERED, [used(Key.BASE, 0)]), NOW);
    expect(paid(h)).toBe(4_100_000n);
  });

  it.each([
    ['never reported', undefined, 0n],
    ['used to exactly 30%', used(VIDEO.key, 0.3), 300_000n],
    ['used to exactly 50%', used(VIDEO.key, 0.5), 500_000n],
    ['used just above 50%', { ...used(VIDEO.key, 1), usedCostMicroUsd: 375_001 }, DOLLAR],
    ['used to 80%, 1 of its 10 units answered', used(VIDEO.key, 0.8, 10, 1), DOLLAR],
    ['used to 80%, none of its units answered', used(VIDEO.key, 0.8, 10, 0), 800_000n],
    // Worth more than its price: the price is the most it can pay, the platform carries the rest.
    ['used to 120%, none of its units answered', used(VIDEO.key, 1.2, 10, 0), DOLLAR],
  ])('a cancelled option %s', async (_name, facts, expected) => {
    const h = await running();
    const lines = [used(Key.BASE, 1), ...(facts === undefined ? [] : [facts])];
    await h.service.settle(consume(Cause.CANCELLED_BY_OWNER, lines), NOW);
    expect(paid(h)).toBe(DOLLAR + expected);
  });

  it('a cancelled option past half pays only its use when too few answers arrived in the whole job', async () => {
    const h = await running();
    const lines = [used(Key.BASE, 1, 10, 1), used(VIDEO.key, 0.8, 10, 5)];
    await h.service.settle(consume(Cause.CANCELLED_BY_OWNER, lines), NOW);
    expect(paid(h)).toBe(1_800_000n);
  });

  it.each([
    ['1% of the limit', [used(Key.BASE, 0.05)], 50_000n],
    ['nothing at all', [used(Key.BASE, 0, 0)], 0n],
    [
      'nothing at all, options named',
      [used(Key.BASE, 0, 0), used(VIDEO.key, 0, 0), used(LANGUAGES.key, 0, 0)],
      0n,
    ],
    ['work whose every search failed', [used(Key.BASE, 1, 10, 0)], DOLLAR],
  ])('a cancel after %s keeps that and no more', async (_name, lines, expected) => {
    const h = await running();
    await h.service.settle(consume(Cause.CANCELLED_BY_OWNER, lines), NOW);
    expect(paid(h)).toBe(expected);
  });

  it.each([
    ['never reported', undefined, 0n],
    ['that never ran', used(Key.AUDIOVISUAL_VIDEO, 0, 0), 0n],
    ['whose every unit failed', used(Key.AUDIOVISUAL_VIDEO, 0.8, 10, 0), 0n],
    ['whose every unit failed past its own cap', used(Key.AUDIOVISUAL_VIDEO, 1.2, 10, 0), 0n],
    ['used to 31%', used(Key.AUDIOVISUAL_VIDEO, 0.31), 310_000n],
    ['used to exactly 50%', used(Key.AUDIOVISUAL_VIDEO, 0.5), 500_000n],
    ['used to 51%', used(Key.AUDIOVISUAL_VIDEO, 0.51), DOLLAR],
  ])('a delivered option %s', async (_name, facts, expected) => {
    const h = await running();
    const lines = [used(Key.BASE, 1), ...(facts === undefined ? [] : [facts])];
    await h.service.settle(consume(Cause.DELIVERED, lines), NOW);
    expect(paid(h)).toBe(DOLLAR + expected);
    expect(h.lines[1]).toMatchObject({
      chargedMicroUsd: expected,
      // The platform's own cost is kept on the row even when the user pays nothing.
      usedCostMicroUsd: BigInt(facts?.usedCostMicroUsd ?? 0),
    });
  });

  it.each([
    [30, 'LOW_COVERAGE', 0n],
    [31, 'DELIVERED', DOLLAR],
    [100, 'DELIVERED', DOLLAR],
  ])('a report with %i%% of the planned work answered', async (done, reason, expected) => {
    const h = await running();
    await h.service.settle(consume(Cause.DELIVERED, [used(Key.BASE, 1, 100, done)]), NOW);
    expect(paid(h)).toBe(expected);
    expect(h.rows[0]).toMatchObject({ state: 'CONSUMED', settleReason: reason });
  });

  it('uses the percentages the job started under, not the ones an admin saves later', async () => {
    const h = await running();
    h.setSetting('auth.deepResearchOptionFullPriceBps', 10_000);
    h.setSetting('auth.deepResearchGrossMarginBps', 9_000);
    h.setSetting('auth.deepResearchSuccessCoverageBps', 10_000);
    await h.service.settle(consume(Cause.DELIVERED, WORK), NOW);
    expect(paid(h)).toBe(4_100_000n);
  });

  it('follows the admin percentages for a job started after the change', async () => {
    const h = await running({
      settings: {
        'auth.deepResearchOptionFullPriceBps': 10_000,
        'auth.deepResearchSuccessCoverageBps': 5000,
      },
    });
    await h.service.settle(consume(Cause.DELIVERED, WORK), NOW);
    expect(paid(h)).toBe(2_900_000n);
  });

  it('never costs more than the limit, whatever the job spent', async () => {
    const h = await running();
    await h.service.settle(consume(Cause.DELIVERED, [used(Key.BASE, 50)]), NOW);
    // The base pays its own $3.00; the two options that never ran come back.
    expect(paid(h)).toBe(3n * DOLLAR);
  });

  it('returns everything when no report was delivered', async () => {
    const h = await running();
    await h.service.settle(release, NOW);
    expect(paid(h)).toBe(0n);
  });

  it('finishes a refund still on its way when the next settlement says the report arrived', async () => {
    const h = await running();
    h.setRefundPending(true);
    expect(await h.service.settle(release, NOW)).toMatchObject({ refundPending: true });

    // The report was saved between the two tries. The promise to return everything stands, and is still owed.
    const late = consume(Cause.DELIVERED, [used(Key.BASE, 1)]);
    expect(await h.service.settle(late, NOW)).toMatchObject({
      applied: false,
      state: 'RELEASED',
      refundPending: true,
    });
    h.setRefundPending(false);
    expect(await h.service.settle(late, NOW)).toMatchObject({
      refundedMicroUsd: BUDGET,
      refundPending: false,
    });
    await h.service.settle(late, NOW);
    expect(paid(h)).toBe(0n);
    expect(h.refunded.size).toBe(1);
  });

  it('moves money once when 20 settlements with different facts arrive together', async () => {
    const h = await running();
    await Promise.all(
      Array.from({ length: 20 }, (_, index) =>
        h.service.settle(
          consume(index % 2 === 0 ? Cause.DELIVERED : Cause.CANCELLED_BY_OWNER, [
            used(Key.BASE, (index + 1) / 10),
          ]),
          NOW,
        ),
      ),
    );
    expect(paid(h)).toBe(h.rows[0]?.keepMicroUsd);
  });
});

describe('facts that do not add up', () => {
  it.each<[string, DeepResearchLineFacts[]]>([
    ['no base line', [used(Key.AUDIOVISUAL_VIDEO, 0.1)]],
    ['an option the user never added', [used(Key.BASE, 1), used(Key.SECOND_REVIEW, 0.1)]],
    ['a line twice', [used(Key.BASE, 1), used(Key.BASE, 1)]],
    ['more done than counted', [used(Key.BASE, 1, 1, 2)]],
    ['a cost on a line that never ran', [{ ...used(Key.BASE, 1), ran: false }]],
  ])('%s: nothing is written and the job stays owed', async (_name, lines) => {
    const h = await running();
    const before = structuredClone([h.rows, h.lines, h.wallet]);

    await expect(h.service.settle(consume(Cause.DELIVERED, lines), NOW)).rejects.toMatchObject({
      status: 409,
      code: 'DEEP_RESEARCH_SETTLE_FACTS_INVALID',
    });

    expect([h.rows, h.lines, h.wallet]).toEqual(before);
  });

  it('a row whose frozen margin is gone is never settled by a guess', async () => {
    const h = await running();
    h.rows[0]!.grossMarginBps = null;
    await expect(
      h.service.settle(consume(Cause.DELIVERED, [used(Key.BASE, 1)]), NOW),
    ).rejects.toMatchObject({ code: 'DEEP_RESEARCH_SETTLE_FACTS_INVALID' });
    expect(h.rows[0]?.state).toBe('ACTIVE');
  });
});

describe('the money its owner sees', () => {
  const view = (h: Harness, lines: DeepResearchLineFacts[], heldCostMicroUsd = 0) =>
    h.service.moneyView({
      userId: 'u1',
      requestId: 'job',
      pricePolicyVersion: V2,
      heldCostMicroUsd,
      lines,
    });

  it('while it runs: used, held and left at the customer price, adding up to the limit', async () => {
    const h = await running();

    const money = await view(h, [used(Key.BASE, 1), used(Key.EXTRA_LANGUAGES, 0.6, 4, 3)], 750_000);

    expect(money).toEqual({
      topUp: expect.toSatisfy((range: unknown) => range !== undefined),
      limitMicroUsd: 5_000_000,
      usedMicroUsd: 1_600_000,
      heldMicroUsd: 1_000_000,
      leftMicroUsd: 2_400_000,
      lines: [
        {
          key: Key.BASE,
          priceMicroUsd: 3_000_000,
          usedMicroUsd: 1_000_000,
          plannedUnits: 0,
          doneUnits: 10,
          chargedInFull: false,
        },
        {
          key: Key.AUDIOVISUAL_VIDEO,
          priceMicroUsd: 1_000_000,
          usedMicroUsd: 0,
          plannedUnits: 10,
          doneUnits: 0,
          chargedInFull: false,
        },
        {
          key: Key.EXTRA_LANGUAGES,
          priceMicroUsd: 1_000_000,
          usedMicroUsd: 600_000,
          plannedUnits: 4,
          doneUnits: 3,
          chargedInFull: true,
        },
      ],
      final: null,
      cancelNow: { chargedMicroUsd: 2_000_000, returnedMicroUsd: 3_000_000 },
    });
  });

  it('what it says a cancel costs now is exactly what the cancel then charges', async () => {
    const h = await running();
    const lines = [used(Key.BASE, 1.6), used(Key.EXTRA_LANGUAGES, 0.1)];
    const told = (await view(h, lines))?.cancelNow;

    await h.service.settle(consume(Cause.CANCELLED_BY_OWNER, lines), NOW);

    expect(told).toEqual({ chargedMicroUsd: 3_100_000, returnedMicroUsd: 1_900_000 });
    expect(paid(h)).toBe(BigInt(told?.chargedMicroUsd ?? -1));
    expect((await view(h, lines))?.cancelNow).toBeUndefined();
  });

  it('says while it runs and after the end that the job itself is past its full-price line', async () => {
    const h = await running();
    const past = [used(Key.BASE, 1.6), used(Key.EXTRA_LANGUAGES, 0.1)];
    const flags = async (lines: DeepResearchLineFacts[]) =>
      (await view(h, lines))?.lines.map((line) => line.chargedInFull);

    expect(await flags([used(Key.BASE, 1.5)])).toEqual([false, false, false]);
    expect(await flags([used(Key.BASE, 1.6, 10, 3)])).toEqual([false, false, false]);
    expect(await flags(past)).toEqual([true, false, false]);
    expect((await view(h, past))?.usedMicroUsd).toBe(1_700_000);

    await h.service.settle(consume(Cause.CANCELLED_BY_OWNER, past), NOW);
    expect(await view(h, past)).toMatchObject({
      final: { chargedMicroUsd: 3_100_000, returnedMicroUsd: 1_900_000 },
    });
    expect(await flags(past)).toEqual([true, false, false]);
  });

  it.each([
    ['a cancel', consume(Cause.CANCELLED_BY_OWNER, [used(Key.BASE, 1.2)]), 1_200_000],
    ['a failure', release, 0],
  ])('after %s: what was charged and what came back', async (_name, settle, charged) => {
    const h = await running();
    await h.service.settle(settle, NOW);
    expect(await view(h, [used(Key.BASE, 0)])).toMatchObject({
      usedMicroUsd: charged,
      heldMicroUsd: 0,
      leftMicroUsd: 0,
      final: { chargedMicroUsd: charged, returnedMicroUsd: BUDGET - charged },
    });
  });

  it('shows no final figures while the refund is still moving', async () => {
    const h = await running();
    h.setRefundPending(true);
    await h.service.settle(consume(Cause.DELIVERED, [used(Key.BASE, 1)]), NOW);
    expect((await view(h, [used(Key.BASE, 1)]))?.final).toBeNull();
  });

  it('is nothing for a job of the older rules, and unknown for a request nobody made', async () => {
    const h = build({ plan: { limit: 5 } });
    await h.service.admit(ask('job'), NOW);
    expect(await view(h, [used(Key.BASE, 0)])).toBeNull();
    await expect(
      h.service.moneyView({
        userId: 'u2',
        requestId: 'job',
        pricePolicyVersion: V2,
        heldCostMicroUsd: 0,
        lines: [],
      }),
    ).rejects.toMatchObject({ code: 'DEEP_RESEARCH_REQUEST_UNKNOWN' });
  });
});

describe('the range a running job can be topped up by', () => {
  const input = {
    limitMicroUsd: 5_000_000n,
    minTopUpMicroUsd: 1_000_000n,
    maxBudgetMicroUsd: 30_000_000n,
    leftTodayMicroUsd: 40_000_000n,
    creditMicroUsd: 40_000_000n,
  };

  it.each([
    ['the largest budget', {}, 25_000_000],
    ['the money left today', { leftTodayMicroUsd: 3_000_000n }, 3_000_000],
    ['the credit', { creditMicroUsd: 2_000_000n }, 2_000_000],
  ])('is cut by %s', (_name, over, max) => {
    expect(topUpRangeOf({ ...input, ...over })).toEqual({
      minMicroUsd: 1_000_000,
      maxMicroUsd: max,
    });
  });

  it.each([
    ['not even the smallest amount fits', { creditMicroUsd: 999_999n }],
    ['the day is used up', { leftTodayMicroUsd: -1n }],
    ['the budget is at its largest', { limitMicroUsd: 30_000_000n }],
    ['nothing is left and no smallest amount is set', { creditMicroUsd: 0n, minTopUpMicroUsd: 0n }],
  ])('is nothing when %s', (_name, over) => {
    expect(topUpRangeOf({ ...input, ...over })).toBeNull();
  });
});
