import { safeText } from '../../notify/safe-text';
import {
  WATCHDOG_IMMEDIATE_ALERTS_PER_HOUR,
  WATCHDOG_SUMMARY_LISTED_MAX,
} from '../constants/alerting.constants';
import type { NotifyReport } from '../../notify/notify.types';
import type { WatchdogAlertSummary } from '../types/alerting.types';

/** The one message standing in for the high alerts the hourly budget held back. */
export function overflowReport(alerts: readonly WatchdogAlertSummary[]): NotifyReport {
  const served = alerts.filter((alert) => alert.outcome === 'served').length;
  const listed = [...alerts]
    .sort((a, b) => Number(b.outcome === 'served') - Number(a.outcome === 'served'))
    .slice(0, WATCHDOG_SUMMARY_LISTED_MAX);
  const rest = alerts.length - listed.length;
  const count = `${alerts.length} more high alert${alerts.length === 1 ? '' : 's'}`;
  return {
    subject: `[ClawAI Watchdog] ${count}${served > 0 ? `, ${served} ATTACK SERVED` : ''}`,
    lines: [
      `${count} came in after the limit of ${WATCHDOG_IMMEDIATE_ALERTS_PER_HOUR} immediate messages an hour. All of them are on the dashboard.`,
      '',
      ...listed.map(
        (alert) =>
          `${alert.outcome === 'served' ? 'SERVED ' : ''}${safeText(alert.source ?? 'unknown', 100)}: ${safeText(alert.explanation, 200)}`,
      ),
      ...(rest > 0 ? [`${rest} more not listed.`] : []),
    ],
  };
}
