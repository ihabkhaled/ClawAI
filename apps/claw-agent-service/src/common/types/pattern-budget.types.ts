/** What one request has used of its pattern allowance; see `pattern-budget.utility.ts`. */
export type PatternBudget = {
  /** Time spent inside patterns, without the watchdog's own start-up. */
  spentMs: number;
  /** Bounded runs started. */
  runs: number;
};
