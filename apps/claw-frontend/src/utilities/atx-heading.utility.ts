import type { MarkdownHeadingLine } from '@/types/markdown-scan.types';
import { hasLineTerminatorFrom, runLength } from '@/utilities/text-scan.utility';

function isSpaceOrTab(char: string): boolean {
  return char === ' ' || char === '\t';
}

/** Where the closing sequence of a heading starts: the longest tail of spaces, then `#`s, then spaces. */
function closingSequenceStart(line: string): number {
  let index = line.length;
  while (index > 0 && isSpaceOrTab(line.charAt(index - 1))) {
    index -= 1;
  }
  while (index > 0 && line.charAt(index - 1) === '#') {
    index -= 1;
  }
  while (index > 0 && isSpaceOrTab(line.charAt(index - 1))) {
    index -= 1;
  }
  return index;
}

/**
 * One ATX heading line (`## Title ##`) as its level and text, or null: exactly what
 * `/^ {0,3}(#{1,6})[ \t]+(.+?)[ \t]*#*[ \t]*$/u` captured. That pattern tried every split of the
 * trailing spaces for every length of the text, so a heading followed by 2,000 spaces took 1.8 s and
 * 20,000 did not finish in 90 s (2026-11-29). Here the line is read twice, once from each end.
 */
export function readAtxHeading(line: string): MarkdownHeadingLine | null {
  const indent = runLength(line, 0, (char) => char === ' ');
  const level = indent > 3 ? 0 : runLength(line, indent, (char) => char === '#');
  if (level === 0 || level > 6) {
    return null;
  }
  const gap = runLength(line, indent + level, isSpaceOrTab);
  const textStart = indent + level + gap;
  if (gap === 0 || hasLineTerminatorFrom(line, textStart)) {
    return null;
  }
  if (textStart === line.length) {
    // Spaces only: the pattern gave one of them back to the text, which needs a character.
    return gap > 1 ? { level, text: line.charAt(textStart - 1) } : null;
  }
  const textEnd = Math.max(textStart + 1, closingSequenceStart(line));
  return { level, text: line.slice(textStart, textEnd) };
}
