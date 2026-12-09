import { z } from 'zod';

import { PLATFORM_CONTENT_TITLE_AUTHOR_MISSING } from '../constants/platform-content.constants';
import type { PlatformContentMatch, PlatformContentRecord } from '../types/platform-content.types';
import { PlatformContentProvenance } from '../enums/platform-content-provenance.enum';
import { htmlToText, httpsUrlOrUndefined, toIsoDate } from './text.utility';

const text = z.string().nullish();

/** The oEmbed 1.0 fields the platforms send; everything else is ignored. */
const oembedSchema = z.object({
  title: text,
  author_name: text,
  description: text,
  thumbnail_url: text,
  upload_date: text,
  html: text,
});

export type OembedData = z.infer<typeof oembedSchema>;

/** The parsed oEmbed JSON, or null when the body is not JSON or carries nothing at all. */
export function parseOembed(body: string): OembedData | null {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return null;
  }
  const parsed = oembedSchema.safeParse(json);
  if (!parsed.success) {
    return null;
  }
  const data = parsed.data;
  const hasAnything = [
    data.title,
    data.author_name,
    data.description,
    data.thumbnail_url,
    data.html,
  ].some((value) => typeof value === 'string' && value.trim().length > 0);
  return hasAnything ? data : null;
}

const TWEET_TEXT = /<p[^>]*>([\s\S]*?)<\/p>/iu;
const TWEET_DATE = /<a [^>]*>([^<]{3,40})<\/a>\s*<\/blockquote>/iu;

/** The tweet text and date from the blockquote `publish.x.com/oembed` returns. */
export function parseTweetHtml(html: string): { caption?: string; publishedAt?: string } {
  const caption = TWEET_TEXT.exec(html)?.[1];
  const date = TWEET_DATE.exec(html)?.[1];
  const captionText = caption === undefined ? '' : htmlToText(caption);
  const publishedAt = toIsoDate(date?.trim());
  return {
    ...(captionText.length > 0 ? { caption: captionText } : {}),
    ...(publishedAt === undefined ? {} : { publishedAt }),
  };
}

/** One live record from oEmbed data. `tweet` reads the tweet text from `html` (X only). */
export function oembedToRecord(
  match: PlatformContentMatch,
  data: OembedData,
  options: { tweet?: boolean } = {},
): PlatformContentRecord {
  const title = data.title?.trim();
  const author = data.author_name?.trim();
  const tweet = options.tweet === true && data.html ? parseTweetHtml(data.html) : {};
  const description = data.description?.trim();
  const descriptionText = description === '' ? undefined : description;
  const publishedAt =
    toIsoDate(data.upload_date) ?? ('publishedAt' in tweet ? tweet.publishedAt : undefined);
  const caption = ('caption' in tweet ? tweet.caption : undefined) ?? descriptionText;
  const thumbnailUrl = httpsUrlOrUndefined(data.thumbnail_url);
  const noTitleOrAuthor = !title && !author && caption === undefined;
  return {
    platform: match.platform,
    canonicalUrl: match.canonicalUrl,
    kind: match.kind,
    ...(title ? { title } : {}),
    ...(author ? { author } : {}),
    ...(caption === undefined ? {} : { caption }),
    ...(publishedAt === undefined ? {} : { publishedAt }),
    ...(thumbnailUrl === undefined ? {} : { thumbnailUrl }),
    comments: [],
    provenance: PlatformContentProvenance.LIVE,
    warnings: noTitleOrAuthor ? [PLATFORM_CONTENT_TITLE_AUTHOR_MISSING] : [],
  };
}
