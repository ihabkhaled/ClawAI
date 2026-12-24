/** Marks an error whose hold was already finalized, so the catch that follows never releases it. */
export function markHoldClosed<T extends Error>(error: T): T {
  return Object.assign(error, { holdClosed: true });
}

/** True for an error `markHoldClosed` marked. */
export function isHoldClosed(error: unknown): boolean {
  return error instanceof Error && 'holdClosed' in error;
}
