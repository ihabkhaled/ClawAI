const ALLOWED_CONTROL: ReadonlySet<number> = new Set([9, 10, 13]);

function withoutControlChars(value: string): string {
  return [...value]
    .filter((char) => {
      const code = char.codePointAt(0) ?? 0;
      return ALLOWED_CONTROL.has(code) || (code > 31 && code !== 127);
    })
    .join('');
}

const FENCE_RUN = /`{3,}/gu;
const TAGS = /<[^>]*>/gu;
const ENTITIES: ReadonlyMap<string, string> = new Map([
  ['&amp;', '&'],
  ['&lt;', '<'],
  ['&gt;', '>'],
  ['&quot;', '"'],
  ['&#39;', "'"],
  ['&#x27;', "'"],
  ['&apos;', "'"],
  ['&nbsp;', ' '],
]);
const ENTITY = /&(?:amp|lt|gt|quot|apos|nbsp|#39|#x27);/gu;
const ELLIPSIS = '…';

/**
 * Text from a platform, made safe to put inside a prompt fence: control characters are dropped and a run of
 * three or more backticks becomes `'''`, so a post can never close the fence the answer is quoted in.
 * Cut at `max` characters on a code point boundary (never half a surrogate pair) and marked with an ellipsis.
 */
export function clampText(value: string, max: number): string {
  const clean = withoutControlChars(value).replaceAll(FENCE_RUN, "'''").trim();
  const points = [...clean];
  return points.length <= max
    ? clean
    : `${points
        .slice(0, Math.max(0, max - 1))
        .join('')
        .trimEnd()}${ELLIPSIS}`;
}

/** Markup removed, common entities decoded, whitespace collapsed. Bounded work: input is cut first. */
export function htmlToText(html: string, maxInput = 50_000): string {
  const text = html
    .slice(0, maxInput)
    .replaceAll(/<(script|style)[\s\S]*?<\/\1>/giu, ' ')
    .replaceAll(/<br\s*\/?>/giu, '\n')
    .replaceAll(TAGS, ' ')
    .replaceAll(ENTITY, (entity) => ENTITIES.get(entity) ?? entity);
  return text
    .split('\n')
    .map((line) => line.replaceAll(/\s+/gu, ' ').trim())
    .filter((line) => line.length > 0)
    .join('\n');
}

const ZONE_END = /(?:Z|UTC|GMT|[+-]\d{4}|[+-]\d{2}:\d{2})$/iu;
const ZONELESS_ISO = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(?::\d{2})$/u;

/** A date with no zone is read as UTC, never in the server's own zone. */
function withZone(trimmed: string): string {
  if (ZONE_END.test(trimmed)) {
    return trimmed;
  }
  return ZONELESS_ISO.test(trimmed) ? `${trimmed.replace(' ', 'T')}Z` : `${trimmed} UTC`;
}

/** An ISO 8601 string when `value` parses as a date, else undefined. */
export function toIsoDate(value: string | null | undefined): string | undefined {
  if (value === undefined || value === null || value.trim().length === 0) {
    return undefined;
  }
  const text = withZone(value.trim());
  const ms = Date.parse(text);
  return Number.isNaN(ms) ? undefined : new Date(ms).toISOString();
}

/** An https URL, or undefined (a thumbnail is only kept when it is a plain https link). */
export function httpsUrlOrUndefined(value: string | null | undefined): string | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' && parsed.username === '' ? parsed.href : undefined;
  } catch {
    return undefined;
  }
}
