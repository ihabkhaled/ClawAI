import type { HighlightTiktokClock } from '../types/highlight-tiktok.types';

/** A clock that starts at `start` and runs with the real one. */
export function highlightTiktokClock(start: Date): HighlightTiktokClock {
  const offset = start.getTime() - Date.now();
  return () => new Date(Date.now() + offset);
}
