import { execFrom } from './exec-from.utility';
import type { LazySpan } from '../types/lazy-span.types';

/**
 * Each `open … close` span, in order, exactly as the global lazy pattern `open[\s\S]*?close`
 * finds them: an `open` match, then the first `close` match after it. `open` and `close` are
 * global, fixed-length patterns (a literal, maybe case-insensitive or ending in `\b`). When an
 * `open` has no `close` after it, no later `open` can have one either, so the scan stops; the lazy
 * pattern instead rescanned the rest from every later `open` (200,000 characters of `<item>` held
 * the thread for 1.2 s, 2026-11-29).
 */
export function* lazySpans(
  text: string,
  open: RegExp,
  close: RegExp,
): Generator<LazySpan, void, undefined> {
  let from = 0;
  for (;;) {
    const opened = execFrom(text, open, from);
    if (opened === null) {
      return;
    }
    const bodyStart = opened.index + opened[0].length;
    const closed = execFrom(text, close, bodyStart);
    if (closed === null) {
      return;
    }
    const end = closed.index + closed[0].length;
    yield { start: opened.index, bodyStart, bodyEnd: closed.index, end };
    from = Math.max(end, opened.index + 1);
  }
}
