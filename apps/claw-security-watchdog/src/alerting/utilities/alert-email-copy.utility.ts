import type { WatchdogAlertSummary } from '../types/alerting.types';

export interface RenderedWatchdogEmail {
  subject: string;
  text: string;
  html: string;
}

/**
 * Escapes the five HTML-significant characters. `explanation`, `domain` and `source` ultimately
 * come from the AI analysis module reading untrusted log/network evidence, so none of it is
 * trusted to be safe markup — mirrors the manual escape `AuthEmailAdapter.appendCode` uses for
 * the same reason (auth-service has no shared HTML-email renderer either).
 */
function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatConfidence(confidence: number): string {
  return `${Math.round(confidence * 100)}%`;
}

function formatDetectedAt(detectedAt: Date | null): string | null {
  return detectedAt ? detectedAt.toISOString() : null;
}

function actionLabel(recommendedAction: WatchdogAlertSummary['recommendedAction']): string {
  return recommendedAction === 'auto-act' ? 'Action recommended' : 'Possible threat';
}

/**
 * This is an operator-mailbox notification, not a user-facing message — like
 * `AuthEmailAdapter.sendDeploymentNotification`, it is deliberately plain English and NOT run
 * through the i18n dictionaries (rule 20 scopes user-facing frontend copy; the account this
 * reaches, `CONTACT_EMAIL_TO`, belongs to no user and has no language preference to read).
 */
export function renderImmediateAlertEmail(
  alert: Pick<
    WatchdogAlertSummary,
    | 'recommendedAction'
    | 'severity'
    | 'confidence'
    | 'explanation'
    | 'domain'
    | 'source'
    | 'detectedAt'
  >,
  dashboardUrl: string,
): RenderedWatchdogEmail {
  const severityLabel = alert.severity === 'high' ? 'High' : 'Low';
  const subject = `[ClawAI Watchdog] ${actionLabel(alert.recommendedAction)} — ${severityLabel} severity`;
  const detectedAt = formatDetectedAt(alert.detectedAt);

  const textLines = [
    `Severity: ${severityLabel}`,
    `Recommended action: ${alert.recommendedAction}`,
    `Confidence: ${formatConfidence(alert.confidence)}`,
    alert.domain ? `Domain: ${alert.domain}` : null,
    alert.source ? `Source: ${alert.source}` : null,
    detectedAt ? `Detected at: ${detectedAt}` : null,
    '',
    'What the watchdog found:',
    alert.explanation,
    '',
    `Dashboard: ${dashboardUrl}`,
  ].filter((line): line is string => line !== null);

  const metaRows = [
    `<tr><td><strong>Severity</strong></td><td>${escapeHtml(severityLabel)}</td></tr>`,
    `<tr><td><strong>Recommended action</strong></td><td>${escapeHtml(alert.recommendedAction)}</td></tr>`,
    `<tr><td><strong>Confidence</strong></td><td>${escapeHtml(formatConfidence(alert.confidence))}</td></tr>`,
    alert.domain
      ? `<tr><td><strong>Domain</strong></td><td>${escapeHtml(alert.domain)}</td></tr>`
      : '',
    alert.source
      ? `<tr><td><strong>Source</strong></td><td>${escapeHtml(alert.source)}</td></tr>`
      : '',
    detectedAt
      ? `<tr><td><strong>Detected at</strong></td><td>${escapeHtml(detectedAt)}</td></tr>`
      : '',
  ].join('');

  const html = [
    `<p>ClawAI Security Watchdog — <strong>${escapeHtml(actionLabel(alert.recommendedAction))}</strong>.</p>`,
    `<table>${metaRows}</table>`,
    '<p><strong>What the watchdog found:</strong></p>',
    `<p>${escapeHtml(alert.explanation)}</p>`,
    `<p><a href="${escapeHtml(dashboardUrl)}">Open the watchdog dashboard</a></p>`,
  ].join('\n');

  return { subject, text: textLines.join('\n'), html };
}

/** One email for every low-severity alert claimed into a digest batch. */
export function renderDigestEmail(
  alerts: readonly Pick<
    WatchdogAlertSummary,
    'findingId' | 'confidence' | 'explanation' | 'domain' | 'source' | 'detectedAt'
  >[],
  dashboardUrl: string,
): RenderedWatchdogEmail {
  const subject = `[ClawAI Watchdog] Low-severity digest — ${alerts.length} finding${alerts.length === 1 ? '' : 's'}`;

  const textItems = alerts.map((alert, index) => {
    const detectedAt = formatDetectedAt(alert.detectedAt);
    return [
      `${index + 1}. ${alert.domain ?? alert.source ?? alert.findingId} (confidence ${formatConfidence(alert.confidence)})`,
      detectedAt ? `   Detected at: ${detectedAt}` : null,
      `   ${alert.explanation}`,
    ]
      .filter((line): line is string => line !== null)
      .join('\n');
  });

  const text = [
    `${alerts.length} low-severity watchdog finding${alerts.length === 1 ? '' : 's'} since the last digest:`,
    '',
    ...textItems,
    '',
    `Dashboard: ${dashboardUrl}`,
  ].join('\n');

  const htmlItems = alerts
    .map((alert) => {
      const detectedAt = formatDetectedAt(alert.detectedAt);
      return [
        '<li>',
        `<strong>${escapeHtml(alert.domain ?? alert.source ?? alert.findingId)}</strong> `,
        `(confidence ${escapeHtml(formatConfidence(alert.confidence))})`,
        detectedAt ? `<br/><em>${escapeHtml(detectedAt)}</em>` : '',
        `<br/>${escapeHtml(alert.explanation)}`,
        '</li>',
      ].join('');
    })
    .join('\n');

  const html = [
    `<p>${alerts.length} low-severity watchdog finding${alerts.length === 1 ? '' : 's'} since the last digest.</p>`,
    `<ul>${htmlItems}</ul>`,
    `<p><a href="${escapeHtml(dashboardUrl)}">Open the watchdog dashboard</a></p>`,
  ].join('\n');

  return { subject, text, html };
}
