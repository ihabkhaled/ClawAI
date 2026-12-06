import {
  PLATFORM_CONTENT_ACCEPT_JSON,
  PLATFORM_CONTENT_MAX_CAPTION_CHARS,
  PLATFORM_CONTENT_MAX_COMMENTS,
} from '../constants/platform-content.constants';
import { PlatformContentBlockedReason } from '../enums/platform-content-blocked-reason.enum';
import { PlatformContentProvenance } from '../enums/platform-content-provenance.enum';
import type {
  PlatformContentBlocked,
  PlatformContentComment,
  PlatformContentContext,
  PlatformContentMatch,
  PlatformContentRecord,
} from '../types/platform-content.types';
import { blocked, isBlocked } from '../utilities/blocked.utility';
import { clampText, htmlToText, httpsUrlOrUndefined, toIsoDate } from '../utilities/text.utility';

export type JsonObject = Record<string, unknown>;
export type JsonResult = { blocked?: undefined; data: unknown };

const NUMERIC_ENTITY = /&#(x[0-9a-f]{1,6}|\d{1,7});/giu;
const NAMED_ENTITY = /&(mdash|ndash|hellip|rsquo|lsquo|rdquo|ldquo|copy);/gu;
const NAMED: Readonly<Record<string, string>> = {
  mdash: '—',
  ndash: '–',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  copy: '©',
};
const BLOCK_END = /<\/(?:p|li|div|pre|h[1-6]|blockquote|tr)>/giu;
const MAX_CODE_POINT = 0x10_ffff;

/** Numeric and a few named entities that `htmlToText` leaves alone. */
export function decodeEntities(text: string): string {
  return text
    .replaceAll(NUMERIC_ENTITY, (whole, code: string) => {
      const point = code.toLowerCase().startsWith('x')
        ? Number.parseInt(code.slice(1), 16)
        : Number.parseInt(code, 10);
      return Number.isInteger(point) &&
        point > 0 &&
        point <= MAX_CODE_POINT &&
        !(point >= 0xd800 && point <= 0xdfff)
        ? String.fromCodePoint(point)
        : whole;
    })
    .replaceAll(
      NAMED_ENTITY,
      (_whole, name: string) => Object.entries(NAMED).find(([key]) => key === name)?.[1] ?? '',
    );
}

/** HTML from a forum or API as plain text: markup removed, entities decoded, size capped. */
export function richText(html: string, max = PLATFORM_CONTENT_MAX_CAPTION_CHARS): string {
  return clampText(decodeEntities(htmlToText(html.replaceAll(BLOCK_END, '$&\n'))), max);
}

export function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

export function asObject(value: unknown): JsonObject | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : null;
}

export function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? (value as unknown[]) : [];
}

/** A non-empty string, else undefined. */
export function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value : undefined;
}

export function num(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

/** Dotted path read, e.g. `pick(data, 'user', 'login')`. */
export function pick(value: unknown, ...path: string[]): unknown {
  let current: unknown = value;
  for (const key of path) {
    const object = asObject(current);
    if (object === null) {
      return undefined;
    }
    current = Object.entries(object).find(([name]) => name === key)?.[1];
  }
  return current;
}

export function isoFromUnix(seconds: unknown): string | undefined {
  const value = num(seconds);
  return value === undefined ? undefined : toIsoDate(new Date(value * 1000).toISOString());
}

export function isDigits(value: string | undefined, maxLength = 12): value is string {
  return (
    value !== undefined && value.length > 0 && value.length <= maxLength && /^\d+$/u.test(value)
  );
}

/** GET a JSON document; a platform refusal comes back as a `PlatformContentBlocked`. */
export async function fetchJson(
  ctx: PlatformContentContext,
  url: string,
  accept: string = PLATFORM_CONTENT_ACCEPT_JSON,
): Promise<JsonResult | PlatformContentBlocked> {
  const fetched = await ctx.fetchPublic(url, { accept });
  if (isBlocked(fetched)) {
    return fetched;
  }
  const data = parseJson(fetched.text);
  return data === undefined
    ? blocked(
        PlatformContentBlockedReason.UNAVAILABLE,
        'The platform returned data that could not be read.',
      )
    : { data };
}

/** GET a text body (README, HTML); a platform refusal comes back as a `PlatformContentBlocked`. */
export async function fetchText(
  ctx: PlatformContentContext,
  url: string,
  accept: string,
): Promise<{ blocked?: undefined; text: string } | PlatformContentBlocked> {
  const fetched = await ctx.fetchPublic(url, { accept });
  return isBlocked(fetched) ? fetched : { text: fetched.text };
}

export function notFound(platform: string): PlatformContentBlocked {
  return blocked(
    PlatformContentBlockedReason.NOT_FOUND,
    `${platform} has no public page at this link.`,
  );
}

/** The same refusal, reported as rate limiting (GitHub answers an exhausted anonymous quota with 403). */
export function asRateLimited(
  result: PlatformContentBlocked,
  platform: string,
): PlatformContentBlocked {
  return result.reason === PlatformContentBlockedReason.FORBIDDEN
    ? blocked(
        PlatformContentBlockedReason.RATE_LIMITED,
        `${platform} refused the anonymous request, most likely its public rate limit.`,
      )
    : result;
}

export function makeMatch(
  platform: string,
  kind: PlatformContentMatch['kind'],
  canonicalUrl: string,
  params: Record<string, string>,
): PlatformContentMatch {
  return { platform, kind, canonicalUrl, params };
}

export type RecordFields = {
  title?: string | undefined;
  caption?: string | undefined;
  author?: string | undefined;
  publishedAt?: string | undefined;
  thumbnailUrl?: string | undefined;
  imageNotes?: string[] | undefined;
  comments?: PlatformContentComment[] | undefined;
  warnings?: string[] | undefined;
};

/** A live record; optional fields are left out when absent (never an empty or invented value). */
export function buildRecord(
  match: PlatformContentMatch,
  fields: RecordFields,
): PlatformContentRecord {
  const thumbnail = httpsUrlOrUndefined(fields.thumbnailUrl);
  return {
    platform: match.platform,
    canonicalUrl: match.canonicalUrl,
    kind: match.kind,
    ...(fields.title === undefined ? {} : { title: fields.title }),
    ...(fields.caption === undefined ? {} : { caption: fields.caption }),
    ...(fields.author === undefined ? {} : { author: fields.author }),
    ...(fields.publishedAt === undefined ? {} : { publishedAt: fields.publishedAt }),
    ...(thumbnail === undefined ? {} : { thumbnailUrl: thumbnail }),
    ...(fields.imageNotes === undefined ? {} : { imageNotes: fields.imageNotes }),
    comments: fields.comments ?? [],
    provenance: PlatformContentProvenance.LIVE,
    warnings: fields.warnings ?? [],
  };
}

/**
 * At most `max` comments from `items`: each mapped (null = skip), so a deleted or empty one never takes a
 * slot, and the walk stops as soon as the cap is reached.
 */
export function collectBounded<T>(
  items: readonly T[],
  toComment: (item: T) => PlatformContentComment | null,
  max = PLATFORM_CONTENT_MAX_COMMENTS,
): PlatformContentComment[] {
  const kept: PlatformContentComment[] = [];
  for (const item of items) {
    const comment = toComment(item);
    if (comment !== null && comment.text.trim().length > 0) {
      kept.push(comment);
      if (kept.length >= max) {
        break;
      }
    }
  }
  return kept;
}

/** A comment from loose fields; undefined parts are omitted. */
export function makeComment(
  text: string | undefined,
  author?: string,
  publishedAt?: string,
): PlatformContentComment | null {
  if (text === undefined || text.trim().length === 0) {
    return null;
  }
  return {
    text,
    ...(author === undefined ? {} : { author }),
    ...(publishedAt === undefined ? {} : { publishedAt }),
  };
}

export function commentsCapWarning(shown: number, total: number | undefined): string[] {
  return total !== undefined && total > shown ? [`Showing ${shown} of ${total} comments.`] : [];
}

const META_TAG = /<meta\b[^>]*>/giu;
const ATTRIBUTE = /([a-z:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/giu;

/** `<meta property|name=… content=…>` values by key, first one wins. Bounded: only the first 200 KB is read. */
export function readMeta(html: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const tag of html.slice(0, 200_000).match(META_TAG) ?? []) {
    const attributes = new Map<string, string>();
    for (const attribute of tag.matchAll(ATTRIBUTE)) {
      attributes.set((attribute[1] ?? '').toLowerCase(), attribute[2] ?? attribute[3] ?? '');
    }
    const key = (attributes.get('property') ?? attributes.get('name') ?? '').toLowerCase();
    const content = attributes.get('content');
    if (key.length > 0 && content !== undefined && !found.has(key)) {
      found.set(key, decodeEntities(htmlToText(content)));
    }
  }
  return found;
}

/** One URL path segment that is safe to put in an API URL: letters, digits, dot, dash, underscore. */
export const SEGMENT = /^[\w.-]{1,100}$/u;
