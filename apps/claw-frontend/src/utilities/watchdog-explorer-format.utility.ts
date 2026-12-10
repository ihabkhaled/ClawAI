import { WATCHDOG_OUTCOME_LABEL_KEYS } from '@/constants/watchdog-attack.constants';
import {
  WATCHDOG_ALERT_STATUS_LABEL_KEYS,
  WATCHDOG_EVIDENCE_MAX_CHARS,
  WATCHDOG_SEVERITY_LABEL_KEYS,
  WATCHDOG_STATE_LABEL_KEYS,
  WATCHDOG_VERDICT_LABEL_KEYS,
} from '@/constants/watchdog-explorer.constants';
import type { WatchdogAttackOutcome } from '@/enums/watchdog-attack-outcome.enum';
import type { WatchdogExplorerSeverity } from '@/enums/watchdog-explorer-severity.enum';
import { WatchdogFilterField } from '@/enums/watchdog-filter-field.enum';
import type { WatchdogVerdict } from '@/enums/watchdog-verdict.enum';
import type { TranslateFunction } from '@/types/i18n.types';
import { getWatchdogKindTitle } from '@/utilities/watchdog-kind-title.utility';
import { toWatchdogEnumValue } from '@/utilities/watchdog-wire.utility';

/**
 * Evidence is untrusted text from logs. It is shown as a string inside a `<pre>`, never as HTML, and cut
 * to a fixed length so one huge field cannot freeze the page.
 */
export function formatWatchdogEvidence(
  evidence: unknown,
  maxChars: number = WATCHDOG_EVIDENCE_MAX_CHARS,
): { text: string; truncated: boolean } {
  if (evidence === null || evidence === undefined) {
    return { text: '', truncated: false };
  }
  let text: string;
  if (typeof evidence === 'string') {
    text = evidence;
  } else {
    try {
      text = JSON.stringify(evidence, null, 2) ?? '';
    } catch {
      text = String(evidence);
    }
  }
  if (text.length <= maxChars) {
    return { text, truncated: false };
  }
  return { text: text.slice(0, maxChars), truncated: true };
}

/** A translated label, or the raw wire value when no label exists (sources and kinds are open sets). */
export function translateWatchdogValue(
  t: TranslateFunction,
  keyPrefix: string,
  raw: string,
  keyOf: (raw: string) => string = (value) => toWatchdogEnumValue(value),
): string {
  const key = `${keyPrefix}.${keyOf(raw)}`;
  const label = t(key);
  return label === key ? raw : label;
}

/** How a facet value is written: severity and state words and domain names are translated, the rest is raw. */
export function getWatchdogFacetLabel(
  t: TranslateFunction,
  field: WatchdogFilterField,
  value: string,
): string {
  switch (field) {
    case WatchdogFilterField.SEVERITY: {
      const key = WATCHDOG_SEVERITY_LABEL_KEYS[value as WatchdogExplorerSeverity];
      return key === undefined ? value : t(key);
    }
    case WatchdogFilterField.STATE: {
      const key = WATCHDOG_STATE_LABEL_KEYS[value];
      return key === undefined ? value : t(key);
    }
    case WatchdogFilterField.VERDICT: {
      const key = WATCHDOG_VERDICT_LABEL_KEYS[value as WatchdogVerdict];
      return key === undefined ? value : t(key);
    }
    case WatchdogFilterField.STATUS:
      return translateWatchdogMapped(t, WATCHDOG_ALERT_STATUS_LABEL_KEYS, value);
    case WatchdogFilterField.OUTCOME: {
      // One query field, two vocabularies: attack outcomes (alerts, events) and action outcomes.
      const key = WATCHDOG_OUTCOME_LABEL_KEYS[value as WatchdogAttackOutcome];
      return key === undefined
        ? translateWatchdogValue(t, 'adminWatchdog.actions.outcome', value)
        : t(key);
    }
    case WatchdogFilterField.KIND:
      return getWatchdogKindTitle(t, value);
    case WatchdogFilterField.DOMAIN:
      return translateWatchdogValue(t, 'adminWatchdog.heartbeats.domains', value);
    default:
      return value;
  }
}

/** A label looked up in a key map, or the raw wire word when the map has no entry. */
export function translateWatchdogMapped(
  t: TranslateFunction,
  keys: Readonly<Record<string, string>>,
  raw: string,
): string {
  const key = keys[raw];
  return key === undefined ? raw : t(key);
}
