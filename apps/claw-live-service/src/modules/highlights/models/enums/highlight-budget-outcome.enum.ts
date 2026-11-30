/** What asking to spend platform money answered. */
export enum HighlightBudgetOutcome {
  /** The call's maximum is counted; settle or discard it. */
  RESERVED = 'RESERVED',
  BUDGET_SPENT = 'BUDGET_SPENT',
  /** This request id was dialled as often as it may be. */
  DIALLED_OUT = 'DIALLED_OUT',
}
