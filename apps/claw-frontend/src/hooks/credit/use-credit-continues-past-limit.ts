import { useCreditWallet } from '@/hooks/credit/use-credit-wallet';
import { isCreditMetered } from '@/utilities/credit.utility';

/**
 * True only when bought credit would carry this user past the plan's monthly usage limit, that is
 * while credit is charged for them (`meteringEnabled` on the wallet, pilot accounts included).
 * While it is off auth refuses at the limit even with credit in the wallet, so an unknown wallet
 * reads as off: no screen may sell what would not work.
 */
export function useCreditContinuesPastLimit(): boolean {
  const { wallet } = useCreditWallet();
  return isCreditMetered(wallet);
}
