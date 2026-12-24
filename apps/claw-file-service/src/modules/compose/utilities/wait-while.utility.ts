/** Waits while `isBusy` says so, for at most `maxMs`. Returns false when the wait ended by the limit or by `signal`. */
export async function waitWhile(
  isBusy: () => boolean,
  maxMs: number,
  pollMs: number,
  signal: AbortSignal,
): Promise<boolean> {
  const until = Date.now() + maxMs;
  while (isBusy()) {
    if (signal.aborted || Date.now() >= until) {
      return false;
    }
    await new Promise<void>((resolve) => {
      const done = (): void => {
        clearTimeout(timer);
        signal.removeEventListener('abort', done);
        resolve();
      };
      const timer = setTimeout(done, pollMs);
      signal.addEventListener('abort', done, { once: true });
    });
  }
  return true;
}
