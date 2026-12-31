import { useAdminCreditWallet } from '@/hooks/credit/use-admin-credit-wallet';
import { useCreditAdjustmentForm } from '@/hooks/credit/use-credit-adjustment-form';
import { useTranslation } from '@/lib/i18n';
import type { UseAdminCreditPageReturn } from '@/types/credit-hook.types';

// The one controller hook `/admin/credit` calls. Composes the focused hooks and
// owns nothing else, so the page component stays pure render composition.
export function useAdminCreditPage(): UseAdminCreditPageReturn {
  const { t, locale } = useTranslation();
  const walletLookup = useAdminCreditWallet();
  const adjustmentForm = useCreditAdjustmentForm();

  // Looks up the same id it adjusts, so the balance on screen always belongs to
  // the wallet the submit button is about to change.
  const submitAdjustment = (): void => {
    const request = adjustmentForm.buildRequest();
    if (request === null) {
      return;
    }
    const userId = adjustmentForm.state.userId.trim();
    walletLookup.lookup(userId);
    // A refused adjustment keeps what was typed, so it can be corrected.
    walletLookup.adjust(userId, request, adjustmentForm.reset);
  };

  return { walletLookup, adjustmentForm, submitAdjustment, t, locale };
}
