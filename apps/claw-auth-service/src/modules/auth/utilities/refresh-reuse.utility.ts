/**
 * Whether a refresh token used at `usedAt` may still be presented at `now`. `graceMs` is the registry
 * setting `auth.refreshReuseGraceMs` (default 30 s); 0 allows only a presentation in the same millisecond.
 */
export function isWithinReuseGrace(usedAt: Date, now: Date, graceMs: number): boolean {
  const elapsed = now.getTime() - usedAt.getTime();
  return elapsed >= 0 && elapsed <= graceMs;
}
