import { PlatformReadKind } from '../enums/platform-read-kind.enum';

/** The read kinds that take search words (the others need a handle or a channel name). */
export const KEYWORD_READ_KINDS: ReadonlySet<PlatformReadKind> = new Set([
  PlatformReadKind.YOUTUBE_SEARCH,
  PlatformReadKind.REDDIT_SEARCH,
  PlatformReadKind.TIKTOK_SEARCH,
  PlatformReadKind.X_SEARCH,
  PlatformReadKind.FACEBOOK_SEARCH,
  PlatformReadKind.INSTAGRAM_HASHTAG,
  PlatformReadKind.LINKEDIN_SEARCH,
]);

/** invariant(wire): a public handle or channel name. */
const HANDLE_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/u;

/** What a hashtag row is given: the words as one tag (no spaces, no punctuation, no leading #). */
export function hashtagOf(query: string): string | null {
  const tag = [...query].filter((char) => /[\p{L}\p{N}_]/u.test(char)).join('');
  return tag.length === 0 ? null : tag.slice(0, 64);
}

/** The handle a profile or channel row is given, or null when it is not a plain public handle. */
export function handleOf(handle: string): string | null {
  const bare = handle.trim().replace(/^@/u, '');
  return HANDLE_PATTERN.test(bare) ? bare : null;
}

/** The value one keyword row receives for the search words. */
export function keywordInputFor(what: PlatformReadKind, query: string): string | null {
  return what === PlatformReadKind.INSTAGRAM_HASHTAG ? hashtagOf(query) : query;
}
