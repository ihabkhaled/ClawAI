import { HighlightEventType, type HighlightStreamEvent } from '@claw/shared-types';

import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';

/**
 * One frame off the channel or the replay list, or null. The id must be exactly
 * `<jobId>:<seq>` and the type a known one: both go on their own SSE line.
 */
export function parseStreamFrame(raw: string, jobId: string): HighlightStreamEvent | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Partial<HighlightStreamEvent>;
  const valid =
    record.jobId === jobId &&
    typeof record.seq === 'number' &&
    Number.isSafeInteger(record.seq) &&
    record.id === `${jobId}:${String(record.seq)}` &&
    typeof record.type === 'string' &&
    toEnumMember(HighlightEventType, record.type) !== null &&
    typeof record.data === 'object' &&
    record.data !== null;
  return valid ? (record as HighlightStreamEvent) : null;
}

/** One SSE frame: `id`, `event` (the type) and a single JSON data line. */
export function formatStreamFrame(event: HighlightStreamEvent): string {
  return `id: ${event.id}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
}
