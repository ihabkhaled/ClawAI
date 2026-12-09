import { SOCIAL_MAX_COUNT_PARTS } from './social-adapter.constants';

const ENTITY = /&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/giu;
const NAMED: ReadonlyMap<string, string> = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['nbsp', ' '],
  ['mdash', '—'],
  ['ndash', '–'],
  ['hellip', '…'],
  ['bull', '•'],
]);

/** Decodes numeric and the common named entities, once. Unknown entities stay as written. */
export function decodeEntities(value: string): string {
  return value.replaceAll(ENTITY, (whole, body: string) => {
    if (body.startsWith('#')) {
      const code =
        body[1] === 'x' || body[1] === 'X'
          ? Number.parseInt(body.slice(2), 16)
          : Number(body.slice(1));
      return Number.isInteger(code) &&
        code > 0 &&
        code <= 0x10ffff &&
        !(code >= 0xd800 && code <= 0xdfff)
        ? String.fromCodePoint(code)
        : whole;
    }
    return NAMED.get(body.toLowerCase()) ?? whole;
  });
}

/** An HTML fragment as plain text: paragraphs and line breaks kept, markup gone, entities decoded once. */
export function fragmentToText(html: string, maxInput = 100_000): string {
  const text = html
    .slice(0, maxInput)
    .replaceAll(/<(script|style)[\s\S]*?<\/\1>/giu, ' ')
    .replaceAll(/<br\s*\/?>|<\/p>|<\/div>|<\/li>/giu, '\n')
    .replaceAll(/<[^>]*>/gu, ' ');
  return decodeEntities(text)
    .split('\n')
    .map((line) => line.replaceAll(/\s+/gu, ' ').trim())
    .filter((line) => line.length > 0)
    .join('\n');
}

/** The caption with one honest line of public counts under it (the record has no field for counts). */
export function withCounts(
  caption: string | undefined,
  counts: readonly (string | undefined)[],
): string | undefined {
  const parts = counts
    .filter((part): part is string => part !== undefined && part.length > 0)
    .slice(0, SOCIAL_MAX_COUNT_PARTS);
  if (parts.length === 0) {
    return caption;
  }
  const line = `[Public counts: ${parts.join(', ')}]`;
  return caption === undefined || caption.length === 0 ? line : `${caption}\n\n${line}`;
}

export function count(value: number | undefined, label: string): string | undefined {
  return value === undefined ? undefined : `${value} ${label}`;
}
