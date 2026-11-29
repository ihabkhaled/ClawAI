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

/**
 * One SSE frame: `id`, `event` (the type) and a single JSON data line. A `<` is written as its JSON
 * escape: the parsed value is the same, and the bytes can never be read as markup.
 */
export function formatStreamFrame(event: HighlightStreamEvent): string {
  const frame = `id: ${event.id}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
  // eslint-disable-next-line unicorn/prefer-string-replace-all -- CodeQL reads only the regex form as an HTML escape
  return frame.replace(/</g, '\\u003c');
}
