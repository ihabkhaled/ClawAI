import type { WaitOutcome } from '../types/wait-outcome.types';

/**
 * Waits for `work` no longer than `ms`. Only the wait ends: the work goes on, so a caller that
 * must clean up after a late value attaches to `work` itself. A rejection inside the time is
 * passed on; a later one is swallowed by the race, never left unhandled.
 */
export async function waitAtMost<T>(work: Promise<T>, ms: number): Promise<WaitOutcome<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<WaitOutcome<T>>((resolve) => {
    timer = setTimeout(() => resolve({ done: false }), Math.max(0, ms));
  });
  try {
    return await Promise.race([
      work.then((value): WaitOutcome<T> => ({ done: true, value })),
      limit,
    ]);
  } finally {
    clearTimeout(timer);
  }
}
