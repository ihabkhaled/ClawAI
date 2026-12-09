import {
  PLATFORM_CONTENT_MAX_AUTHOR_CHARS,
  PLATFORM_CONTENT_MAX_CAPTION_CHARS,
  PLATFORM_CONTENT_MAX_COMMENT_CHARS,
  PLATFORM_CONTENT_MAX_COMMENTS,
  PLATFORM_CONTENT_MAX_TITLE_CHARS,
} from '../constants/platform-content.constants';
import type { PlatformContentKind } from '../enums/platform-content-kind.enum';
import { PlatformContentProvenance } from '../enums/platform-content-provenance.enum';
import type {
  PlatformContentComment,
  PlatformContentMatch,
  PlatformContentRecord,
} from '../types/platform-content.types';
import { clampText, htmlToText, httpsUrlOrUndefined, toIsoDate } from '../utilities/text.utility';

export const BLOG_PAYWALL_WARNING = 'paywalled - preview only';

export type BlogRecordParts = {
  kind?: PlatformContentKind;
  title?: string | undefined;
  /** Plain text. */
  text?: string | undefined;
  /** HTML; turned into text. Used when `text` is absent. */
  html?: string | undefined;
  author?: string | undefined;
  publishedAt?: string | undefined;
  thumbnailUrl?: string | undefined;
  comments?: readonly PlatformContentComment[];
  warnings?: readonly string[];
};

function clean(value: string | undefined, max: number): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const text = clampText(htmlToText(value), max);
  return text.length > 0 ? text : undefined;
}

/** The text of one comment (markup removed, bounded) or null when nothing is left. */
export function blogComment(
  author: string | undefined,
  body: string | undefined,
  date: string | undefined,
): PlatformContentComment | null {
  const text = clean(body, PLATFORM_CONTENT_MAX_COMMENT_CHARS);
  if (text === undefined) {
    return null;
  }
  const name = clean(author, PLATFORM_CONTENT_MAX_AUTHOR_CHARS);
  const publishedAt = toIsoDate(date);
  return {
    text,
    ...(name === undefined ? {} : { author: name }),
    ...(publishedAt === undefined ? {} : { publishedAt }),
  };
}

/** One live record from fields a platform gave. Nothing is invented: a missing field stays missing. */
export function blogRecord(
  match: PlatformContentMatch,
  parts: BlogRecordParts,
): PlatformContentRecord {
  const caption = clean(parts.text ?? parts.html, PLATFORM_CONTENT_MAX_CAPTION_CHARS);
  const title = clean(parts.title, PLATFORM_CONTENT_MAX_TITLE_CHARS);
  const author = clean(parts.author, PLATFORM_CONTENT_MAX_AUTHOR_CHARS);
  const publishedAt = toIsoDate(parts.publishedAt);
  const thumbnailUrl = httpsUrlOrUndefined(parts.thumbnailUrl);
  return {
    platform: match.platform,
    canonicalUrl: match.canonicalUrl,
    kind: parts.kind ?? match.kind,
    ...(title === undefined ? {} : { title }),
    ...(caption === undefined ? {} : { caption }),
    ...(author === undefined ? {} : { author }),
    ...(publishedAt === undefined ? {} : { publishedAt }),
    ...(thumbnailUrl === undefined ? {} : { thumbnailUrl }),
    comments: (parts.comments ?? []).slice(0, PLATFORM_CONTENT_MAX_COMMENTS),
    provenance: PlatformContentProvenance.LIVE,
    warnings: [...(parts.warnings ?? [])],
  };
}
