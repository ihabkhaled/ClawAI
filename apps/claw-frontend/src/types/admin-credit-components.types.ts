import type { PaygWalletSnapshot } from '@claw/shared-types';

import type {
  UseAdminCreditWalletReturn,
  UseCreditAdjustmentFormReturn,
} from '@/types/credit-hook.types';
import type { TranslateFunction } from '@/types/i18n.types';

export type CreditAdjustmentCardProps = {
  form: UseCreditAdjustmentFormReturn;
  isPending: boolean;
  error: UseAdminCreditWalletReturn['error'];
  onSubmit: () => void;
  t: TranslateFunction;
};

export type AdminCreditWalletCardProps = {
  wallet: PaygWalletSnapshot | null;
  userId: string | null;
  locale: string;
  t: TranslateFunction;
};
