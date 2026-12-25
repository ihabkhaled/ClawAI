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
  /** Terms payment-service gave no usable answer for. Above zero, `recipients` is not the whole picture. */
  unanswered: number;
  /** Paying customers with a running bought term and no price mail sent during it. */
  notTold: number;
  /** Mails claimed and never finished. They are not sent again: somebody has to look. */
  stuck: number;
  /** The last run with the mail switched on. null = none yet. */
  lastRun: PriceChangeLastRun | null;
};

export type PriceChangeLastRun = {
  at: string;
  sent: number;
  refused: number;
  /** false = the mail server could not be reached, so nobody was tried. */
  mailReached: boolean;
};

export type NoticeRunTally = { unanswered: number };

export type NoticeRunCounts = { sent: number; refused: number };

/** How often, and how far apart, a refused mail is tried again. */
export type RetryRules = { maxAttempts: number; retryBaseHours: number; retryMaxHours: number };

export type NoticeRunLimits = RetryRules & {
  days: number;
  batchSize: number;
  maxRefusalsInRow: number;
};

export type ToldNotice = { userId: string; sentAt: Date };

export type PriceChangeCopy = {
  subject: string;
  body: string;
  actionLabel: string;
  /** Said to everybody: a gateway that settles in another currency converts at checkout. */
  currencyNote: string;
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
