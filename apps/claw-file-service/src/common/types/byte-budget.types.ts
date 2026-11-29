/** A task waiting for a place in a `ByteBudget`. */
export type ByteBudgetWaiter = {
  /** Bytes the task needs, already limited to the budget's capacity. */
  weight: number;
  /** Lets the task start: called once its weight has been taken from the budget. */
  start: () => void;
};
