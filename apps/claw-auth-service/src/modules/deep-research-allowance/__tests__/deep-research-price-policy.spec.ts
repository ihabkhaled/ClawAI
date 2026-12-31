// The second price policy as pure functions. Neutral terms only: the margin in force is an admin setting.
import {
  DeepResearchJobEnd as End,
  DeepResearchPriceLineKind as Kind,
  DeepResearchLineOutcome as Outcome,
} from '../enums/deep-research-price-policy.enum';
import {
  type DeepResearchJobPrice,
  type DeepResearchPriceLine,
  type DeepResearchPriceTerms,
} from '../types/deep-research-price-policy.types';
import {
  chargeForCost,
  maxCostForPrice,
  priceDeepResearchJob,
  toDeepResearchPriceTerms,
} from '../utilities/deep-research-price-policy.utility';

const WHOLE = 10_000n;
const MARGINS = [1, 2500, 3333, 9999];
const DOLLAR = 1_000_000n;

function termsOf(margin = 2500, full = 5000, good = Math.min(3000, full)): DeepResearchPriceTerms {
  const terms = toDeepResearchPriceTerms({
    grossMarginBps: margin,
    optionFullPriceBps: full,
    optionGoodResultBps: good,
  });
  if (terms === null) throw new Error('the test terms must be valid');
  return terms;
}

/** Repeatable pseudo-random whole numbers, so a failure can be run again. */
function seeded(seed: number): (max: number) => bigint {
  let state = seed;
  return (max) => {
    state = (state * 48_271) % 2_147_483_647;
    return BigInt(state % (max + 1));
  };
}

function line(
  key: string,
  priceMicroUsd: bigint,
  usedCostMicroUsd: bigint,
  ran = true,
  failedOnUs = false,
): DeepResearchPriceLine {
  return {
    key,
    kind: key === 'BASE' ? Kind.BASE : Kind.OPTION,
    priceMicroUsd,
    usedCostMicroUsd,
    ran,
    failedOnUs,
  };
}

function priceOf(
  lines: DeepResearchPriceLine[],
  terms = termsOf(),
  end = End.DELIVERED,
  budgetMicroUsd = lines.reduce((sum, item) => sum + item.priceMicroUsd, 0n),
): DeepResearchJobPrice {
  const price = priceDeepResearchJob({ budgetMicroUsd, terms, end, lines });
  if (price === null) throw new Error('the test lines must add up');
  return price;
}

/** One $1.00 option beside an unused base. `used` is the customer price of its work at the 2500 margin. */
function optionUsing(used: bigint, full: number, end = End.DELIVERED): DeepResearchJobPrice {
  return priceOf(
    [line('BASE', DOLLAR, 0n), line('VIDEO', DOLLAR, (used * 3n) / 4n)],
    termsOf(2500, full),
    end,
  );
}

describe('terms (DR-104)', () => {
  it.each([0, -1, 10_000, 2500.5, Number.NaN, Infinity, undefined, null, '2500'])(
    'refuses the margin %s',
    (grossMarginBps) => {
      expect(
        toDeepResearchPriceTerms({
          grossMarginBps,
          optionFullPriceBps: 5000,
          optionGoodResultBps: 3000,
        }),
      ).toBeNull();
    },
  );

  it.each([
    [-1, 0],
    [10_001, 0],
    [undefined, 0],
    [5000, undefined],
    [5000, -1],
    [5000, 30.5],
    [3000, 3001],
  ])('refuses a full-price line of %s with a good-result line of %s', (full, good) => {
    expect(
      toDeepResearchPriceTerms({
        grossMarginBps: 2500,
        optionFullPriceBps: full,
        optionGoodResultBps: good,
      }),
    ).toBeNull();
  });

  it('accepts the ends of every range', () => {
    expect(termsOf(1, 0, 0)).toEqual({
      grossMarginBps: 1,
      optionFullPriceBps: 0,
      optionGoodResultBps: 0,
    });
    expect(termsOf(9999, 10_000, 10_000).optionFullPriceBps).toBe(10_000);
  });
});

describe('cap and charge (DR-103)', () => {
  // The oracle never divides: it checks that each answer is the only whole number its definition allows.
  it.each(MARGINS)('are exact for 10,000 random amounts at margin %s', (margin) => {
    const terms = termsOf(margin);
    const share = WHOLE - BigInt(margin);
    const random = seeded(margin + 7);
    const wrong: string[] = [];
    for (let i = 0; i < 10_000; i += 1) {
      const budget = random(100_000_000) + 1n;
      const cost = random(120_000_000);
      const cap = maxCostForPrice(budget, terms);
      const charge = chargeForCost(cost, budget, terms);
      const capExact = cap * WHOLE <= budget * share && (cap + 1n) * WHOLE > budget * share;
      const chargeExact =
        charge === budget
          ? cost * WHOLE > (budget - 1n) * share
          : charge * share >= cost * WHOLE && (charge - 1n) * share < cost * WHOLE;
      const fits = charge <= budget && chargeForCost(cap, budget, terms) <= budget;
      if (!capExact || !chargeExact || !fits) wrong.push(`${budget}/${cost}`);
    }
    expect(wrong).toEqual([]);
  });

  it('charges nothing for no work', () => {
    expect(chargeForCost(0n, DOLLAR, termsOf())).toBe(0n);
  });
});

describe('one option, job delivered', () => {
  it.each([
    [0n, 0n, 0n],
    [100_000n, 100_000n, 100_000n],
    [300_000n, 300_000n, 300_000n],
    [310_000n, 310_000n, DOLLAR],
    [450_000n, 450_000n, DOLLAR],
    [500_000n, 500_000n, DOLLAR],
    [510_000n, DOLLAR, DOLLAR],
  ])('used %s pays %s with the line at 5000 and %s at 3000', (used, at5000, at3000) => {
    expect(optionUsing(used, 5000).chargedMicroUsd).toBe(at5000);
    expect(optionUsing(used, 3000).chargedMicroUsd).toBe(at3000);
  });

  it.each(MARGINS)('pays part at exactly the line and all one micro above, margin %s', (margin) => {
    // The price is chosen so that half of it is a whole cost, whatever the margin.
    const price = 20_000n;
    const onTheLine = WHOLE - BigInt(margin);
    const outcome = (cost: bigint): Outcome | undefined =>
      priceOf([line('BASE', DOLLAR, 0n), line('VIDEO', price, cost)], termsOf(margin)).lines[1]
        ?.outcome;

    expect(outcome(onTheLine - 1n)).toBe(Outcome.PART_USED);
    expect(outcome(onTheLine)).toBe(Outcome.PART_USED);
    expect(outcome(onTheLine + 1n)).toBe(Outcome.FULL_PRICE);
  });

  it('decides the line before rounding', () => {
    // Half of 1,000,001 is not whole. The work prices at 500,001 rounded up, and is under the line unrounded.
    const terms = termsOf(3333);
    const under = priceOf([line('BASE', DOLLAR, 0n), line('VIDEO', 1_000_001n, 333_350n)], terms);
    const over = priceOf([line('BASE', DOLLAR, 0n), line('VIDEO', 1_000_001n, 333_351n)], terms);

    expect(under.lines[1]?.outcome).toBe(Outcome.PART_USED);
    expect(over.lines[1]?.outcome).toBe(Outcome.FULL_PRICE);
  });

  it('returns the whole price of an option that never ran, and of one answered from cache', () => {
    const never = priceOf([line('BASE', DOLLAR, 0n), line('VIDEO', DOLLAR, 0n, false)]);
    const cached = priceOf([line('BASE', DOLLAR, 0n), line('VIDEO', DOLLAR, 0n)], termsOf(2500, 0));

    expect(never).toMatchObject({ chargedMicroUsd: 0n, refundMicroUsd: 2n * DOLLAR });
    expect(never.lines[1]).toMatchObject({ outcome: Outcome.NOT_RUN, goodResult: false });
    expect(cached.chargedMicroUsd).toBe(0n);
    expect(cached.lines[1]?.outcome).toBe(Outcome.PART_USED);
  });

  it('takes any use in full with the line at 0, and only a fully used option at 10000', () => {
    expect(optionUsing(4n, 0).chargedMicroUsd).toBe(DOLLAR);
    expect(optionUsing(990_000n, 10_000).chargedMicroUsd).toBe(990_000n);
    expect(optionUsing(DOLLAR, 10_000).chargedMicroUsd).toBe(DOLLAR);
  });

  it('names a good result from its line on, without changing the amount', () => {
    const good = (used: bigint): boolean | undefined =>
      optionUsing(used, 5000).lines[1]?.goodResult;

    expect([good(299_996n), good(300_000n), good(400_000n)]).toEqual([false, true, true]);
    expect(optionUsing(400_000n, 5000).lines[0]?.goodResult).toBe(false);
  });
});

describe('the job itself', () => {
  /** A $1.00 job with no option; `used` is the customer price of its work at the 2500 margin. */
  const jobUsing = (
    used: bigint,
    end = End.DELIVERED,
    { full = 5000, failedOnUs = false } = {},
  ): bigint =>
    priceOf([line('BASE', DOLLAR, (used * 3n) / 4n, true, failedOnUs)], termsOf(2500, full), end)
      .chargedMicroUsd;

  it.each([End.DELIVERED, End.CANCELLED_BY_OWNER])(
    'pays what it used up to exactly the line and its whole price just above it (%s)',
    (end) => {
      expect(jobUsing(10_000n, end)).toBe(10_000n);
      expect(jobUsing(300_000n, end)).toBe(300_000n);
      expect(jobUsing(500_000n, end)).toBe(500_000n);
      // The smallest step above half: one micro-dollar of cost.
      expect(
        priceOf([line('BASE', DOLLAR, 375_001n)], termsOf(2500, 5000), end).chargedMicroUsd,
      ).toBe(DOLLAR);
    },
  );

  it.each([End.DELIVERED, End.CANCELLED_BY_OWNER])('follows the admin line (%s)', (end) => {
    expect(jobUsing(600_000n, end, { full: 8000 })).toBe(600_000n);
    expect(jobUsing(990_000n, end, { full: 10_000 })).toBe(990_000n);
    expect(jobUsing(40_000n, end, { full: 0 })).toBe(DOLLAR);
    expect(jobUsing(0n, end, { full: 0 })).toBe(0n);
  });

  it.each([End.DELIVERED, End.CANCELLED_BY_OWNER])(
    'pays only what it used when its answers failed on our side (%s)',
    (end) => {
      expect(jobUsing(600_000n, end, { failedOnUs: true })).toBe(600_000n);
      expect(jobUsing(40_000n, end, { full: 0, failedOnUs: true })).toBe(40_000n);
    },
  );

  it('pays nothing when the end was our fault, however much was used', () => {
    expect(jobUsing(900_000n, End.OUR_FAULT)).toBe(0n);
  });
});

describe('a whole job', () => {
  // At these costs the base used 2.2 of its 3 dollars, the video a tenth of its price and the languages over half.
  const lines = [
    line('BASE', 3n * DOLLAR, 1_650_000n),
    line('VIDEO', DOLLAR, 75_000n),
    line('LANGUAGES', DOLLAR, 450_000n),
  ];

  it('delivered: the job itself and the option past the line pay their price, the other its use', () => {
    const price = priceOf(lines);

    expect(price).toMatchObject({
      chargedMicroUsd: 4_100_000n,
      refundMicroUsd: 900_000n,
      overrunCostMicroUsd: 0n,
    });
    expect(price.lines.map((item) => item.chargedMicroUsd)).toEqual([
      3n * DOLLAR,
      100_000n,
      DOLLAR,
    ]);
  });

  it.each([
    [0, 5n * DOLLAR],
    [5000, 4_100_000n],
    [5900, 4_100_000n],
    // The languages used 60 percent of their price, the job itself 73.3.
    [6000, 3_700_000n],
    [7400, 2_900_000n],
    [10_000, 2_900_000n],
  ])(
    'cancelled, line at %s: every part past it pays its price, as when delivered',
    (full, charged) => {
      const price = priceOf(lines, termsOf(2500, full), End.CANCELLED_BY_OWNER);

      expect(price).toMatchObject({
        chargedMicroUsd: charged,
        refundMicroUsd: 5n * DOLLAR - charged,
      });
      expect(price).toEqual(priceOf(lines, termsOf(2500, full), End.DELIVERED));
    },
  );

  it.each([
    [1n, 10_000n],
    [30n, 300_000n],
    [50n, 500_000n],
    [51n, DOLLAR],
    [99n, DOLLAR],
  ])('cancelled with %s percent of an option used: pays %s', (percent, charged) => {
    const used = percent * 10_000n;

    expect(optionUsing(used, 5000, End.CANCELLED_BY_OWNER).chargedMicroUsd).toBe(charged);
  });

  it('an option whose answers failed on our side pays only what it used on a cancel', () => {
    const failed = [line('BASE', DOLLAR, 0n), line('VIDEO', DOLLAR, 450_000n, true, true)];

    expect(priceOf(failed, termsOf(), End.CANCELLED_BY_OWNER).chargedMicroUsd).toBe(600_000n);
  });

  it.each([End.DELIVERED, End.CANCELLED_BY_OWNER])(
    'a line past its own cap whose answers failed on our side pays its price, never its larger use (%s)',
    (end) => {
      // The work of the video is worth $1.20 of a $1.00 price; the base used a tenth of its own.
      const price = priceOf(
        [line('BASE', DOLLAR, 75_000n), line('VIDEO', DOLLAR, 900_000n, true, true)],
        termsOf(),
        end,
      );

      expect(price).toMatchObject({
        chargedMicroUsd: 1_100_000n,
        refundMicroUsd: 900_000n,
        overrunCostMicroUsd: 150_000n,
      });
      expect(price.lines.map((item) => item.chargedMicroUsd)).toEqual([100_000n, DOLLAR]);
    },
  );

  it.each(MARGINS)(
    'a line that failed on our side never pays more than its use nor its price, margin %s',
    (margin) => {
      const terms = termsOf(margin);
      const price = 20_000n;
      const cap = maxCostForPrice(price, terms);
      // Around the cap, where the use turns into the whole price, with no money left over for a mistake.
      for (const cost of [cap - 1n, cap, cap + 1n, cap * 2n + 1n]) {
        const failed = priceOf(
          [line('BASE', price, cost, true, true)],
          terms,
          End.CANCELLED_BY_OWNER,
        );
        expect(failed.chargedMicroUsd).toBe(chargeForCost(cost, price, terms));
        expect(failed.refundMicroUsd).toBe(price - failed.chargedMicroUsd);
      }
    },
  );

  it.each([0, 5000, 10_000])(
    'cancelled before any work, line at %s: nothing is charged and the whole limit returns',
    (full) => {
      const idle = ['BASE', 'VIDEO', 'LANGUAGES'].map((key) => line(key, DOLLAR, 0n, false));
      const price = priceOf(idle, termsOf(2500, full), End.CANCELLED_BY_OWNER, 4n * DOLLAR);

      expect(price).toMatchObject({
        chargedMicroUsd: 0n,
        refundMicroUsd: 4n * DOLLAR,
        overrunCostMicroUsd: 0n,
      });
      expect(price.lines.every((item) => item.outcome === Outcome.NOT_RUN)).toBe(true);
    },
  );

  it('our fault: everything returns', () => {
    const price = priceOf(lines, termsOf(), End.OUR_FAULT);

    expect(price).toMatchObject({ chargedMicroUsd: 0n, refundMicroUsd: 5n * DOLLAR });
    expect(price.lines.every((item) => item.outcome === Outcome.RETURNED)).toBe(true);
  });

  it('returns the part of the budget no line was given', () => {
    expect(priceOf(lines, termsOf(), End.DELIVERED, 7n * DOLLAR).refundMicroUsd).toBe(2_900_000n);
  });

  it.each([End.DELIVERED, End.CANCELLED_BY_OWNER])(
    'a line past its own cap pays its price and no other line pays for it (%s)',
    (end) => {
      const price = priceOf(
        [line('BASE', DOLLAR, 900_000n), line('VIDEO', DOLLAR, 75_000n)],
        termsOf(),
        end,
      );

      expect(price).toMatchObject({ chargedMicroUsd: 1_100_000n, overrunCostMicroUsd: 150_000n });
    },
  );

  it('rounds once: the leftover sits on the base line', () => {
    const price = priceOf([
      line('BASE', DOLLAR, 1n),
      line('VIDEO', DOLLAR, 1n),
      line('LANGUAGES', DOLLAR, 1n),
    ]);

    // Three times 1.33 is 4. Rounding each line up would have charged 6.
    expect(price.chargedMicroUsd).toBe(4n);
    expect(price.lines.map((item) => item.chargedMicroUsd)).toEqual([2n, 1n, 1n]);
  });

  it('agrees with a separate check on 10,000 random jobs', () => {
    const random = seeded(99);
    const wrong: number[] = [];
    for (let i = 0; i < 10_000; i += 1) {
      const margin = MARGINS[i % MARGINS.length] ?? 2500;
      const full = Number(random(100)) * 100;
      const share = WHOLE - BigInt(margin);
      const end = i % 3 === 0 ? End.CANCELLED_BY_OWNER : End.DELIVERED;
      const jobLines = ['BASE', 'VIDEO', 'LANGUAGES'].map((key) => {
        const price = random(5_000_000) + 1n;
        return line(key, price, random(Number((price * share) / WHOLE)));
      });
      const budget = jobLines.reduce((sum, item) => sum + item.priceMicroUsd, 0n);
      const price = priceOf(jobLines, termsOf(margin, full, 0), end);
      let whole = 0n;
      let costs = 0n;
      for (const item of jobLines) {
        const over =
          item.usedCostMicroUsd * WHOLE * WHOLE > item.priceMicroUsd * BigInt(full) * share;
        if (over) whole += item.priceMicroUsd;
        else costs += item.usedCostMicroUsd;
      }
      const work = price.chargedMicroUsd - whole;
      const exact = work * share >= costs * WHOLE && (work - 1n) * share < costs * WHOLE;
      const shown = price.lines.reduce((sum, item) => sum + item.chargedMicroUsd, 0n);
      const adds =
        price.chargedMicroUsd + price.refundMicroUsd === budget &&
        price.refundMicroUsd >= 0n &&
        shown === price.chargedMicroUsd &&
        price.lines.every((item) => item.chargedMicroUsd >= 0n);
      if (!exact || !adds) wrong.push(i);
    }
    expect(wrong).toEqual([]);
  });

  it.each([
    ['no base line', [line('VIDEO', DOLLAR, 0n)]],
    ['two base lines', [line('BASE', 1n, 0n), line('BASE', 1n, 0n)]],
    ['a repeated option', [line('BASE', 1n, 0n), line('VIDEO', 1n, 0n), line('VIDEO', 1n, 0n)]],
    ['a negative cost', [line('BASE', DOLLAR, -1n)]],
    ['a line with no price', [line('BASE', 0n, 0n)]],
    ['a cost on a line that never ran', [line('BASE', DOLLAR, 1n, false)]],
    ['prices above the budget', [line('BASE', 3n * DOLLAR, 0n)]],
  ])('settles nothing for %s', (_name, broken) => {
    expect(
      priceDeepResearchJob({
        budgetMicroUsd: 2n * DOLLAR,
        terms: termsOf(),
        end: End.DELIVERED,
        lines: broken,
      }),
    ).toBeNull();
  });
});
