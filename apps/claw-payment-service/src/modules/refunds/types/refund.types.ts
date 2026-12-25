import {
  type BillingGateway,
  type PaymentTransactionType,
  type RefundableTransactionView,
} from '@claw/shared-types';

import { type PaymentTransaction, type Refund, type Subscription } from '../../../generated/prisma';
import { type AutomaticRefundState } from '../enums/automatic-refund-state.enum';

export type RequestRefundInput = {
  requestedByUserId: string;
  paymentTransactionId: string;
  amountMinor: number;
  idempotencyKey: string;
  reason: string;
};

export type RefundableCharge = {
  id: string;
  userId: string;
  /** Null for a PAYG credit top-up, which buys a balance and not a plan. */
  subscriptionId: string | null;
  /** Decides what a completed reversal means: revoke a plan, or debit a wallet. */
  type: PaymentTransactionType;
  gateway: string;
  amountMinor: number;
  currency: string;
  providerAmountMinor: number;
  providerCurrency: string;
  providerTransactionId: string;
};

/**
 * A charge for the operator list: subscription charges, and captured payments
 * that bought nothing (their `subscriptionId` is an empty string, because
 * `RefundableTransactionView` carries a string). Credit top-ups are not listed.
 */
export type RefundableChargeSummary = Omit<
  RefundableCharge,
  'providerTransactionId' | 'subscriptionId' | 'type'
> & {
  subscriptionId: string;
  capturedAt: Date;
  reservedAmounts: number[];
  automaticRefund: AutomaticRefundState | null;
  unansweredAmountMinor: number | null;
  unansweredRefundId: string | null;
};

// The row the operator list reads, before it is turned into a summary.
export type ListedCharge = Pick<
  PaymentTransaction,
  | 'id'
  | 'userId'
  | 'subscriptionId'
  | 'gateway'
  | 'amountMinor'
  | 'currency'
  | 'providerAmountMinor'
  | 'providerCurrency'
  | 'capturedAt'
  | 'failureCode'
> & { refunds: ListedRefund[] };

// What says whether a gateway call for a refund is still open.
export type OpenCallRow = Pick<Refund, 'status' | 'providerRefundId' | 'failureCode' | 'updatedAt'>;

export type ListedRefund = OpenCallRow &
  Pick<Refund, 'id' | 'amountMinor' | 'automatic' | 'createdAt'>;

export type AdminRefundableTransaction = RefundableTransactionView & {
  automaticRefund: AutomaticRefundState | null;
  // A PayPal hand refund with no answer: asking again for exactly this amount is safe.
  unansweredAmountMinor: number | null;
  // The refund an admin may close after looking in the gateway dashboard.
  unansweredRefundId: string | null;
};

export type ReserveRefundInput = RequestRefundInput & {
  charge: RefundableCharge;
  providerAmountMinor: number;
  providerCurrency: string;
  providerIdempotencyKey: string;
  failureCode?: string;
};

export type RefundRecord = Refund;

export type NewRefundResolution = {
  refundId: string;
  resolvedByUserId: string;
  outcome: string;
  providerReference: string | null;
  note: string;
};

export type RefundResolutionAudit = {
  actorUserId: string;
  refundId: string;
  outcome: string;
  providerReference: string | null;
  note: string;
};

export type AutomaticRefundSource = {
  checkoutSessionId: string;
  reason: string;
  failureCode: string | null;
};

export type RefundCompletionContext = {
  refund: Refund;
  charge: PaymentTransaction;
  subscription: Subscription | null;
};

export type AutomaticCompensationInput = {
  checkoutSessionId: string;
  userId: string;
  gateway: BillingGateway;
  providerTransactionId: string;
  providerOrderId: string | null;
  amountMinor: number;
  currency: string;
  failureCode: string;
  reason: string;
};

export type PreparedAutomaticCompensation = {
  refund: Refund;
  providerTransactionId: string;
  checkoutSessionId: string;
};

export type CreditWalletBalance = {
  purchasedMicroUsd: number;
  availableMicroUsd: number;
};

export type OpenTopupRefund = {
  amountMinor: number;
  chargedMinor: number;
  priceSnapshot: unknown;
};
