// Highlight's vendor costs sent to auth-service for the users' monthly money limit.

import { HighlightChargeKind, HighlightJobStatus } from '../../../../generated/prisma';

/** A job in one of these states spends nothing more, apart from a late clip edit. */
export const HIGHLIGHT_COST_FINISHED_STATUSES: readonly HighlightJobStatus[] = [
  HighlightJobStatus.COMPLETED,
  HighlightJobStatus.COMPLETED_PARTIAL,
  HighlightJobStatus.FAILED,
  HighlightJobStatus.CANCELLED,
];
/**
 * Whether a ledger row of this kind paid vendor calls that write a cost row. A `MODEL` row does only
 * under the platform-charge prefix `hlx:`; the other is a picked model, which writes none. A new kind
 * does not compile until it is decided here: a wrong answer counts a cost twice, or not at all.
 */
export const HIGHLIGHT_COST_CHARGE_KIND_PAID: Readonly<Record<HighlightChargeKind, boolean>> = {
  [HighlightChargeKind.ANALYSIS]: true,
  [HighlightChargeKind.RENDER]: true,
  [HighlightChargeKind.CORRECTION]: true,
  [HighlightChargeKind.MODEL]: false,
};
/** auth-service's bound on `requestId`, unique across all services. */
// invariant(wire): the longest request id auth's platform-cost accepts
export const HIGHLIGHT_COST_REQUEST_ID_MAX = 128;
export const HIGHLIGHT_COST_REQUEST_ID_PREFIX = 'live:hl:';
/** A speech row is written with its final facts; every other row is first a reservation. */
export const HIGHLIGHT_COST_SPEECH_KEY_PREFIX = 'hl-stt';
export const HIGHLIGHT_COST_UNKNOWN_MODEL = 'unknown';
/** auth refuses a later month: right after midnight of the 1st its clock may be a little behind. */
// invariant(wire): the longest clock difference between two of our servers that is waited out
export const HIGHLIGHT_COST_MONTH_START_GRACE_MS = 600_000;
// invariant(unit): milliseconds in a second
export const HIGHLIGHT_COST_MS_PER_SECOND = 1000;
