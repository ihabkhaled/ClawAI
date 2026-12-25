import type { GatewayRefundState } from '@/enums/gateway-refund-state.enum';
import type { RefundResolutionOutcome } from '@/enums/refund-resolution-outcome.enum';

import type { TranslateFunction } from './i18n.types';

export type RefundResolutionRequest = {
  outcome: RefundResolutionOutcome;
  providerReference?: string;
  note: string;
};

export type RefundResolutionDialogProps = {
  refundId: string;
  t: TranslateFunction;
};

export type UseRefundResolutionResult = {
  isOpen: boolean;
  setIsOpen: (isOpen: boolean) => void;
  gatewayState: GatewayRefundState | null;
  outcome: RefundResolutionOutcome | null;
  setOutcome: (outcome: RefundResolutionOutcome) => void;
  reference: string;
  setReference: (reference: string) => void;
  note: string;
  setNote: (note: string) => void;
  isInvalid: boolean;
  isPending: boolean;
  submit: () => void;
};
