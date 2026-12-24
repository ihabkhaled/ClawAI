import { CONTENT_LINE_MAX_OCTETS, CRLF } from '../constants/niche.constants';
import type { ContentLine } from '../types/niche.types';
import { cleanText } from './text.utility';

/** ICS and VCF text escaping, so a title can never add a property. */
export function escapeContentValue(value: string): string {
  return cleanText(value)
    .replaceAll('\\', '\\\\')
    .replaceAll(';', String.raw`\;`)
    .replaceAll(',', String.raw`\,`)
    .replaceAll('\n', String.raw`\n`);
}

/** A parameter value; one with a separator in it is quoted. */
export function contentParameter(value: string): string {
  return /[:;,]/u.test(value) ? `"${value.replaceAll('"', '')}"` : value;
}

/** Folds at 75 octets without cutting a UTF-8 character. */
export function foldLine(line: string): string {
  const parts: string[] = [];
  let part = '';
  let size = 0;
  for (const char of line) {
    const octets = Buffer.byteLength(char);
    if (size + octets > CONTENT_LINE_MAX_OCTETS) {
      parts.push(part);
      part = ' ';
      size = 1;
    }
    part += char;
    size += octets;
  }
  parts.push(part);
  return parts.join(CRLF);
}

export function joinContentLines(lines: readonly string[]): Buffer {
  return Buffer.from(`${lines.map((line) => foldLine(line)).join(CRLF)}${CRLF}`, 'utf8');
}

export function parseContentLines(bytes: Buffer): ContentLine[] {
  const unfolded = bytes.toString('utf8').replaceAll(`${CRLF} `, '');
  return unfolded
    .split(CRLF)
    .filter((line) => line.length > 0)
    .map((line) => {
      // A quoted parameter may hold a colon: `TZID="+03:00"`.
      // eslint-disable-next-line security/detect-unsafe-regex -- a character fits one side only
      const colon = /^(?:[^":]|"[^"]*")*/u.exec(line)?.[0].length ?? 0;
      const head = line.slice(0, Math.max(colon, 0));
      const semicolon = head.indexOf(';');
      return {
        name: semicolon === -1 ? head : head.slice(0, semicolon),
        params: semicolon === -1 ? '' : head.slice(semicolon + 1),
        value: line.slice(colon + 1),
      };
    });
}

/** How many complete `BEGIN:name` / `END:name` blocks there are, or -1 if they do not pair up. */
export function countBlocks(lines: readonly ContentLine[], name: string): number {
  const stack: string[] = [];
  let count = 0;
  for (const line of lines) {
    if (line.name === 'BEGIN') {
      stack.push(line.value);
    } else if (line.name === 'END') {
      if (stack.pop() !== line.value) {
        return -1;
      }
      count += line.value === name ? 1 : 0;
    } else if (stack.length === 0 || line.name === '') {
      return -1;
    }
  }
  return stack.length === 0 ? count : -1;
}
