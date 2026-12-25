import { AutomaticRefundState } from '@/enums/automatic-refund-state.enum';

export const AUTOMATIC_REFUND_STATE_LABEL_KEYS: Record<AutomaticRefundState, string> = {
  [AutomaticRefundState.PENDING]: 'adminRefunds.automaticPending',
  [AutomaticRefundState.NEEDS_ATTENTION]: 'adminRefunds.automaticNeedsAttention',
  [AutomaticRefundState.UNKNOWN]: 'adminRefunds.answerUnknown',
};
