import { MARKDOWN_BULLET_MARKER } from '@/constants/markdown-scan.constants';
import type { MarkdownHeadingLine } from '@/types/markdown-scan.types';
import { hasLineTerminatorFrom, runLength, skipWhitespace } from '@/utilities/text-scan.utility';

// One line of a Thread being exported as HTML, read the way the export's regexes read it
// (`^(#{1,6})\s+(.*)$` and the list patterns). Each of those regexes re-read the line for every space
// it could give back when a line separator followed the text: 0.7 s at 20,000 spaces (2026-11-29).

function isAsciiDigit(char: string): boolean {
  return char >= '0' && char <= '9';
}

/** The text after `markerEnd` and its spaces, or null when no space follows or a line separator does. */
function textAfterMarker(line: string, markerEnd: number): string | null {
  const textStart = skipWhitespace(line, markerEnd);
  if (textStart === markerEnd || hasLineTerminatorFrom(line, textStart)) {
    return null;
  }
  return line.slice(textStart);
}

/** `# Title` (up to six `#`, then a space): its level and text, or null. */
export function exportHeadingOf(line: string): MarkdownHeadingLine | null {
  const level = runLength(line, 0, (char) => char === '#');
  if (level === 0 || level > 6) {
    return null;
  }
  const text = textAfterMarker(line, level);
  return text === null ? null : { level, text };
}

/** `- item`, `* item` or `+ item`, spaces allowed before the marker: the item's text, or null. */
export function exportBulletItemOf(line: string): string | null {
  const markerAt = skipWhitespace(line, 0);
  return MARKDOWN_BULLET_MARKER.markers.has(line.charAt(markerAt))
    ? textAfterMarker(line, markerAt + 1)
    : null;
}

/** `1. item` or `1) item`, spaces allowed before the number: the item's text, or null. */
export function exportOrderedItemOf(line: string): string | null {
  const digitsAt = skipWhitespace(line, 0);
  const digits = runLength(line, digitsAt, isAsciiDigit);
  const delimiter = line.charAt(digitsAt + digits);
  return digits > 0 && (delimiter === '.' || delimiter === ')')
    ? textAfterMarker(line, digitsAt + digits + 1)
    : null;
}
