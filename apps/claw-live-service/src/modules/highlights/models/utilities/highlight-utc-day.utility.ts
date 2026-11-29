/** Midnight UTC of the day `at` falls in: the platform budget's day. */
export function highlightUtcDayStart(at: Date): Date {
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
}
