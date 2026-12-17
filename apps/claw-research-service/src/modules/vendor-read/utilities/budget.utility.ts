/** True when a spend of `micro` would pass the money the job has left; no budget given means no cap. */
export function wouldPassBudget(budgetMicroUsd: number | null | undefined, micro: number): boolean {
  return budgetMicroUsd !== undefined && budgetMicroUsd !== null && micro > budgetMicroUsd;
}
