import {
  billedCodeRuns,
  chargeVendorToolUsage,
  holdMicroUsd,
  normaliseCallCount,
  rateForKind,
} from '../vendor-tool-price.utility';
import { VendorToolBilling, VendorToolKind } from '../../enums/vendor-tool.enums';

describe('holdMicroUsd', () => {
  it('multiplies price by the most calls', () => {
    expect(holdMicroUsd(10_000, 3)).toBe(30_000);
  });
});

describe('normaliseCallCount', () => {
  it.each([
    [3, 3],
    [2.9, 2],
    [-1, 0],
    ['4', 0],
    [Number.NaN, 0],
    [Number.POSITIVE_INFINITY, 0],
    [5_000, 1_000],
  ])('%s becomes %s', (raw, expected) => {
    expect(normaliseCallCount(raw)).toBe(expected);
  });
});

describe('rateForKind', () => {
  it('maps search to the search column and code to its own code-run column', () => {
    const rates = { searchCallMicroUsd: 1, codeRunMicroUsd: 2 };
    expect(rateForKind(rates, VendorToolKind.WEB_SEARCH)).toBe(1);
    expect(rateForKind(rates, VendorToolKind.CODE_EXECUTION)).toBe(2);
    expect(
      rateForKind({ searchCallMicroUsd: null, codeRunMicroUsd: 2 }, VendorToolKind.WEB_SEARCH),
    ).toBeNull();
  });
});

describe('chargeVendorToolUsage', () => {
  const rates = { searchCallMicroUsd: 10_000, codeRunMicroUsd: 5_000 };

  it('charges reported calls at the row price', () => {
    expect(
      chargeVendorToolUsage({
        usage: { searchCalls: 2, codeRuns: 1 },
        rates,
        maxSearchCalls: 3,
        maxCodeRuns: 2,
      }),
    ).toEqual({ searchCalls: 2, codeRuns: 1, costMicroUsd: 25_000, overrunCalls: 0 });
  });

  it('still charges calls above the cap and reports them as overrun', () => {
    const charge = chargeVendorToolUsage({
      usage: { searchCalls: 5, codeRuns: 0 },
      rates,
      maxSearchCalls: 3,
      maxCodeRuns: 2,
    });
    expect(charge.costMicroUsd).toBe(50_000);
    expect(charge.overrunCalls).toBe(2);
  });

  it('cuts a count beyond the wire cap and counts junk as zero', () => {
    const charge = chargeVendorToolUsage({
      usage: { searchCalls: 99_999, codeRuns: Number.NaN },
      rates,
      maxSearchCalls: 3,
      maxCodeRuns: 2,
    });
    expect(charge.searchCalls).toBe(1_000);
    expect(charge.codeRuns).toBe(0);
  });
});

describe('billedCodeRuns', () => {
  it('counts each run when billed per use', () => {
    expect(billedCodeRuns(VendorToolBilling.PER_USE, 3)).toBe(3);
  });

  it('counts one container session however many runs it held, and none without a run', () => {
    expect(billedCodeRuns(VendorToolBilling.PER_SESSION, 4)).toBe(1);
    expect(billedCodeRuns(VendorToolBilling.PER_SESSION, 0)).toBe(0);
  });

  it('counts nothing when the vendor runs code free next to a search', () => {
    expect(billedCodeRuns(VendorToolBilling.FREE_WITH_SEARCH, 5)).toBe(0);
  });

  it('counts junk as zero', () => {
    expect(billedCodeRuns(VendorToolBilling.PER_USE, Number.NaN)).toBe(0);
  });
});

describe('a known zero rate', () => {
  it('is a price, not a missing price', () => {
    expect(
      rateForKind({ searchCallMicroUsd: 1, codeRunMicroUsd: 0 }, VendorToolKind.CODE_EXECUTION),
    ).toBe(0);
    expect(
      rateForKind({ searchCallMicroUsd: 1, codeRunMicroUsd: null }, VendorToolKind.CODE_EXECUTION),
    ).toBeNull();
    expect(
      rateForKind(
        { searchCallMicroUsd: 1, codeRunMicroUsd: undefined },
        VendorToolKind.CODE_EXECUTION,
      ),
    ).toBeNull();
  });
});
