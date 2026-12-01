/** How the model comparison of one run ended; a log and trace label, never user text. */
export enum ClaimModelOutcome {
  COMPARED = 'compared',
  NOT_CONFIGURED = 'not_configured',
  TOO_SHALLOW = 'depth_below_minimum',
  TOO_FEW_SOURCES = 'too_few_sources',
  NO_TIME = 'no_time_left',
  UNPRICED = 'model_not_priced',
  TOO_DEAR = 'model_above_run_limit',
  SWITCHED_OFF = 'daily_limit_is_zero',
  DAILY_LIMIT = 'daily_limit_reached',
  USER_BUDGET = 'research_budget_reached',
  NO_LEDGER = 'cost_not_recordable',
  FAILED = 'model_did_not_answer',
}
