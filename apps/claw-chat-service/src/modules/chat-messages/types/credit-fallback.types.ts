import type { CreditFallbackReason } from '../enums/credit-fallback-reason.enum';

/** The setting that picked the wording of a credit notice, stored with it. */
export type CreditNoticeMode = 'ASK' | 'FALLBACK';

/** The credit model the user wanted and why it was not used. */
export type CreditRefusalRecord = {
  originalProvider: string;
  originalModel: string;
  reason: CreditFallbackReason;
  /** Only on the AUTO credit guard's notices: ASK shows the link to the setting. */
  mode?: CreditNoticeMode;
};

/**
 * Persisted as `metadata.creditFallback` when an included model answered because
 * the credit model was refused or skipped (or when purchased credit was spent last):
 * the bubble tells the user what happened and which model answered.
 */
export type CreditFallbackNotice = CreditRefusalRecord;

/**
 * What the AUTO credit guard reads for one user, once per turn (ADR-161 amendment 2026-12-12):
 * the setting and the two wallet figures, integer micro-USD. `wallet` is null for an
 * administrator, with metering off, or when auth could not read it: the guard then does nothing.
 */
export type CreditGuardFacts = {
  mode: CreditGuardMode;
  wallet: { grantAvailableMicroUsd: number; purchasedMicroUsd: number } | null;
};

/** The three settings. An absent value is today's behaviour, FALLBACK. */
export type CreditGuardMode = 'ASK' | 'FALLBACK' | 'STOP';

/** What the guard needs to judge the candidate at `index` of an AUTO turn. */
export type CreditGuardInput = {
  facts: CreditGuardFacts;
  candidates: ReadonlyArray<{ provider: string }>;
  index: number;
  /** True on the last pass, once every included model has had its turn: credit is spent last. */
  released: boolean;
};

/** What the guard says about one candidate. */
export type CreditGuardVerdict = 'RUN' | 'SKIP' | 'REFUSE';
