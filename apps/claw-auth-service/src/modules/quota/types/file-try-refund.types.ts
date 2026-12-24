import { type FeatureUsageState, type TokenCallCharge } from '../../../generated/prisma';

/** What the slots of one chat turn say about its refund. */
export type FileTurnHold = { state: FeatureUsageState; releaseCode: string | null };

/** What the refund of one charged call moved on the daily ledger. */
export type ChargeRefundResult = { refunded: boolean };

/** The part of a charged call the refund of its quota windows needs. */
export type ChargeToGiveBack = Pick<
  TokenCallCharge,
  'id' | 'userId' | 'totalTokens' | 'dayKey' | 'weekKey' | 'monthKey'
>;
