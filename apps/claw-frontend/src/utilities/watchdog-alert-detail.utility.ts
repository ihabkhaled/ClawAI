import { WATCHDOG_ALERT_STATUS_LABEL_KEYS } from '@/constants/watchdog-explorer.constants';
import type { TranslateFunction } from '@/types/i18n.types';
import type { WatchdogAlert } from '@/types/security-watchdog.types';
import { formatDateTimeSafe } from '@/utilities';
import { translateWatchdogMapped } from '@/utilities/watchdog-explorer-format.utility';

/** The label/value pairs of an expanded alert. */
export function getWatchdogAlertDetails(
  t: TranslateFunction,
  alert: WatchdogAlert,
): Array<{ label: string; value: string }> {
  return [
    { label: t('adminWatchdog.pages.alerts.kind'), value: alert.kind ?? '—' },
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
      value: translateWatchdogMapped(t, WATCHDOG_ALERT_STATUS_LABEL_KEYS, alert.status ?? '—'),
    },
    { label: t('adminWatchdog.pages.alerts.id'), value: alert.id },
  ];
}
