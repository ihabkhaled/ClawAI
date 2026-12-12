import type { PaygWalletFigures, WalletBuckets } from '../types/entitlements.types';

function asSafeNumber(value: bigint): number | null {
  return value >= 0n && value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : null;
}

/**
 * The plan allowance still free (the grant bucket less every open hold, floored at 0, so a
 * hold is counted against the allowance first, the way the reservation spends it) and the
 * purchased credit. Integer micro-USD. null when a figure is not a safe integer: the guard
 * then has no figures and changes nothing.
 */
export function toPaygWalletFigures(wallet: WalletBuckets | undefined): PaygWalletFigures | null {
  if (wallet === undefined) {
    return null;
  }
  const grantLeft = wallet.grantMicroUsd - wallet.reservedMicroUsd;
  const grantAvailable = asSafeNumber(grantLeft > 0n ? grantLeft : 0n);
  const purchased = asSafeNumber(wallet.purchasedMicroUsd);
  return grantAvailable === null || purchased === null
    ? null
    : { grantAvailableMicroUsd: grantAvailable, purchasedMicroUsd: purchased };
}
