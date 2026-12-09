import { PLATFORM_CONTENT_ACCEPT_HTML } from '../constants/platform-content.constants';
import { PlatformContentBlockedReason } from '../enums/platform-content-blocked-reason.enum';
import { PlatformContentKind } from '../enums/platform-content-kind.enum';
import type {
  PlatformContentAdapter,
  PlatformContentContext,
  PlatformContentMatch,
  PlatformContentReadResult,
} from '../types/platform-content.types';
import { blocked, isBlocked } from '../utilities/blocked.utility';
import { clampText, toIsoDate } from '../utilities/text.utility';
import { bareHost, pathSegments } from '../utilities/url.utility';
import { buildRecord, fetchText, makeMatch, readMeta, SEGMENT } from './forum-shared.adapters';

const DESCRIPTION_CHARS = 2_000;
const NOT_QUESTIONS: ReadonlySet<string> = new Set(['profile', 'search', 'topic']);
const GOODREADS_BOOK_ID = /^\d{1,10}[\w.-]{0,60}$/u;
const CHALLENGE =
  /just a moment|cf-chl|challenge-platform|awswaf|captcha|access denied|verify you are (?:a )?human|enable javascript/iu;

export type KnownBlockedSpec = {
  id: string;
  platform: string;
  kind: PlatformContentKind;
  /** The one host fetched (also the canonical host). */
  host: string;
  /** Pure: the canonical URL for a pasted URL, or null. */
  canonical: (url: URL) => string | null;
};

/**
 * Platforms whose pages answered the probe (2026-12-06) with a bot challenge. ONE plain fetch, no retry, no
 * cookie, no workaround: a challenge, an empty 202 or a script-only shell is reported as such so the service
 * can fall back to an archive or search snippet; a page that does serve its `og:` preview is read as data.
 */
export function createKnownBlockedAdapter(spec: KnownBlockedSpec): PlatformContentAdapter {
  return {
    id: spec.id,
    hosts: [spec.host],
    capabilities: { transcript: false, comments: false },
    match(url: URL): PlatformContentMatch | null {
      const canonical = spec.canonical(url);
      return canonical === null ? null : makeMatch(spec.platform, spec.kind, canonical, {});
    },
    async read(match, ctx: PlatformContentContext): Promise<PlatformContentReadResult> {
      const page = await fetchText(ctx, match.canonicalUrl, PLATFORM_CONTENT_ACCEPT_HTML);
      if (isBlocked(page)) {
        return page;
      }
      if (page.text.trim().length === 0) {
        return blocked(
          PlatformContentBlockedReason.CAPTCHA,
          `${spec.platform} answered with an empty page, which is its bot check.`,
        );
      }
      const tags = readMeta(page.text);
      const title = tags.get('og:title') ?? tags.get('twitter:title');
      if (title === undefined) {
        return blocked(
          CHALLENGE.test(page.text.slice(0, 20_000))
            ? PlatformContentBlockedReason.CAPTCHA
            : PlatformContentBlockedReason.JS_ONLY,
          `${spec.platform} showed a bot check or a script-only page instead of the content.`,
        );
      }
      const description = tags.get('og:description') ?? tags.get('description');
      return buildRecord(match, {
        title,
        caption: description === undefined ? undefined : clampText(description, DESCRIPTION_CHARS),
        author: tags.get('author') ?? tags.get('article:author'),
        publishedAt: toIsoDate(tags.get('article:published_time')),
        thumbnailUrl: tags.get('og:image'),
        warnings: [
          `Only the page preview (title and description) was readable on ${spec.platform}.`,
        ],
      });
    },
  };
}

function firstSegments(url: URL, host: string): string[] | null {
  return bareHost(url) === host ? pathSegments(url) : null;
}

const imdb = createKnownBlockedAdapter({
  id: 'forum-imdb',
  platform: 'IMDb',
  kind: PlatformContentKind.ARTICLE,
  host: 'www.imdb.com',
  canonical(url) {
    const [kind, id] = firstSegments(url, 'imdb.com') ?? [];
    const valid =
      (kind === 'title' && /^tt\d{6,10}$/u.test(id ?? '')) ||
      (kind === 'name' && /^nm\d{6,10}$/u.test(id ?? ''));
    return valid ? `https://www.imdb.com/${kind}/${id}/` : null;
  },
});

const quora = createKnownBlockedAdapter({
  id: 'forum-quora',
  platform: 'Quora',
  kind: PlatformContentKind.QA,
  host: 'www.quora.com',
  canonical(url) {
    const segments = firstSegments(url, 'quora.com');
    const [first] = segments ?? [];
    const valid =
      segments !== null && first !== undefined && SEGMENT.test(first) && !NOT_QUESTIONS.has(first);
    return valid ? `https://www.quora.com/${segments.slice(0, 3).join('/')}` : null;
  },
});

const rumble = createKnownBlockedAdapter({
  id: 'forum-rumble',
  platform: 'Rumble',
  kind: PlatformContentKind.VIDEO,
  host: 'rumble.com',
  canonical(url) {
    const segments = firstSegments(url, 'rumble.com');
    const [first, second] = segments ?? [];
    if (first === undefined || !SEGMENT.test(first)) {
      return null;
    }
    const isVideo = segments?.length === 1 && /^v[\da-z]+.*\.html$/u.test(first);
    const isChannel =
      (first === 'c' || first === 'user') && second !== undefined && SEGMENT.test(second);
    return isVideo || isChannel ? `https://rumble.com/${segments?.slice(0, 2).join('/')}` : null;
  },
});

const fortnite = createKnownBlockedAdapter({
  id: 'forum-fortnite-news',
  platform: 'Fortnite',
  kind: PlatformContentKind.ARTICLE,
  host: 'www.fortnite.com',
  canonical(url) {
    const segments = firstSegments(url, 'fortnite.com');
    const [first, second] = segments ?? [];
    return first === 'news' && (second === undefined || SEGMENT.test(second))
      ? `https://www.fortnite.com/${(segments ?? []).slice(0, 2).join('/')}`
      : null;
  },
});

const epicNews = createKnownBlockedAdapter({
  id: 'forum-epicgames-fortnite-news',
  platform: 'Epic Games',
  kind: PlatformContentKind.ARTICLE,
  host: 'www.epicgames.com',
  canonical(url) {
    const segments = firstSegments(url, 'epicgames.com');
    const valid =
      segments?.[0] === 'fortnite' &&
      segments.includes('news') &&
      segments.every((part) => SEGMENT.test(part));
    return valid && segments !== null
      ? `https://www.epicgames.com/${segments.slice(0, 5).join('/')}`
      : null;
  },
});

/** Goodreads served its `og:` preview in the probe; it is read the same way and blocked only if it stops. */
const goodreads = createKnownBlockedAdapter({
  id: 'forum-goodreads',
  platform: 'Goodreads',
  kind: PlatformContentKind.ARTICLE,
  host: 'www.goodreads.com',
  canonical(url) {
    const [section, kind, id] = firstSegments(url, 'goodreads.com') ?? [];
    return section === 'book' && kind === 'show' && id !== undefined && GOODREADS_BOOK_ID.test(id)
      ? `https://www.goodreads.com/book/show/${id}`
      : null;
  },
});

export const KNOWN_BLOCKED_ADAPTERS: readonly PlatformContentAdapter[] = [
  imdb,
  quora,
  rumble,
  fortnite,
  epicNews,
  goodreads,
];
