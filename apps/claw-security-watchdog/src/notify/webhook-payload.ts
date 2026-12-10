import { addressLabel, isNoise, noiseLine, openFor } from './report-text';
import { safeText } from './safe-text';
import type { WatchdogAlertSummary } from '../alerting/types/alerting.types';
import type { NotifyReport } from './notify.types';

const MAX_ALERTS = 20;
const MAX_REPORT_LINES = 80;
/** Entries written into a digest's chat text. */
const TOP_ITEMS = 5;

function optionalText(value: string | null | undefined, max: number): string | null {
  return value === null || value === undefined ? null : safeText(value, max);
}

/** Chat tools read `<...>` in `text` as a mention or a disguised link, and request text is in it. */
function chatText(text: string): string {
  return text.replaceAll('<', '‹').replaceAll('>', '›');
}

/** Only these fields leave the service; every free-text one is redacted and capped. */
function alertFields(alert: WatchdogAlertSummary): Record<string, unknown> {
  return {
    id: alert.id,
    severity: alert.severity,
    outcome: alert.outcome ?? null,
    kind: optionalText(alert.kind, 80),
    domain: optionalText(alert.domain, 80),
    source: optionalText(alert.source, 100),
    summary: safeText(alert.explanation, 500),
    occurrences: alert.occurrenceCount ?? 1,
    detectedAt: alert.detectedAt?.toISOString() ?? null,
  };
}

export function alertPayload(
  type: 'alert' | 'reminder',
  alert: WatchdogAlertSummary,
  dashboardUrl: string,
): Record<string, unknown> {
  const lead =
    type === 'reminder'
      ? `Still unacknowledged after ${openFor(alert, new Date())}`
      : 'Watchdog alert';
  const served = alert.outcome === 'served' ? ' ATTACK SERVED.' : '';
  const address = addressLabel(alert);
  const from = address === null ? '' : ` From ${address}:`;
  return {
    type,
    text: chatText(
      `${lead}:${served}${from} ${safeText(alert.explanation, 300)} | Dashboard: ${dashboardUrl}`,
    ),
    alert: alertFields(alert),
    dashboardUrl,
  };
}

function digestItem(alert: WatchdogAlertSummary): string {
  const served = alert.outcome === 'served' ? 'SERVED ' : '';
  return `- ${served}${addressLabel(alert) ?? 'unknown address'}: ${safeText(alert.explanation, 150)}`;
}

export function digestPayload(
  alerts: readonly WatchdogAlertSummary[],
  lead: string | undefined,
  dashboardUrl: string,
): Record<string, unknown> {
  const listed = alerts.filter((alert) => !isNoise(alert));
  const noise = noiseLine(alerts);
  const top = [...listed]
    .sort((a, b) => Number(b.outcome === 'served') - Number(a.outcome === 'served'))
    .slice(0, TOP_ITEMS);
  const rest = listed.length - top.length;
  return {
    type: 'digest',
    text: chatText(
      [
        lead ?? `${alerts.length} findings`,
        noise,
        ...top.map(digestItem),
        rest > 0 ? `${rest} more on the dashboard.` : null,
        `Dashboard: ${dashboardUrl}`,
      ]
        .filter(Boolean)
        .join('\n'),
    ),
    total: alerts.length,
    noise,
    alerts: listed.slice(0, MAX_ALERTS).map(alertFields),
    notListed: Math.max(0, listed.length - MAX_ALERTS),
    dashboardUrl,
  };
}

export function reportPayload(report: NotifyReport, dashboardUrl: string): Record<string, unknown> {
  return {
    type: 'report',
    text: chatText(
      [
        report.subject,
        ...report.lines.slice(0, MAX_REPORT_LINES),
        `Dashboard: ${dashboardUrl}`,
      ].join('\n'),
    ),
    dashboardUrl,
  };
}
