import type { FileContentResponse } from '../types/context.types';

/**
 * Identity of an attachment: its name with its bytes, else its name, length and text. Two names for
 * the same bytes stay two files, so the user can still ask about either name. Null when there is
 * nothing to compare, so such a file is never treated as a copy.
 */
function contentKey(file: FileContentResponse): string | null {
  if (file.content !== null && file.content.length > 0) {
    return `bytes:${file.filename}:${file.mimeType}:${file.content}`;
  }
  const text = file.extractedText?.trim() ?? '';
  return text.length === 0
    ? null
    : `text:${file.filename}:${String(file.media?.durationMs ?? '')}:${text}`;
}

/**
 * The same file attached twice (a re-upload, or sent again in a follow-up) is one file: the first
 * copy stays. `currentDropped` counts this turn's removed copies, so they are not reported unreadable.
 */
export function dedupeAttachments(
  current: readonly FileContentResponse[],
  earlier: readonly FileContentResponse[],
): { current: FileContentResponse[]; earlier: FileContentResponse[]; currentDropped: number } {
  const seen = new Set<string>();
  const keep = (file: FileContentResponse): boolean => {
    const key = contentKey(file);
    if (key === null) {
      return true;
    }
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  };
  const kept = current.filter(keep);
  return {
    current: kept,
    earlier: earlier.filter(keep),
    currentDropped: current.length - kept.length,
  };
}
