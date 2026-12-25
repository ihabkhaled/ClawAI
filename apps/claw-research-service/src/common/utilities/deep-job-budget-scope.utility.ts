import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * The searches and page reads of a Deep research job run on the job's own budget (its caps per job and per
 * day, the platform's daily and money caps, the kill switch), not on the owner's normal web search and page
 * read allowance (ADR-307). Only the job worker enters this scope, for its owner. Nothing else does, so an
 * ordinary chat or API research call never sees it, and a call for any other user is not covered by it.
 */
const scope = new AsyncLocalStorage<{ readonly userId: string; readonly included: boolean }>();

/**
 * Runs `work` so that this owner's metered calls inside it are the job's, not the allowance's.
 * `included` is a job from the plan's monthly count: nobody paid money for it, so each call is still asked
 * whether the owner's money limit allows it. A bought job was paid when it started.
 */
export function runOnJobBudget<T>(
  userId: string,
  work: () => Promise<T>,
  included = false,
): Promise<T> {
  return scope.run({ userId, included }, work);
}

/** True inside a job whose searches are already paid for. */
export function isPaidByJob(userId: string): boolean {
  const job = scope.getStore();
  return job?.userId === userId && !job.included;
}

/** True only inside `runOnJobBudget` for exactly this user. */
export function isOnJobBudget(userId: string): boolean {
  return scope.getStore()?.userId === userId;
}
