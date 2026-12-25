import {
  addUtcMonths,
  carriedFrom,
  paidMonthAllowance,
  paidPeriodAt,
  wholeMonthsBetween,
} from '../paid-period.utility';

const at = (iso: string): Date => new Date(iso);

describe('paid month arithmetic', () => {
  it.each([
    ['2027-01-29T10:00:00Z', 1, '2027-02-28T10:00:00.000Z'],
    ['2027-01-30T10:00:00Z', 1, '2027-02-28T10:00:00.000Z'],
    ['2027-01-31T23:59:59Z', 2, '2027-03-31T23:59:59.000Z'],
    ['2028-01-31T00:00:00Z', 1, '2028-02-29T00:00:00.000Z'],
    ['2028-02-29T12:00:00Z', 12, '2029-02-28T12:00:00.000Z'],
    ['2026-12-15T00:00:00Z', 1, '2027-01-15T00:00:00.000Z'],
  ])('%s plus %i months is %s', (from, months, expected) => {
    expect(addUtcMonths(at(from), months).toISOString()).toBe(expected);
  });

  it('counts whole months', () => {
    expect(wholeMonthsBetween(at('2027-01-31T00:00:00Z'), at('2027-02-28T00:00:00Z'))).toBe(1);
    expect(wholeMonthsBetween(at('2027-01-31T00:00:00Z'), at('2027-02-27T23:00:00Z'))).toBe(0);
  });

  it('keeps the grace days inside the last paid month', () => {
    const anchor = at('2027-01-30T10:00:00Z');
    const through = at('2027-02-28T10:00:00Z');
    for (const now of ['2027-01-30T10:00:00Z', '2027-02-01T00:00:00Z', '2027-03-03T00:00:00Z']) {
      expect(paidPeriodAt(anchor, through, at(now))).toEqual({ start: anchor, end: through });
    }
  });

  it('steps a year from the anchor, twelve months and no thirteenth', () => {
    const anchor = at('2027-01-31T10:00:00Z');
    const through = addUtcMonths(anchor, 12);
    const starts = new Set<string>();
    for (let day = 0; day < 370; day += 1) {
      const now = new Date(anchor.getTime() + day * 86_400_000);
      starts.add(paidPeriodAt(anchor, through, now).start.toISOString().slice(0, 10));
    }
    expect([...starts]).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
      '2027-05-31',
      '2027-06-30',
      '2027-07-31',
      '2027-08-31',
      '2027-09-30',
      '2027-10-31',
      '2027-11-30',
      '2027-12-31',
    ]);
  });

  it('counts use from the refunded month that had not run out, and from no older one', () => {
    const month = (start: string, end: string, refundedAt: string) => ({
      start: at(start),
      end: at(end),
      refundedAt: at(refundedAt),
    });
    const first = month('2027-01-10T00:00:00Z', '2027-02-10T00:00:00Z', '2027-01-12T00:00:00Z');
    const second = month('2027-01-12T00:00:00Z', '2027-02-12T00:00:00Z', '2027-01-20T00:00:00Z');
    expect(carriedFrom(at('2027-01-20T00:00:00Z'), [first, second])).toEqual(first.start);
    expect(carriedFrom(at('2027-03-01T00:00:00Z'), [first, second])).toEqual(
      at('2027-03-01T00:00:00Z'),
    );
  });
});

// The upgrade rule (a default the owner has not confirmed yet). April has 30 days.
describe('paidMonthAllowance', () => {
  const month = {
    start: new Date('2027-04-01T00:00:00Z'),
    end: new Date('2027-05-01T00:00:00Z'),
  };
  const step = (day: string, allowance: bigint) => ({ at: new Date(day), allowance });
  const bought = (allowance: bigint) => step('2027-04-01T00:00:00Z', allowance);

  it('adds the difference times the share of the month that is left', () => {
    const half = [bought(2_500_000n), step('2027-04-16T00:00:00Z', 10_000_000n)];
    expect(paidMonthAllowance(half, month)).toBe(6_250_000n);
  });

  it('gives almost nothing in the last second and nothing after the month', () => {
    const late = (day: string) => [bought(2_500_000n), step(day, 10_000_000n)];
    expect(paidMonthAllowance(late('2027-04-30T23:59:59Z'), month)).toBeLessThan(2_500_010n);
    expect(paidMonthAllowance(late('2027-05-02T00:00:00Z'), month)).toBe(2_500_000n);
  });

  it('adds nothing for the same plan again', () => {
    const twice = step('2027-04-16T00:00:00Z', 10_000_000n);
    const again = step('2027-04-20T00:00:00Z', 10_000_000n);
    expect(paidMonthAllowance([bought(2_500_000n), twice, again], month)).toBe(6_250_000n);
  });

  it('never gives more by going down and up again', () => {
    const steps = [
      bought(2_500_000n),
      step('2027-04-02T00:00:00Z', 10_000_000n),
      step('2027-04-03T00:00:00Z', 2_500_000n),
      step('2027-04-16T00:00:00Z', 10_000_000n),
    ];
    expect(paidMonthAllowance(steps, month)).toBe(6_250_000n);
    const down = [bought(10_000_000n), step('2027-04-02T00:00:00Z', 2_500_000n)];
    const back = [...down, step('2027-04-03T00:00:00Z', 10_000_000n)];
    expect(paidMonthAllowance(down, month)).toBe(2_500_000n);
    expect(paidMonthAllowance(back, month)).toBeLessThan(10_000_000n);
  });

  it('gives the full new credit from the next paid month', () => {
    const before = [
      step('2027-03-01T00:00:00Z', 2_500_000n),
      step('2027-03-16T00:00:00Z', 10_000_000n),
    ];
    expect(paidMonthAllowance(before, month)).toBe(10_000_000n);
  });
});
