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
> & { refunds: Pick<Refund, 'amountMinor' | 'status' | 'automatic'>[] };

export type AdminRefundableTransaction = RefundableTransactionView & {
  automaticRefund: AutomaticRefundState | null;
};

export type ReserveRefundInput = RequestRefundInput & {
  charge: RefundableCharge;
  providerAmountMinor: number;
  providerCurrency: string;
  providerIdempotencyKey: string;
};

export type RefundRecord = Refund;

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
