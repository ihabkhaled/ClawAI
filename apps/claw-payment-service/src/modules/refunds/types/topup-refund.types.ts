import { type PaymentTransaction, type Refund } from '../../../generated/prisma';
import { type AutomaticRefundState } from '../enums/automatic-refund-state.enum';

/** A captured bought-credit payment, as the operator list reads it. */
export type BoughtCreditCharge = Pick<
  PaymentTransaction,
  'id' | 'userId' | 'gateway' | 'amountMinor' | 'currency' | 'capturedAt' | 'priceSnapshotJson'
> & { refunds: Pick<Refund, 'amountMinor' | 'status' | 'automatic'>[] };

/** One page of those payments, and how many there are in all. */
export type BoughtCreditChargePage = { charges: BoughtCreditCharge[]; total: number };

/**
 * One top-up on the Refunds page; money is in the payment's minor units. `refunded` has left,
 * `pending` is on its way, `remaining` is what neither covers. `unspent` and `refundable` are null
 * when the balance or the purchase's credit cannot be read: nothing is assumed.
 */
export type AdminTopupTransaction = {
  id: string;
  userId: string;
  gateway: string;
  currency: string;
  capturedAt: string;
  paidAmountMinor: number;
  refundedAmountMinor: number;
  pendingAmountMinor: number;
  remainingAmountMinor: number;
  unspentAmountMinor: number | null;
  refundableAmountMinor: number | null;
  automaticRefund: AutomaticRefundState | null;
};
