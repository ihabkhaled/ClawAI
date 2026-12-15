import type { HighlightJobFailedPayload } from '@claw/shared-types';

import { HIGHLIGHT_FAILURE_EXTERNAL_KEY_PREFIX } from '../constants/system-ticket.constants';

/** A plain table cell: no pipes, no line breaks, bounded length. */
function cell(value: string | number | null): string {
  return String(value ?? 'n/a')
    .replaceAll(/[\r\n|]+/gu, ' ')
    .replaceAll(/\s+/gu, ' ')
    .slice(0, 300);
}

export function highlightFailureExternalKey(jobId: string): string {
  return `${HIGHLIGHT_FAILURE_EXTERNAL_KEY_PREFIX}${jobId}`;
}

export function highlightFailureTitle(payload: HighlightJobFailedPayload): string {
  return `Highlight job failed: ${cell(payload.failureCode)}`;
}

/**
 * Markdown for the admin who has to trace a failed Highlight job. Built from the event's safe fields
 * only (codes, counts, pick names), so it cannot contain a prompt, a URL, user text or a key.
 */
export function renderHighlightFailureTicket(payload: HighlightJobFailedPayload): string {
  const rows: Array<[string, string | number | null]> = [
    ['Job', payload.jobId],
    ['Owner', payload.userId],
    ['Plan', payload.planSlug],
    ['Failure code', payload.failureCode],
    ['Side', payload.side],
    ['Stage', payload.stage],
    ['Failed at', payload.failedAt],
  ];
  const reasons = payload.failureReasons.map(
    (reason) =>
      `| ${cell(reason.stage)} | ${cell(reason.code)} | ${cell(reason.side)} | ${cell(reason.provider)} | ${cell(reason.model)} | ${cell(reason.count)} |`,
  );
  return [
    'A Highlight Studio job ended FAILED on the system side. The user is not at fault; trace the named reasons below and fix or bypass the cause.',
    '',
    '| Field | Value |',
    '| --- | --- |',
    ...rows.map(([field, value]) => `| ${field} | ${cell(value)} |`),
    '',
    '## Failed stages',
    ...(reasons.length > 0
      ? [
          '| Stage | Code | Side | Provider | Model | Count |',
          '| --- | --- | --- | --- | --- | --- |',
          ...reasons,
        ]
      : ['- none recorded']),
  ].join('\n');
}
