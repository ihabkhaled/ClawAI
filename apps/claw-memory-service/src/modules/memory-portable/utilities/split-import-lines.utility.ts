/**
 * The non-blank lines of `body`, or null once there are more than `max`. Lines end at CRLF, LF
 * or a lone CR (a file saved on an old Mac or joined by a script), and one leading UTF-8 byte
 * order mark (Excel and Notepad write one) is dropped so the first row parses. It walks the
 * text once and stops at the first line over the cap, so a body of millions of line breaks is
 * never split into an array.
 */
export function splitImportLines(body: string, max: number): string[] | null {
  const lines: string[] = [];
  let start = body.startsWith('﻿') ? 1 : 0;
  for (let index = start; index <= body.length; index += 1) {
    // The end of the text closes the last line like a line feed does.
    const char = index === body.length ? '\n' : body.charAt(index);
    if (char !== '\n' && char !== '\r') continue;
    const line = body.slice(start, index);
    if (line.trim().length > 0) {
      if (lines.length >= max) return null;
      lines.push(line);
    }
    // CRLF is one break.
    if (char === '\r' && body.charAt(index + 1) === '\n') index += 1;
    start = index + 1;
  }
  return lines;
}
