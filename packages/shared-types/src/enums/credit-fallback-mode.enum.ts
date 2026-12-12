// What a credit model turn does when it would spend or has used up the user's credit
// (ADR-161 and its 2026-12-12 amendment).
//
// ASK (new accounts): when the best model would spend PURCHASED credit and an included model
// can answer, the included model answers and the bubble says the paid model was skipped, with
// a link to this setting.
// FALLBACK (shown to the user as "Auto-free"; the stored value never changed, so a rolling
// deploy and every existing account keep working): the same swap, with the small notice.
// STOP: nothing is swapped and no purchased credit is spent in AUTO; the turn ends with the
// credit refusal (402).
export enum CreditFallbackMode {
  ASK = 'ASK',
  FALLBACK = 'FALLBACK',
  STOP = 'STOP',
}
