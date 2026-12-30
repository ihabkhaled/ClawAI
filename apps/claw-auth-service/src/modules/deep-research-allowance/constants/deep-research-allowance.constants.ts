import { type DeepResearchSideEffect } from '../types/deep-research-allowance.types';

/** The ledger label of a Deep research hold: not a connector anybody can toggle (see reserveFixedPrice). */
export const DEEP_RESEARCH_CREDIT_PROVIDER = 'CLAW_DEEP_RESEARCH';
export const DEEP_RESEARCH_CREDIT_MODEL = 'deep-research-job';
/** The credit request id is this prefix plus the admission row id: fixed length, one per admission. */
export const DEEP_RESEARCH_CREDIT_REQUEST_PREFIX = 'dr:';
/** Names the one refund batch of a settled attempt in the credit ledger. */
export const DEEP_RESEARCH_SETTLE_BATCH_PREFIX = 'dr-settle:';
/** Why the platform gave the dollar back; shown on the ledger row. */
export const DEEP_RESEARCH_REFUND_REASON = 'Refund: the Deep research job delivered nothing';

/** Matches the `request_id` and `approval_key` columns. */
export const DEEP_RESEARCH_REQUEST_ID_MAX_LENGTH = 200;
// invariant(db-column): matches the `pause_id` column.
export const DEEP_RESEARCH_PAUSE_ID_MAX_LENGTH = 64;

// invariant(unit): basis points in one whole (10,000 = 100%); the budget margin setting is expressed in them.
export const DEEP_RESEARCH_BPS_PER_WHOLE = 10_000n;

// invariant(unit): milliseconds in a second, to turn the claim-timing settings (seconds) into milliseconds.
export const DEEP_RESEARCH_MS_PER_SECOND = 1000;

// invariant(unit): milliseconds in an hour, for the account-age check.
export const DEEP_RESEARCH_MS_PER_HOUR = 60 * 60 * 1000;

/** A settlement that moved no money. */
export const DEEP_RESEARCH_NO_EFFECT: DeepResearchSideEffect = {
  refundedMicroUsd: 0n,
  refundPending: false,
};
