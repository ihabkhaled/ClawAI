import type { QuietHours } from '../alerting/config';

/** Quiet hours hold back low-priority messages only. High alerts and served attacks ignore them. */
export function isQuietAt(now: Date, quiet: QuietHours | null): boolean {
  if (quiet === null) return false;
  const hour = now.getUTCHours();
  return quiet.start < quiet.end
    ? hour >= quiet.start && hour < quiet.end
    : hour >= quiet.start || hour < quiet.end;
}
