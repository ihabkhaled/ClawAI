import {
  PLATFORM_CONTENT_ACCEPT_HTML,
  PLATFORM_CONTENT_MAX_CAPTION_CHARS,
  PLATFORM_CONTENT_MAX_IMAGE_NOTE_CHARS,
} from '../constants/platform-content.constants';
import { PlatformContentBlockedReason } from '../enums/platform-content-blocked-reason.enum';
import type { PlatformContentKind } from '../enums/platform-content-kind.enum';
import { PlatformContentProvenance } from '../enums/platform-content-provenance.enum';
import type {
  PlatformContentAdapter,
  PlatformContentContext,
  PlatformContentMatch,
  PlatformContentReadResult,
} from '../types/platform-content.types';
import { openTags } from '../../../common/utilities/html-scan.utility';
import { blocked, isBlocked } from '../utilities/blocked.utility';
import { clampText, htmlToText, httpsUrlOrUndefined, toIsoDate } from '../utilities/text.utility';

const META_OPENER = /<(meta)\b/giu;
const ATTRIBUTE = /([a-z][\w:-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/giu;
const TITLE_OPENER = /<title[\s>]/iu;
const TITLE_CLOSER = /<\/title/iu;
const MAX_META_TAG_CHARS = 4_000;
const MAX_META_TAGS = 400;
const MAX_VALUE_CHARS = 4_000;
const COMMENT_OPEN = '<!--';
const COMMENT_CLOSE = '-->';
const WAYBACK_TOOLBAR_BEGIN = '<!-- BEGIN WAYBACK TOOLBAR INSERT -->';
const WAYBACK_TOOLBAR_END = '<!-- END WAYBACK TOOLBAR INSERT -->';

/** Meta tags of a page by lower-case `property` / `name`; the first tag wins. Linear and bounded. */
export type PageMeta = ReadonlyMap<string, string>;

function attributesOf(tag: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const match of tag.matchAll(ATTRIBUTE)) {
    const name = (match[1] ?? '').toLowerCase();
    if (!found.has(name)) {
      found.set(name, match[2] ?? match[3] ?? '');
    }
  }
  return found;
}

export function readPageMeta(html: string): PageMeta {
  const meta = new Map<string, string>();
  for (const tag of openTags(html, META_OPENER).slice(0, MAX_META_TAGS)) {
    if (tag.tag.length > MAX_META_TAG_CHARS) {
      continue;
    }
    const attributes = attributesOf(tag.tag);
    const key = (attributes.get('property') ?? attributes.get('name') ?? '').toLowerCase();
    const content = htmlToText(attributes.get('content') ?? '', MAX_VALUE_CHARS);
    if (key !== '' && content !== '' && !meta.has(key)) {
      meta.set(key, content);
    }
  }
  return meta;
}

/** The text of the first `<title>`, or undefined. Forward scan only. */
export function readDocumentTitle(html: string): string | undefined {
  const start = html.search(TITLE_OPENER);
  const open = start === -1 ? -1 : html.indexOf('>', start);
  const rest = open === -1 ? '' : html.slice(open + 1);
  const length = rest.search(TITLE_CLOSER);
  if (length === -1) {
    return undefined;
  }
  const title = htmlToText(rest.slice(0, length), MAX_VALUE_CHARS);
  return title === '' ? undefined : title;
}

function removeSpans(html: string, begin: string, end: string): string {
  const parts: string[] = [];
  let from = 0;
  for (;;) {
    const open = html.indexOf(begin, from);
    if (open === -1) {
      parts.push(html.slice(from));
      return parts.join('');
    }
    const close = html.indexOf(end, open + begin.length);
    parts.push(html.slice(from, open));
    if (close === -1) {
      // An unclosed marker: drop the marker itself and keep the rest, never the whole page.
      from = open + begin.length;
      continue;
    }
    from = close + end.length;
  }
}

/** The page without the Wayback Machine's toolbar block and without HTML comments. */
export function stripWaybackToolbar(html: string): string {
  return removeSpans(
    removeSpans(html, WAYBACK_TOOLBAR_BEGIN, WAYBACK_TOOLBAR_END),
    COMMENT_OPEN,
    COMMENT_CLOSE,
  );
}

export type OgPageSpec = {
  id: string;
  platform: string;
  kind: PlatformContentKind;
  /** Exact hosts the adapter may fetch. */
  hosts: readonly string[];
  matchUrl: (url: URL) => { canonicalUrl: string; params: Record<string, string> } | null;
  /** The text the page must carry to count as read: a generic site slogan is not content. */
  ignoreText?: RegExp;
  /** `Photo by <author> on Site`: the first group is the author. */
  authorFromTitle?: RegExp;
  /** Only the page's own title / description become `imageNotes` (no image bytes are read). */
  imageNotes?: boolean;
  warnings?: readonly string[];
};

function usable(value: string | undefined, ignore: RegExp | undefined): string | undefined {
  return value === undefined || value === '' || ignore?.test(value) === true ? undefined : value;
}

/** One adapter that reads a public page's own Open Graph / Twitter card tags; a shell with none is `js-only`. */
export function createOgPageAdapter(spec: OgPageSpec): PlatformContentAdapter {
  return {
    id: spec.id,
    hosts: spec.hosts,
    capabilities: { transcript: false, comments: false },
    match(url: URL): PlatformContentMatch | null {
      const found = spec.matchUrl(url);
      return found === null
        ? null
        : {
            platform: spec.platform,
            canonicalUrl: found.canonicalUrl,
            kind: spec.kind,
            params: found.params,
          };
    },
    async read(
      match: PlatformContentMatch,
      ctx: PlatformContentContext,
    ): Promise<PlatformContentReadResult> {
      const fetched = await ctx.fetchPublic(match.canonicalUrl, {
        accept: PLATFORM_CONTENT_ACCEPT_HTML,
      });
      if (isBlocked(fetched)) {
        return fetched;
      }
      const meta = readPageMeta(fetched.text);
      const title = usable(meta.get('og:title') ?? meta.get('twitter:title'), spec.ignoreText);
      const description = usable(
        meta.get('og:description') ?? meta.get('twitter:description'),
        spec.ignoreText,
      );
      if (title === undefined && description === undefined) {
        return blocked(
          PlatformContentBlockedReason.JS_ONLY,
          `${spec.platform} serves this page as a script shell with no readable public text.`,
        );
      }
      const author =
        title === undefined ? undefined : spec.authorFromTitle?.exec(title)?.[1]?.trim();
      const publishedAt = toIsoDate(meta.get('article:published_time'));
      const thumbnailUrl = httpsUrlOrUndefined(meta.get('og:image') ?? meta.get('twitter:image'));
      return {
        platform: match.platform,
        canonicalUrl: match.canonicalUrl,
        kind: match.kind,
        ...(title === undefined ? {} : { title }),
        ...(description === undefined
          ? {}
          : { caption: clampText(description, PLATFORM_CONTENT_MAX_CAPTION_CHARS) }),
        ...(author === undefined || author === '' ? {} : { author }),
        ...(publishedAt === undefined ? {} : { publishedAt }),
        ...(thumbnailUrl === undefined ? {} : { thumbnailUrl }),
        ...(spec.imageNotes === true && description !== undefined
          ? { imageNotes: [clampText(description, PLATFORM_CONTENT_MAX_IMAGE_NOTE_CHARS)] }
          : {}),
        comments: [],
        provenance: PlatformContentProvenance.LIVE,
        warnings: [...(spec.warnings ?? [])],
      };
    },
  };
}
