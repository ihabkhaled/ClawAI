import {
  WATCHDOG_FAMILY_LABEL_KEYS,
  WATCHDOG_SIGNATURE_FAMILY_NAMES,
} from '@/constants/watchdog-dashboard.constants';
import type { TranslateFunction } from '@/types/i18n.types';
import { getWatchdogKindTitle } from '@/utilities/watchdog-kind-title.utility';

/** An attack family in words: a signature category, "other"/"unknown", a detector kind or a name. */
export function getWatchdogFamilyTitle(t: TranslateFunction, family: string): string {
  const key = WATCHDOG_FAMILY_LABEL_KEYS.get(family);
  if (key !== undefined) {
    return t(key);
  }
  return WATCHDOG_SIGNATURE_FAMILY_NAMES.get(family) ?? getWatchdogKindTitle(t, family);
}
