/** The wait after the given number of refused tries: it doubles from the base and stops at the ceiling. */
export function retryDelayMs(attempts: number, baseHours: number, maxHours: number): number {
  return Math.min(baseHours * 2 ** (attempts - 1), maxHours) * 3_600_000;
}
