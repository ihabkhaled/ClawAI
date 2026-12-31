import type { ChatMessage } from '../../../generated/prisma';
import {
  ANSWER_CITATION_MARK,
  ANSWER_PICTURES_METADATA_KEY,
  PAGE_PICTURE_MAX_URL_CHARS,
  PAGE_PICTURES_MAX_URLS,
  PICTURE_CHECK_TITLE_MAX_CHARS,
  STOCK_PICTURE_HOSTS,
} from '../constants/answer-pictures.constants';
import { pictureCheckReplySchema, storedAnswerPicturesSchema } from '../dto/answer-pictures.dto';
import { PictureVerdict } from '../enums/picture-verdict.enum';
import type {
  PictureCopy,
  PictureSource,
  StoredAnswerPictures,
} from '../types/answer-pictures.types';
import { extractFirstJsonObject } from './harness-council.utility';

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function storedAnswerPictures(metadata: unknown): StoredAnswerPictures | null {
  const parsed = storedAnswerPicturesSchema.safeParse(
    new Map(Object.entries(asRecord(metadata))).get(ANSWER_PICTURES_METADATA_KEY),
  );
  return parsed.success ? parsed.data : null;
}

/**
 * The web pages behind an answer: the ones its `[n]` marks name, in the order they appear, or every
 * source when it names none. The numbered citations come first; a Compare or lab answer has both.
 */
export function pictureSources(
  message: Pick<ChatMessage, 'content' | 'metadata'>,
): PictureSource[] {
  const metadata = asRecord(message.metadata);
  const numbered = toSources(metadata['citations']);
  const listed =
    numbered.length > 0 ? numbered : toSources(asRecord(metadata['researchTranscript'])['sources']);
  const marks = new Set(
    [...message.content.matchAll(ANSWER_CITATION_MARK)].map((mark) => Number(mark[1])),
  );
  const cited = [...marks].flatMap((mark) => listed.filter(({ index }) => index === mark));
  const chosen = new Map(
    (cited.length > 0 ? cited : listed).map(({ url, title }) => [url, { url, title }]),
  );
  return [...chosen.values()].slice(0, PAGE_PICTURES_MAX_URLS);
}

function toSources(value: unknown): Array<PictureSource & { index: number }> {
  return (Array.isArray(value) ? value : []).flatMap((entry: unknown, position) => {
    const { url, title, index, number } = asRecord(entry);
    if (typeof url !== 'string' || url.length > PAGE_PICTURE_MAX_URL_CHARS || !isWebUrl(url)) {
      return [];
    }
    const own = index ?? number;
    return [
      {
        index: typeof own === 'number' ? own : position + 1,
        url,
        title: typeof title === 'string' && title.trim() !== '' ? title.trim() : new URL(url).host,
      },
    ];
  });
}

function isWebUrl(url: string): boolean {
  return URL.canParse(url) && ['https:', 'http:'].includes(new URL(url).protocol);
}

/** True for the site or a picture server of an agency that sells pictures. */
export function isStockPictureHost(url: string): boolean {
  if (!URL.canParse(url)) {
    return false;
  }
  // `shutterstock.com.` is the same site.
  const hostname = new URL(url).hostname.replace(/\.$/u, '');
  // One agency has a domain per country (gettyimages.de), so its name is matched as a label too.
  return (
    /(?:^|\.)gettyimages\./u.test(hostname) ||
    STOCK_PICTURE_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`))
  );
}

/** The titles the checking model reads beside the pictures, as JSON so none can break out of its place. */
export function pictureCheckPrompt(sources: readonly PictureSource[]): string {
  return JSON.stringify(
    sources.map(({ title }, position) => ({
      n: position + 1,
      pageTitle: title.slice(0, PICTURE_CHECK_TITLE_MAX_CHARS),
    })),
  );
}

/**
 * Which pictures (0-based) may be shown. Fails closed: a reply that cannot be read allows none, and a
 * picture with no verdict, or with two that differ, is dropped.
 */
export function shownPictures(reply: string, count: number): number[] {
  const json = extractFirstJsonObject(reply);
  if (json === null) {
    return [];
  }
  const verdicts = new Map<number, PictureVerdict>();
  for (const { n, verdict } of parseVerdicts(json)) {
    const earlier = verdicts.get(n);
    verdicts.set(
      n,
      earlier === undefined || earlier === verdict ? verdict : PictureVerdict.PROTECTED,
    );
  }
  return Array.from({ length: count }, (_, position) => position).filter(
    (position) => verdicts.get(position + 1) === PictureVerdict.SHOW,
  );
}

function parseVerdicts(json: string): Array<{ n: number; verdict: PictureVerdict }> {
  try {
    const parsed = pictureCheckReplySchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data.pictures : [];
  } catch {
    return [];
  }
}

/** One picture served at two addresses is one card. */
export function withoutRepeats(copies: readonly PictureCopy[]): PictureCopy[] {
  const first = new Map<string, PictureCopy>();
  for (const copy of copies) {
    if (!first.has(copy.base64)) {
      first.set(copy.base64, copy);
    }
  }
  return [...first.values()];
}
