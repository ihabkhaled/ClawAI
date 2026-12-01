/** Why a research run ran at a lower depth than the caller asked for. A bounded metric label. */
export enum ResearchDepthLimitReason {
  PLAN_CAP = 'PLAN_CAP',
  LEVEL_FIVE_OFF = 'LEVEL_FIVE_OFF',
  PLAN_UNREADABLE = 'PLAN_UNREADABLE',
  DEEP_RUNS_USED = 'DEEP_RUNS_USED',
  BUDGET_USED = 'BUDGET_USED',
  LEDGER_UNAVAILABLE = 'LEDGER_UNAVAILABLE',
}
