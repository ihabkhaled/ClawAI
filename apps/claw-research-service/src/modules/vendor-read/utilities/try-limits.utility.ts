import { MICRO_USD_PER_USD } from '../constants/vendor-read.constants';
import type { VendorRowEntry, VendorTryLimits } from '../types/vendor-read.types';

/**
 * A vendor row cut down to the tiny cap of an admin Try or Test, or null when the row cannot be tried inside it:
 * - a cap of 0 turns Try off;
 * - an actor row keeps its actor but tells the vendor the smaller money cap and item count;
 * - a flat-price mapped row cannot be cut (the vendor bills its price), so one dearer than the cap is refused.
 * The original entry is not changed; the key is never part of a row.
 */
export function limitedForTry(
  entry: VendorRowEntry,
  limits: VendorTryLimits,
): VendorRowEntry | null {
  const { row } = entry;
  if (limits.maxChargeMicroUsd <= 0) {
    return null;
  }
  const maxItems = Math.max(1, Math.min(row.spec.maxItems, limits.maxItems));
  const spec = { ...row.spec, maxItems };
  if (row.actor === null) {
    return row.reserveMicroUsd > limits.maxChargeMicroUsd
      ? null
      : { ...entry, row: { ...row, spec } };
  }
  const reserveMicroUsd = Math.min(row.reserveMicroUsd, limits.maxChargeMicroUsd);
  return {
    ...entry,
    row: {
      ...row,
      spec,
      reserveMicroUsd,
      actor: {
        ...row.actor,
        maxItems,
        maxChargeUsd: reserveMicroUsd / MICRO_USD_PER_USD,
      },
    },
  };
}
