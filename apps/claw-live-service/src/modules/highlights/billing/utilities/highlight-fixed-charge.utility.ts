import type { HighlightFixedCharge } from '../../contracts/types/highlight-charge.types';
import {
  HIGHLIGHT_CHARGE_KEY_MAX_CHARS,
  HIGHLIGHT_FIXED_CHARGE_MAX_MICRO_USD,
} from '../constants/highlight-billing.constants';

/** What is settled: the answer of the caller's due, kept inside the held price. */
export function highlightDueMicroUsd(heldMicroUsd: bigint, due: bigint | undefined): bigint {
  if (due === undefined || due > heldMicroUsd) return heldMicroUsd;
  return due < 0n ? 0n : due;
}

/** A charge this shape cannot be billed is a caller bug: refused before anything moves. */
export function assertHighlightFixedCharge(charge: HighlightFixedCharge): void {
  const { idempotencyKey, amountMicroUsd, units } = charge;
  if (idempotencyKey.length === 0 || idempotencyKey.length > HIGHLIGHT_CHARGE_KEY_MAX_CHARS) {
    throw new RangeError('a charge key must be 1 to 128 characters');
  }
  if (amountMicroUsd < 0n || amountMicroUsd > HIGHLIGHT_FIXED_CHARGE_MAX_MICRO_USD) {
    throw new RangeError('a fixed charge must be between 0 and the per-hold ceiling');
  }
  if (!Number.isSafeInteger(units) || units < 0) {
    throw new RangeError('charge units must be a non-negative integer');
  }
}
