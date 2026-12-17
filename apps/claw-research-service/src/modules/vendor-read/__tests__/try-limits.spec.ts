import { limitedForTry } from '../utilities/try-limits.utility';
import { rowOfTemplate } from './support/vendor-services.support';
import { toVendorRow } from '../utilities/vendor-row.utility';

function entryOf(slug: string) {
  const provider = rowOfTemplate(slug) as never;
  return { row: toVendorRow(provider)!, provider };
}

describe('the own tiny cap of a Try', () => {
  const limits = { maxChargeMicroUsd: 20_000, maxItems: 3 };

  it('tells an actor the smaller money cap and item count, and leaves the original row alone', () => {
    const entry = entryOf('apify-x-search');
    const limited = limitedForTry(entry, limits)!;
    expect(limited.row.actor?.maxChargeUsd).toBe(0.02);
    expect(limited.row.actor?.maxItems).toBe(3);
    expect(limited.row.reserveMicroUsd).toBe(20_000);
    expect(limited.row.spec.maxItems).toBe(3);
    expect(entry.row.actor?.maxChargeUsd).toBe(0.1);
    expect(entry.row.reserveMicroUsd).toBe(100_000);
  });

  it('never raises a row that is already cheaper than the cap', () => {
    const limited = limitedForTry(entryOf('apify-page-reader'), {
      ...limits,
      maxChargeMicroUsd: 90_000,
    })!;
    expect(limited.row.actor?.maxChargeUsd).toBe(0.05);
    expect(limited.row.actor?.maxItems).toBe(1);
  });

  it('keeps a flat-price mapped row as it is, and refuses one dearer than the cap', () => {
    const cheap = limitedForTry(entryOf('serpent-reddit-search'), limits)!;
    expect(cheap.row.reserveMicroUsd).toBe(120);
    expect(cheap.row.spec.maxItems).toBe(3);
    expect(
      limitedForTry(entryOf('serpent-instagram-profile'), { ...limits, maxChargeMicroUsd: 1_000 }),
    ).toBeNull();
  });

  it('a cap of 0 turns Try off', () => {
    expect(
      limitedForTry(entryOf('apify-x-search'), { ...limits, maxChargeMicroUsd: 0 }),
    ).toBeNull();
  });
});
