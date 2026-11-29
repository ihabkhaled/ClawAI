import { LineMarkerSpace } from '@/enums/line-marker-space.enum';
import type { LineMarkerShape } from '@/types/markdown-scan.types';
import {
  isLineTerminatorChar,
  isWhitespaceChar,
  skipWhitespace,
} from '@/utilities/text-scan.utility';

/** Where the marker's match ends (after its spaces), or null when `index` holds no marker of the shape. */
function markerEnd(text: string, index: number, shape: LineMarkerShape): number | null {
  if (!shape.markers.has(text.charAt(index))) {
    return null;
  }
  const afterMarker = index + 1;
  if (shape.space === LineMarkerSpace.OPTIONAL_ONE) {
    return isWhitespaceChar(text.charAt(afterMarker)) ? afterMarker + 1 : afterMarker;
  }
  const end = skipWhitespace(text, afterMarker);
  return end > afterMarker ? end : null;
}

/**
 * Replaces a marker at the start of a line, together with the spaces before it (which may run over
 * blank lines) and after it, the way `replaceAll(/^\s*[-*+]\s+/gmu, …)` and `/^\s*>\s?/gmu` did.
 *
 * Those regexes re-read a run of blank lines from each of its line starts: 23 s on 200,000 newlines
 * (2026-11-29). Here every line start inside one run of spaces shares one look at the character
 * after it, so the text is read once.
 */
export function replaceLineMarkers(
  text: string,
  shape: LineMarkerShape,
  replacement: string,
): string {
  let output = '';
  let copiedUpTo = 0;
  let index = 0;
  while (index < text.length) {
    const isLineStart = index === 0 || isLineTerminatorChar(text.charAt(index - 1));
    if (!isLineStart) {
      index += 1;
      continue;
    }
    const markerAt = skipWhitespace(text, index);
    const end = markerEnd(text, markerAt, shape);
    if (end === null) {
      // Every line start up to `markerAt` reaches the same character and fails the same way.
      index = markerAt + 1;
      continue;
    }
    output += text.slice(copiedUpTo, index) + replacement;
    copiedUpTo = end;
    index = end;
  }
  return output + text.slice(copiedUpTo);
}
