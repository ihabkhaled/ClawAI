import { VerifyCheck } from '../verify-check.enum';
import { failed } from '../verify-failure.error';

const FIRST_PRINTABLE = 32; // invariant(wire): first printable code point
const TEXT_WHITESPACE: ReadonlySet<number> = new Set([9, 10, 12, 13]);
const BINARY_SIGNATURES: readonly string[] = ['%PDF-', 'PK\u0003\u0004'];
const ENTITIES: ReadonlyMap<string, string> = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['nbsp', ' '],
]);

/** Strict UTF-8 text. Binary bytes under a text name are a type mismatch, never "text". */
export function decodeText(bytes: Buffer): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw failed(VerifyCheck.TYPE_MISMATCH);
  }
  if (BINARY_SIGNATURES.some((signature) => text.startsWith(signature))) {
    throw failed(VerifyCheck.TYPE_MISMATCH);
  }
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < FIRST_PRINTABLE && !TEXT_WHITESPACE.has(code)) {
      throw failed(VerifyCheck.TYPE_MISMATCH);
    }
  }
  return text;
}

export function decodeEntities(value: string): string {
  return value.replaceAll(/&(#x[\da-fA-F]{1,6}|#\d{1,7}|[a-z]{2,4});/gu, (match, name: string) => {
    if (!name.startsWith('#')) {
      return ENTITIES.get(name) ?? match;
    }
    const code = name.startsWith('#x')
      ? Number.parseInt(name.slice(2), 16)
      : Number.parseInt(name.slice(1), 10);
    return code <= 0x10_ff_ff ? String.fromCodePoint(code) : match;
  });
}

/** NFKC, lower case, single spaces: how two texts are compared. */
export function normalizeText(value: string): string {
  return value.normalize('NFKC').toLowerCase().replaceAll(/\s+/gu, ' ').trim();
}

/** Visible text of an HTML page: no head, script or style. One pass, no backtracking. */
export function visibleHtmlText(html: string): string {
  const lower = html.toLowerCase();
  const parts: string[] = [];
  let index = 0;
  while (index < html.length) {
    const open = lower.indexOf('<', index);
    if (open === -1) {
      parts.push(html.slice(index));
      break;
    }
    parts.push(html.slice(index, open), '\n');
    const skipped = ['head', 'script', 'style'].find(
      (name) => lower.startsWith(`<${name}>`, open) || lower.startsWith(`<${name} `, open),
    );
    const from = skipped === undefined ? open : lower.indexOf(`</${skipped}`, open);
    const close = from === -1 ? -1 : lower.indexOf('>', from);
    index = close === -1 ? html.length : close + 1;
  }
  return decodeEntities(parts.join(''))
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join('\n');
}
