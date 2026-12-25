import { moneyForCreditMinor, unspentBoughtMicroUsd } from '../topup-refund-cap.utility';

describe('topup refund cap', () => {
  it('takes the smaller of the bought bucket and what is not held', () => {
    expect(unspentBoughtMicroUsd({ purchasedMicroUsd: 10, availableMicroUsd: 4 })).toBe(4n);
    expect(unspentBoughtMicroUsd({ purchasedMicroUsd: 3, availableMicroUsd: 9 })).toBe(3n);
  });

  it.each([
    ['rounds down', 999_999n, 3_000_000n, 1000, 333],
    ['bonus credit: less money per credit', 5_000_000n, 10_000_000n, 1999, 999],
    ['nothing free', 0n, 5_000_000n, 1999, 0],
    ['more claimed than free', -1n, 5_000_000n, 1999, 0],
    ['nothing granted', 5n, 0n, 1999, 0],
  ])('%s', (_name, free, granted, charged, expected) => {
    expect(moneyForCreditMinor(free, granted, charged)).toBe(expected);
  });
});
