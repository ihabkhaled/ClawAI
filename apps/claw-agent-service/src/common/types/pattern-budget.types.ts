/** What one request has used of its pattern allowance; see `pattern-budget.utility.ts`. */
export type PatternBudget = {
  /** Time spent inside patterns, without the watchdog's own start-up. */
  spentMs: number;
  /** Bounded runs started. */
  runs: number;
  /** Longer limits for a server-side caller; the product's when absent. Never from input. */
  runMs?: number;
  requestMs?: number;
};
