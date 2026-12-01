/** The value of a promise, or the fact that the wait ended first. */
export type WaitOutcome<T> = { done: true; value: T } | { done: false };
