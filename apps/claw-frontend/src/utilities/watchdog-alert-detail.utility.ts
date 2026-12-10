import {
  WATCHDOG_MATCH_PART_LABEL_KEYS,
  WATCHDOG_SOURCE_ADDRESS_PATTERN,
} from '@/constants/watchdog-attack.constants';
import { WATCHDOG_ALERT_STATUS_LABEL_KEYS } from '@/constants/watchdog-explorer.constants';
import type { TranslateFunction } from '@/types/i18n.types';
import type { WatchdogAlert } from '@/types/security-watchdog.types';
import type {
  WatchdogAlertEvidence,
  WatchdogAlertGuidance,
  WatchdogDetailField,
} from '@/types/watchdog-attack.types';
import { formatDateTimeSafe } from '@/utilities';
import { getWatchdogOutcomePill } from '@/utilities/watchdog-attack-outcome.utility';
import { translateWatchdogMapped } from '@/utilities/watchdog-explorer-format.utility';
import { getWatchdogKindTitle } from '@/utilities/watchdog-kind-title.utility';

const MISSING = '—';

function outcomeLabel(t: TranslateFunction, outcome: string): string {
  const { labelKey } = getWatchdogOutcomePill(outcome);
  return labelKey === null ? outcome : t(labelKey);
}

/** A field only older log lines lack: shown when recorded, left out otherwise. */
function optionalField(label: string, value: string | undefined): WatchdogDetailField[] {
  return value === undefined ? [] : [{ label, value }];
}

/** The history of an alert; it needs only the list row, so it shows before the detail arrives. */
export function getWatchdogAlertHistoryFields(
  t: TranslateFunction,
  alert: WatchdogAlert,
): WatchdogDetailField[] {
  const counts = Object.entries(alert.outcomeCounts ?? {})
    .map(([outcome, count]) => `${outcomeLabel(t, outcome)}: ${count}`)
    .join('\n');
  const fields: WatchdogDetailField[] = [
    {
      label: t('adminWatchdog.pages.alerts.kind'),
      value: alert.kind ? getWatchdogKindTitle(t, alert.kind) : MISSING,
    },
    {
      label: t('adminWatchdog.pages.alerts.firstSeen'),
      value: formatDateTimeSafe(alert.firstSeenAt ?? alert.createdAt),
    },
    {
      label: t('adminWatchdog.pages.alerts.lastSeen'),
      value: formatDateTimeSafe(alert.lastSeenAt ?? alert.createdAt),
    },
    {
      label: t('adminWatchdog.pages.alerts.occurrences'),
      value: String(alert.occurrenceCount ?? 1),
    },
    {
      label: t('adminWatchdog.pages.facet.status'),
      value: translateWatchdogMapped(t, WATCHDOG_ALERT_STATUS_LABEL_KEYS, alert.status ?? MISSING),
    },
    { label: t('adminWatchdog.pages.alerts.id'), value: alert.id },
  ];
  return counts === ''
    ? fields
    : [...fields, { label: t('adminWatchdog.attack.detail.outcomeCounts'), value: counts }];
}

export function getWatchdogWhoFields(
  t: TranslateFunction,
  source: string | null,
  evidence: WatchdogAlertEvidence | null,
): WatchdogDetailField[] {
  return [
    { label: t('adminWatchdog.attack.detail.address'), value: source ?? MISSING },
    { label: t('adminWatchdog.attack.detail.userAgent'), value: evidence?.userAgent ?? MISSING },
    { label: t('adminWatchdog.attack.detail.referer'), value: evidence?.referer ?? MISSING },
    ...optionalField(t('adminWatchdog.attack.detail.scanner'), evidence?.scanner),
  ];
}

export function getWatchdogWhatFields(
  t: TranslateFunction,
  evidence: WatchdogAlertEvidence,
): WatchdogDetailField[] {
  const matches = evidence.matches
    .map(({ category, part, pattern }) => {
      const where = translateWatchdogMapped(t, WATCHDOG_MATCH_PART_LABEL_KEYS, part);
      return [category, where, pattern].filter((entry) => entry !== '').join(' · ');
    })
    .join('\n');
  return [
    { label: t('adminWatchdog.attack.detail.method'), value: evidence.method ?? MISSING },
    { label: t('adminWatchdog.attack.detail.path'), value: evidence.path ?? MISSING },
    ...optionalField(t('adminWatchdog.attack.detail.host'), evidence.host),
    ...optionalField(t('adminWatchdog.attack.detail.upstream'), evidence.upstream),
    ...optionalField(t('adminWatchdog.attack.detail.requestId'), evidence.requestId),
    { label: t('adminWatchdog.attack.detail.matches'), value: matches || MISSING },
    { label: t('adminWatchdog.attack.detail.logFile'), value: evidence.logFile ?? MISSING },
    { label: t('adminWatchdog.attack.detail.logLine'), value: evidence.line ?? MISSING },
  ];
}

export function getWatchdogResponseFields(
  t: TranslateFunction,
  evidence: WatchdogAlertEvidence,
): WatchdogDetailField[] {
  return [
    { label: t('adminWatchdog.attack.detail.status'), value: String(evidence.status ?? MISSING) },
    { label: t('adminWatchdog.attack.detail.bytes'), value: String(evidence.bytesSent ?? MISSING) },
  ];
}

/** The parts of the service's advice that have text, under translated labels. */
export function getWatchdogGuidanceFields(
  t: TranslateFunction,
  guidance: WatchdogAlertGuidance,
): WatchdogDetailField[] {
  return [
    { label: t('adminWatchdog.attack.guidance.meaning'), value: guidance.meaning },
    { label: t('adminWatchdog.attack.guidance.falsePositives'), value: guidance.falsePositives },
    { label: t('adminWatchdog.attack.guidance.check'), value: guidance.check },
    { label: t('adminWatchdog.attack.guidance.escalate'), value: guidance.escalate },
  ].filter((field) => field.value !== '');
}

/** A `grep` for the address in the access log, or null when the source is not safely an address. */
export function buildWatchdogLogSearchCommand(source: string | null): string | null {
  return source !== null && WATCHDOG_SOURCE_ADDRESS_PATTERN.test(source)
    ? `sudo grep -F -- '${source}' /var/log/claw-nginx/access.log`
    : null;
}
