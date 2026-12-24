import { COMBINING_MARK, WIDE_CHARACTER } from '../constants/document-render.constants';

/** How many Latin letters wide a text is: East Asian characters and emoji take two, marks none. */
export function displayWidth(text: string): number {
  let width = 0;
  for (const char of text) {
    if (!COMBINING_MARK.test(char)) {
      width += WIDE_CHARACTER.test(char) ? 2 : 1;
    }
  }
  return width;
}

/** The lines a text takes in a box `width` Latin letters wide. */
export function wrappedLines(text: string, width: number): number {
  return text
    .split('\n')
    .reduce((lines, line) => lines + Math.max(1, Math.ceil(displayWidth(line) / width)), 0);
}

/**
 * A text cut into parts at most `width` wide, at a space when one is near. Every character is kept,
 * and none is cut in half or parted from its marks.
 */
export function splitByWidth(text: string, width: number): string[] {
  const parts: string[] = [];
  let part = '';
  let used = 0;
  for (const char of text) {
    const size = displayWidth(char);
    if (used + size > width && size > 0) {
      const space = part.lastIndexOf(' ');
      const end = space > part.length / 2 ? space : part.length;
      parts.push(part.slice(0, end));
      part = part.slice(end).trimStart();
      used = displayWidth(part);
    }
    part += char;
    used += size;
  }
  parts.push(part);
  return parts.filter((entry) => entry.length > 0);
}
