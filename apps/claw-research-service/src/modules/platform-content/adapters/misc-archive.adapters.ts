import { z } from 'zod';

import {
  PLATFORM_CONTENT_ACCEPT_HTML,
  PLATFORM_CONTENT_ACCEPT_JSON,
  PLATFORM_CONTENT_MAX_CAPTION_CHARS,
} from '../constants/platform-content.constants';
import {
  ARCHIVE_RECORDING_UNREAD_WARNING,
  ARCHIVE_SEVERAL_CAPTIONS_WARNING,
} from '../constants/platform-transcript.constants';
import { PlatformContentBlockedReason } from '../enums/platform-content-blocked-reason.enum';
import { PlatformContentKind } from '../enums/platform-content-kind.enum';
import { PlatformContentProvenance } from '../enums/platform-content-provenance.enum';
import type {
  PlatformContentAdapter,
  PlatformContentContext,
  PlatformContentMatch,
  PlatformContentReadResult,
} from '../types/platform-content.types';
import { blocked, isBlocked } from '../utilities/blocked.utility';
import { clampText, htmlToText, httpsUrlOrUndefined, toIsoDate } from '../utilities/text.utility';
import { addTranscript } from '../utilities/transcript.utility';
import { bareHost, hostIs, parsePlatformUrl, pathSegments } from '../utilities/url.utility';
import { archiveCaptionTracks } from './misc-archive-captions.util';
import { readDocumentTitle, readPageMeta, stripWaybackToolbar } from './misc-og-page.adapters';

const WAYBACK_PATH = /^\/web\/(\d{4,14})[a-z_]{0,3}\/(https?:\/{1,2}.+)$/iu;
const SCHEME_SLASHES = /^(https?):\/{1,2}/iu;
const ITEM_ID = /^[A-Za-z0-9][\w.-]{0,100}$/u;
const BODY_OPENER = /<body[\s>]/iu;
const MIN_TEXT_CHARS = 40;
const BODY_INPUT_CHARS = 60_000;

export const ARCHIVED_COPY_WARNING_PREFIX = 'archived copy captured ';

/** The URL a Wayback link points at, or null when it is not a plain public page. */
function innerUrlOf(inner: string): string | null {
  const parsed = parsePlatformUrl(inner.replace(SCHEME_SLASHES, '$1://'));
  return parsed === null || hostIs(parsed, 'archive.org') ? null : parsed.href;
}

function snapshotIso(stamp: string): string | undefined {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/u.exec(stamp);
  return m === null ? undefined : toIsoDate(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z`);
}

/** A page the Wayback Machine kept: read from the raw (`id_`) copy, toolbar and comments removed. */
export const WAYBACK_PAGE_ADAPTER: PlatformContentAdapter = {
  id: 'misc-wayback-page',
  hosts: ['web.archive.org'],
  capabilities: { transcript: false, comments: false },
  match(url: URL): PlatformContentMatch | null {
    if (bareHost(url) !== 'web.archive.org') {
      return null;
    }
    const found = WAYBACK_PATH.exec(`${url.pathname}${url.search}`);
    const stamp = found?.[1];
    const inner = found?.[2] === undefined ? null : innerUrlOf(found[2]);
    return stamp === undefined || inner === null
      ? null
      : {
          platform: 'Internet Archive (Wayback Machine)',
          canonicalUrl: `https://web.archive.org/web/${stamp}/${inner}`,
          kind: PlatformContentKind.ARTICLE,
          params: { stamp, inner },
        };
  },
  async read(
    match: PlatformContentMatch,
    ctx: PlatformContentContext,
  ): Promise<PlatformContentReadResult> {
    const stamp = match.params['stamp'] ?? '';
    const inner = match.params['inner'] ?? '';
    const fetched = await ctx.fetchPublic(`https://web.archive.org/web/${stamp}id_/${inner}`, {
      accept: PLATFORM_CONTENT_ACCEPT_HTML,
    });
    if (isBlocked(fetched)) {
      return fetched;
    }
    const html = stripWaybackToolbar(fetched.text);
    const meta = readPageMeta(html);
    const title = meta.get('og:title') ?? readDocumentTitle(html);
    const bodyAt = html.search(BODY_OPENER);
    const text = htmlToText(html.slice(Math.max(bodyAt, 0)), BODY_INPUT_CHARS);
    const caption =
      text.length >= MIN_TEXT_CHARS
        ? text
        : (meta.get('og:description') ?? meta.get('description'));
    if (caption === undefined || (title === undefined && caption.length < MIN_TEXT_CHARS)) {
      return blocked(
        PlatformContentBlockedReason.JS_ONLY,
        'The archived copy holds no readable text.',
      );
    }
    const author = meta.get('author');
    const publishedAt = toIsoDate(meta.get('article:published_time'));
    const thumbnailUrl = httpsUrlOrUndefined(meta.get('og:image'));
    const captured = snapshotIso(stamp);
    return {
      platform: match.platform,
      canonicalUrl: match.canonicalUrl,
      kind: match.kind,
      ...(title === undefined ? {} : { title }),
      caption: clampText(caption, PLATFORM_CONTENT_MAX_CAPTION_CHARS),
      ...(author === undefined ? {} : { author }),
      ...(publishedAt === undefined ? {} : { publishedAt }),
      ...(thumbnailUrl === undefined ? {} : { thumbnailUrl }),
      comments: [],
      provenance: PlatformContentProvenance.ARCHIVED,
      warnings: [
        captured === undefined ? 'archived copy' : `${ARCHIVED_COPY_WARNING_PREFIX}${captured}`,
      ],
    };
  },
};

const textOrList = z.union([z.string(), z.array(z.string())]).nullish();

const itemSchema = z.object({
  metadata: z
    .object({
      title: textOrList,
      description: textOrList,
      creator: textOrList,
      mediatype: z.string().nullish(),
      publicdate: z.string().nullish(),
      date: z.string().nullish(),
    })
    .nullish(),
});

const KIND_BY_MEDIATYPE: ReadonlyMap<string, PlatformContentKind> = new Map([
  ['audio', PlatformContentKind.AUDIO],
  ['etree', PlatformContentKind.AUDIO],
  ['movies', PlatformContentKind.VIDEO],
  ['image', PlatformContentKind.IMAGE],
]);

function joined(value: string | readonly string[] | null | undefined): string {
  return (typeof value === 'string' ? value : (value ?? []).join(', ')).trim();
}

/**
 * An archive.org item page, read from its public metadata API (`/metadata/<id>`), with the transcript of one
 * caption file the item offers to everyone.
 */
export const ARCHIVE_ITEM_ADAPTER: PlatformContentAdapter = {
  id: 'misc-archive-item',
  hosts: ['archive.org'],
  capabilities: { transcript: true, comments: false },
  match(url: URL): PlatformContentMatch | null {
    const [section, id] = pathSegments(url);
    if (
      bareHost(url) !== 'archive.org' ||
      section !== 'details' ||
      id === undefined ||
      !ITEM_ID.test(id)
    ) {
      return null;
    }
    return {
      platform: 'Internet Archive',
      canonicalUrl: `https://archive.org/details/${id}`,
      kind: PlatformContentKind.ARTICLE,
      params: { id },
    };
  },
  async read(
    match: PlatformContentMatch,
    ctx: PlatformContentContext,
  ): Promise<PlatformContentReadResult> {
    const id = match.params['id'] ?? '';
    const fetched = await ctx.fetchPublic(
      `https://archive.org/metadata/${encodeURIComponent(id)}`,
      {
        accept: PLATFORM_CONTENT_ACCEPT_JSON,
      },
    );
    if (isBlocked(fetched)) {
      return fetched;
    }
    let json: unknown;
    try {
      json = JSON.parse(fetched.text);
    } catch {
      json = null;
    }
    const parsed = itemSchema.safeParse(json);
    const data = parsed.success ? parsed.data.metadata : undefined;
    const title = joined(data?.title);
    if (data === undefined || data === null || title === '') {
      return blocked(
        PlatformContentBlockedReason.NOT_FOUND,
        'The Internet Archive has no public item at this link.',
      );
    }
    const description = htmlToText(joined(data.description));
    const author = joined(data.creator);
    const publishedAt = toIsoDate(data.date ?? data.publicdate);
    const tracks = archiveCaptionTracks(id, json);
    const record = {
      platform: match.platform,
      canonicalUrl: match.canonicalUrl,
      kind: KIND_BY_MEDIATYPE.get(data.mediatype ?? '') ?? match.kind,
      title,
      ...(description === '' ? {} : { caption: description }),
      ...(author === '' ? {} : { author }),
      ...(publishedAt === undefined ? {} : { publishedAt }),
      thumbnailUrl: `https://archive.org/services/img/${encodeURIComponent(id)}`,
      comments: [],
      provenance: PlatformContentProvenance.LIVE,
      warnings:
        tracks.length === 0
          ? ['item metadata only; the files themselves were not read']
          : [
              ARCHIVE_RECORDING_UNREAD_WARNING,
              ...(tracks.length > 1 ? [ARCHIVE_SEVERAL_CAPTIONS_WARNING] : []),
            ],
    };
    return addTranscript(ctx, record, async () => tracks);
  },
};
