/**
 * The watchdog service writes lowercase, hyphenated words ('db-postgres', 'high'); this page's enums
 * are upper snake case ('DB_POSTGRES', 'HIGH'). One translation, here, at the edge of the API — the
 * page and its tables only ever see the enum values.
 */
export function toWatchdogEnumValue(raw: string | null | undefined): string {
  return (raw ?? '').trim().toUpperCase().replaceAll('-', '_');
}

export function withWatchdogDomain<T extends { domain: string | null }>(
  row: T,
): Omit<T, 'domain'> & { domain: string } {
  return { ...row, domain: toWatchdogEnumValue(row.domain) };
}
