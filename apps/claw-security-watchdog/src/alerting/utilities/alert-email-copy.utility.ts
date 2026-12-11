import type { AiEmailAdvice } from '../../ai-alerts/ai-alerts.types';
import { getDetectorGuidance } from '../../catalog/detector-catalog';
import { classifyVerdict } from '../../explorer/classify-verdict';
import { addressLabel, isNoise, noiseLine, requestedPath } from '../../notify/report-text';
import { OUTCOME_LABELS, OUTCOME_MEANINGS } from '../../outcome/attack-outcome.constants';
import type { NotifyReport } from '../../notify/notify.types';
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

type OutcomeFacts = Pick<
  WatchdogAlertSummary,
  'kind' | 'outcome' | 'occurrenceCount' | 'severity' | 'explanation' | 'domain' | 'source'
>;

/** Label/value rows that answer "did it work, and what now". Empty parts are left out. */
function explainingRows(alert: OutcomeFacts): [string, string][] {
  const guidance = getDetectorGuidance(alert.kind);
  const verdict = classifyVerdict({
    domain: alert.domain,
    source: alert.source,
    severity: alert.severity === 'high' ? 'confirmed-threat' : 'suspicious',
    summary: alert.explanation,
    rawEvidence: alert.kind === undefined ? {} : { kind: alert.kind },
  });
  const rows: [string, string | undefined][] = [
    [
      'Outcome',
      alert.outcome === undefined
        ? undefined
        : `${OUTCOME_LABELS[alert.outcome]}. ${OUTCOME_MEANINGS[alert.outcome]}`,
    ],
    ['Kind', alert.kind],
    ['Verdict', verdict],
    [
      'Occurrences',
      alert.occurrenceCount === undefined ? undefined : String(alert.occurrenceCount),
    ],
    ['What to check', guidance?.check],
    ['Act when', guidance?.escalate],
  ];
  return rows.filter((row): row is [string, string] => row[1] !== undefined);
}

function immediateSubject(
  alert: Pick<WatchdogAlertSummary, 'recommendedAction' | 'outcome' | 'explanation' | 'source'> &
    Partial<Pick<WatchdogAlertSummary, 'campaign'>>,
  severityLabel: string,
): string {
  const target = [addressLabel(alert), requestedPath(alert)].filter(Boolean).join(' ');
  const about = target === '' ? '' : `: ${target}`;
  if (alert.outcome === 'served') {
    return `[ClawAI Watchdog] ATTACK SERVED — ${severityLabel} severity${about}`;
  }
  const answer =
    alert.outcome === undefined ? '' : ` (${OUTCOME_LABELS[alert.outcome].toLowerCase()})`;
  return `[ClawAI Watchdog] ${actionLabel(alert.recommendedAction)} — ${severityLabel} severity${answer}${about}`;
}

const ADVICE_HEADING = 'AI explanation (advice only, it can be wrong):';

/** Every line starts with our own label, so a model cannot write a line that passes for ours. */
function adviceLines(advice: AiEmailAdvice): string[] {
  return [
    `Assessment: ${advice.assessment}`,
    `Explanation: ${advice.explanation}`,
    ...advice.steps.map((step) => `Suggested check: ${step}`),
  ];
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
    | 'kind'
    | 'outcome'
    | 'occurrenceCount'
  > &
    Partial<Pick<WatchdogAlertSummary, 'campaign'>>,
  dashboardUrl: string,
  note?: string,
  advice: AiEmailAdvice | null = null,
): RenderedWatchdogEmail {
  const severityLabel = alert.severity === 'high' ? 'High' : 'Low';
  const subject = immediateSubject(alert, severityLabel);
  const detectedAt = formatDetectedAt(alert.detectedAt);
  const explaining = explainingRows(alert);

  const textLines = [
    note ?? null,
    `Severity: ${severityLabel}`,
    `Confidence: ${formatConfidence(alert.confidence)}`,
    alert.source ? `Source: ${alert.source}` : null,
    detectedAt ? `Detected at: ${detectedAt}` : null,
    ...explaining.map(([label, value]) => `${label}: ${value}`),
    '',
    'What the watchdog found:',
    alert.explanation,
    '',
    ...(advice === null ? [] : [ADVICE_HEADING, ...adviceLines(advice), '']),
    `Dashboard: ${dashboardUrl}`,
  ].filter((line): line is string => line !== null);

  const metaRows = [
    `<tr><td><strong>Severity</strong></td><td>${escapeHtml(severityLabel)}</td></tr>`,
    `<tr><td><strong>Confidence</strong></td><td>${escapeHtml(formatConfidence(alert.confidence))}</td></tr>`,
    alert.source
      ? `<tr><td><strong>Source</strong></td><td>${escapeHtml(alert.source)}</td></tr>`
      : '',
    detectedAt
      ? `<tr><td><strong>Detected at</strong></td><td>${escapeHtml(detectedAt)}</td></tr>`
      : '',
    ...explaining.map(
      ([label, value]) =>
        `<tr><td><strong>${escapeHtml(label)}</strong></td><td>${escapeHtml(value)}</td></tr>`,
    ),
  ].join('');

  const html = [
    ...(note === undefined ? [] : [`<p><strong>${escapeHtml(note)}</strong></p>`]),
    `<p>ClawAI Security Watchdog — <strong>${escapeHtml(actionLabel(alert.recommendedAction))}</strong>.</p>`,
    `<table>${metaRows}</table>`,
    '<p><strong>What the watchdog found:</strong></p>',
    `<p>${escapeHtml(alert.explanation)}</p>`,
    ...(advice === null
      ? []
      : [
          `<p><strong>${escapeHtml(ADVICE_HEADING)}</strong></p>`,
          ...adviceLines(advice).map((line) => `<div>${escapeHtml(line)}</div>`),
        ]),
    `<p><a href="${escapeHtml(dashboardUrl)}">Open the watchdog dashboard</a></p>`,
  ].join('\n');

  return { subject, text: textLines.join('\n'), html };
}

/** "12 got nothing back, 0 served, 1 needs review." Empty when no alert is about a request. */
function digestOutcomeLine(alerts: readonly Pick<WatchdogAlertSummary, 'outcome'>[]): string {
  const outcomes = alerts.flatMap((alert) => (alert.outcome === undefined ? [] : [alert.outcome]));
  if (outcomes.length === 0) return '';
  const served = outcomes.filter((outcome) => outcome === 'served').length;
  const review = outcomes.filter(
    (outcome) => outcome === 'server-error' || outcome === 'unknown',
  ).length;
  const nothing = outcomes.length - served - review;
  return `Attack requests: ${nothing} got nothing back, ${served} served, ${review} need review.`;
}

/** Alerts written out in one digest; the rest are counted and left to the dashboard. */
const DIGEST_LISTED_MAX = 100;

type DigestAlert = Pick<
  WatchdogAlertSummary,
  'findingId' | 'confidence' | 'explanation' | 'domain' | 'source' | 'detectedAt' | 'outcome'
> &
  Partial<Pick<WatchdogAlertSummary, 'campaign' | 'outcomeCounts'>>;

/** What a digest entry is headed by: who sent it, falling back to what is known. */
function digestTitle(alert: DigestAlert): string {
  return addressLabel(alert) ?? alert.domain ?? alert.findingId;
}

/**
 * One email for every low-severity alert claimed into a digest batch. `lead` is the one-sentence
 * summary it opens with. Noise campaigns take one line between them.
 */
export function renderDigestEmail(
  alerts: readonly DigestAlert[],
  dashboardUrl: string,
  lead?: string,
): RenderedWatchdogEmail {
  const served = alerts.filter(
    (alert) => alert.outcome === 'served' || (alert.outcomeCounts?.served ?? 0) > 0,
  ).length;
  const count = `${alerts.length} finding${alerts.length === 1 ? '' : 's'}`;
  const subject =
    served > 0
      ? `[ClawAI Watchdog] ATTACK SERVED in digest — ${count}, ${served} served`
      : `[ClawAI Watchdog] Low-severity digest — ${count}`;

  const notable = alerts.filter((alert) => !isNoise(alert));
  const listed = notable.slice(0, DIGEST_LISTED_MAX);
  const folded = alerts.length - notable.length;
  const summaryLines = [
    lead ?? digestOutcomeLine(alerts),
    noiseLine(alerts) ?? '',
    folded > 0
      ? `${folded} of the ${count} ${folded === 1 ? 'is' : 'are'} refused scanner noise, summed up in one line and not listed below.`
      : '',
    notable.length > listed.length
      ? `${notable.length - listed.length} more are on the dashboard.`
      : '',
  ].filter((line) => line !== '');

  const textItems = listed.map((alert, index) => {
    const detectedAt = formatDetectedAt(alert.detectedAt);
    return [
      `${index + 1}. ${digestTitle(alert)} (confidence ${formatConfidence(alert.confidence)})`,
      detectedAt ? `   Detected at: ${detectedAt}` : null,
      alert.outcome === undefined ? null : `   Outcome: ${OUTCOME_LABELS[alert.outcome]}`,
      `   ${alert.explanation}`,
    ]
      .filter((line): line is string => line !== null)
      .join('\n');
  });

  const text = [
    ...summaryLines,
    '',
    `${count} in this digest:`,
    '',
    ...textItems,
    '',
    `Dashboard: ${dashboardUrl}`,
  ].join('\n');

  const htmlItems = listed
    .map((alert) => {
      const detectedAt = formatDetectedAt(alert.detectedAt);
      return [
        '<li>',
        `<strong>${escapeHtml(digestTitle(alert))}</strong> `,
        `(confidence ${escapeHtml(formatConfidence(alert.confidence))})`,
        detectedAt ? `<br/><em>${escapeHtml(detectedAt)}</em>` : '',
        alert.outcome === undefined ? '' : `<br/>${escapeHtml(OUTCOME_LABELS[alert.outcome])}`,
        `<br/>${escapeHtml(alert.explanation)}`,
        '</li>',
      ].join('');
    })
    .join('\n');

  const html = [
    ...summaryLines.map((line) => `<p>${escapeHtml(line)}</p>`),
    `<p>${count} in this digest:</p>`,
    `<ul>${htmlItems}</ul>`,
    `<p><a href="${escapeHtml(dashboardUrl)}">Open the watchdog dashboard</a></p>`,
  ].join('\n');

  return { subject, text, html };
}

/** A plain-text report (the weekly one). Every line is escaped for the HTML part. */
export function renderReportEmail(
  report: NotifyReport,
  dashboardUrl: string,
): RenderedWatchdogEmail {
  return {
    subject: report.subject,
    text: [...report.lines, '', `Dashboard: ${dashboardUrl}`].join('\n'),
    html: [
      ...report.lines.map((line) => (line === '' ? '<br/>' : `<div>${escapeHtml(line)}</div>`)),
      `<p><a href="${escapeHtml(dashboardUrl)}">Open the watchdog dashboard</a></p>`,
    ].join('\n'),
  };
}
