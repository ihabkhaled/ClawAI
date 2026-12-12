import type { PaygWalletFacts } from '../types/entitlements.types';

/** No wallet to read: an administrator, metering off, or a wallet that could not be read. */
export const NO_PAYG_WALLET: PaygWalletFacts = Object.freeze({
  hasPaygCredit: false,
  paygWallet: null,
});
