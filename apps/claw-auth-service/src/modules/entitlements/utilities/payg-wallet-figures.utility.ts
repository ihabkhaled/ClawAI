import type { PaygWalletFigures, WalletBuckets } from '../types/entitlements.types';

function asSafeNumber(value: bigint): number | null {
  return value >= 0n && value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : null;
}

/**
 * The plan allowance still free (the grant bucket less every open hold, floored at 0, so a
 * hold is counted against the allowance first, the way the reservation spends it) and the
 * purchased credit, plus the per-turn ceiling the guard compares the allowance with
 * (`auth.freeTurnCeilingMicroUsd`, ADR-296; the caller reads the setting). Integer micro-USD. null when
 * there is no wallet or a figure is not a positive safe integer (the ceiling) or a safe integer (the
 * buckets): the guard then has no figures and changes nothing.
 */
export function toPaygWalletFigures(
  wallet: WalletBuckets | undefined,
  turnCeilingMicroUsd: number,
): PaygWalletFigures | null {
  if (
    wallet === undefined ||
    !Number.isSafeInteger(turnCeilingMicroUsd) ||
    turnCeilingMicroUsd <= 0
  ) {
    return null;
  }
  const grantLeft = wallet.grantMicroUsd - wallet.reservedMicroUsd;
  const grantAvailable = asSafeNumber(grantLeft > 0n ? grantLeft : 0n);
  const purchased = asSafeNumber(wallet.purchasedMicroUsd);
  return grantAvailable === null || purchased === null
    ? null
    : {
        grantAvailableMicroUsd: grantAvailable,
        purchasedMicroUsd: purchased,
        turnCeilingMicroUsd,
      };
}
