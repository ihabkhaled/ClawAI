import { WATCHDOG_KINDS } from '@/constants/watchdog-kind.constants';
import type { TranslateFunction } from '@/types/i18n.types';

const KNOWN_KINDS: ReadonlySet<string> = new Set(WATCHDOG_KINDS);

const MISSING_KIND = '—';

/**
 * The readable name of a detector kind, or the value itself when the catalog has none. A joined `a+b`
 * kind takes the first part that has a name, as the service does. Old events have no kind.
 */
export function getWatchdogKindTitle(
  t: TranslateFunction,
  kind: string | null | undefined,
): string {
  if (!kind) {
    return MISSING_KIND;
  }
  const known = kind.split('+').find((part) => KNOWN_KINDS.has(part));
  return known === undefined ? kind : t(`adminWatchdog.kinds.${known}`);
}
