/** The UTC day, `YYYY-MM-DD`, of the daily paid-call counter. */
export function highlightSourceFetchDay(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}
