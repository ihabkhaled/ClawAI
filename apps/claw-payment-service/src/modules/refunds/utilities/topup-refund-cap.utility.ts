import { type CreditWalletBalance } from '../types/refund.types';

/**
 * Bought credit nobody has used or is using. A running request holds credit without moving it out of
 * its bucket, and the free grant is spent first, so `available` is the other bound.
 */
export function unspentBoughtMicroUsd(wallet: CreditWalletBalance): bigint {
  return BigInt(Math.min(wallet.purchasedMicroUsd, wallet.availableMicroUsd));
}

/** The money, in the charge's minor units, that `creditMicroUsd` of this purchase is worth. Rounds down. */
export function moneyForCreditMinor(
  creditMicroUsd: bigint,
  grantedMicroUsd: bigint,
  chargedMinor: number,
): number {
  return creditMicroUsd <= 0n || grantedMicroUsd <= 0n
    ? 0
    : Number((creditMicroUsd * BigInt(chargedMinor)) / grantedMicroUsd);
}
