import type { HighlightAbortGate } from '../types/highlight-engine.types';

/**
 * Resolves `graceMs` after `signal` aborts: how long the engine waits for handlers to return
 * before it stops waiting. Their later writes are refused by the fence. `dispose` it.
 */
export function createAbortGate(signal: AbortSignal, graceMs: number): HighlightAbortGate {
  let timer: NodeJS.Timeout | undefined;
  let expired = false;
  let open: () => void = () => {};
  const passed = new Promise<void>((resolve) => {
    open = resolve;
  });
  const start = (): void => {
    timer = setTimeout(() => {
      expired = true;
      open();
    }, graceMs);
  };
  if (signal.aborted) start();
  else signal.addEventListener('abort', start, { once: true });
  return {
    passed,
    isExpired: () => expired,
    dispose: () => {
      signal.removeEventListener('abort', start);
      clearTimeout(timer);
    },
  };
}
