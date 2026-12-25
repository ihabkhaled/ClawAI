import type { BillingIntervalKind, UserLanguagePreference } from '../../../generated/prisma';

export type NoticePriceVersion = {
  id: string;
  billingInterval: BillingIntervalKind;
  currency: string;
  amountMinor: number;
  creditPercentBps: number | null;
  monthlyBaseMinor: number | null;
  createdAt: Date;
  createdByUserId: string | null;
};

/** One paid term that ends soon, with what the mail needs. */
export type NoticeCandidate = {
  assignmentId: string;
  /** payment-service's id of the subscription that paid for this term. */
  subscriptionId: string;
  userId: string;
  email: string;
  firstName: string | null;
  locale: UserLanguagePreference;
  planId: string;
  planName: string;
  planCreditPercentBps: number;
  startsAt: Date;
  validUntil: Date;
  pinned: NoticePriceVersion;
};

/** The term payment-service holds: what was bought and when the paid time ends. */
export type PaidTerm = { interval: BillingIntervalKind; endsAt: Date };

export type PriceChange = { oldPrice: NoticePriceVersion; newPrice: NoticePriceVersion };

export type NoticeClaim = {
  userId: string;
  assignmentId: string;
  newPriceVersionId: string;
  oldPriceVersionId: string;
  oldAmountMinor: number;
  newAmountMinor: number;
  currency: string;
  periodEnd: Date;
};

/** A term that ends soon and whose next one costs more, for somebody who will renew. */
export type DueNotice = {
  candidate: NoticeCandidate;
  change: PriceChange;
  interval: BillingIntervalKind;
};

export type PriceChangeNoticeStatusView = {
  enabled: boolean;
  mailConfigured: boolean;
  daysBeforeEnd: number;
  /** Paying users the price change concerns now, those already told included. Zero is a normal answer. */
  recipients: number;
};

export type NoticeRunLimits = { days: number; batchSize: number; maxAttempts: number };

export type PriceChangeCopy = {
  subject: string;
  body: string;
  actionLabel: string;
  terms: Record<BillingIntervalKind, string>;
};

export type PriceChangeEmailInput = {
  locale: UserLanguagePreference;
  firstName: string | null;
  planName: string;
  endsAt: Date;
  oldAmountMinor: number;
  newAmountMinor: number;
  currency: string;
  creditMicroUsd: bigint;
  interval: BillingIntervalKind;
  siteUrl: string;
};

export type RenderedPriceChangeEmail = { subject: string; text: string; html: string };
