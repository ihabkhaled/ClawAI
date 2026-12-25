import { availableMicroUsd } from './credit-bucket.utility';

/**
 * The credit the user BOUGHT and can still spend: the PURCHASED bucket (top-ups, never expires), never the plan's
 * monthly GRANT. Holds are taken grant first, so what is held reaches PURCHASED only beyond the grant: the answer
 * is the smaller of the bucket and the whole wallet net of holds. It is what keeps a user past the plan's monthly
 * money limit going (REQ-QUOTA-001).
 */
export function boughtCreditMicroUsd(wallet: {
  grantMicroUsd: bigint;
  purchasedMicroUsd: bigint;
  reservedMicroUsd: bigint;
}): bigint {
  const available = availableMicroUsd(
    wallet.grantMicroUsd,
    wallet.purchasedMicroUsd,
    wallet.reservedMicroUsd,
  );
  const bought = wallet.purchasedMicroUsd > 0n ? wallet.purchasedMicroUsd : 0n;
  return available < bought ? available : bought;
}
