import { describe, expect, it } from 'vitest';

import { decidePriceChange } from '../utilities/price-change-decision.utility';
import { candidate, raised, version } from './price-change-notice.fixtures';

describe('who is told about a new price', () => {
  it('tells a payer whose price rises', () => {
    expect(decidePriceChange(candidate(), version(), raised)).toEqual({
      oldPrice: version(),
      newPrice: raised,
    });
  });

  it.each([
    ['the same version', version()],
    ['the same amount', { ...raised, amountMinor: 500 }],
    ['a lower amount', { ...raised, amountMinor: 400 }],
    ['another currency', { ...raised, currency: 'EUR' }],
    ['a version no administrator published', { ...raised, createdByUserId: null }],
    ['a version older than the one paid', { ...raised, createdAt: new Date('2026-01-01') }],
  ])('says nothing for %s', (_name, next) => {
    expect(decidePriceChange(candidate(), version(), next)).toBeNull();
  });

  it('says nothing without a price on sale or a paid price', () => {
    expect(decidePriceChange(candidate(), version(), null)).toBeNull();
    expect(decidePriceChange(candidate(), null, raised)).toBeNull();
  });
});
