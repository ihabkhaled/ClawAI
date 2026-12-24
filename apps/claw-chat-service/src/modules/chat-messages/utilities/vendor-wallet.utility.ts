import type { UserEntitlements } from '@claw/shared-entitlements';

import type { VendorToolAllowed } from '../../vendor-tools/types/vendor-tool.types';

/** An administrator or a metering-off wallet has no balance to compare; any other wallet must cover what is held. */
export function walletCovers(
  entitlements: UserEntitlements,
  allowed: ReadonlyArray<VendorToolAllowed>,
): boolean {
  const wallet = entitlements.paygWallet;
  if (wallet === undefined || wallet === null || entitlements.isAdmin) return true;
  const held = allowed.reduce((sum, tool) => sum + tool.holdMicroUsd, 0);
  return wallet.grantAvailableMicroUsd + wallet.purchasedMicroUsd >= held;
}
