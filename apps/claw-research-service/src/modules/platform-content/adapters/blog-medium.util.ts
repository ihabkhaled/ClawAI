import { isApex, segments, subdomainOf } from './blog-host.util';

export const APEX = 'medium.com';
export const FEED_HOST = 'medium.com';
export const RESERVED_LABELS: ReadonlySet<string> = new Set([
  'www',
  'help',
  'policy',
  'support',
  'api',
  'blog',
  'cdn-images-1',
  'miro',
  'link',
  'rss',
]);
export const RESERVED_PATHS: ReadonlySet<string> = new Set([
  'm',
  'p',
  'tag',
  'topics',
  'search',
  'me',
  'plans',
  'membership',
  'new-story',
  'about',
  'feed',
  'jobs-at-medium',
  'creators',
  'business',
  'partner-program',
  'policy',
  'sitemap',
]);
export const USER = /^@[\w.-]{1,60}$/u;
export const PUBLICATION = /^[a-z0-9][\w.-]{0,60}$/u;
/** A Medium post slug ends with a 10 to 12 character hex id. */
export const POST = /^[\w.-]{0,200}?-([0-9a-f]{10,12})$/u;
/** What the public feed prints at the end of a members-only or cut-short story. */
export const PREVIEW_MARKERS =
  /continue reading on medium|read more on medium|member-only story|this story is for members/iu;

export type Target = { feed: string; id: string; canonical: string };

export function target(url: URL): Target | null {
  const parts = segments(url);
  const label = subdomainOf(url, APEX, RESERVED_LABELS);
  let feed: string | null = null;
  let slug: string | undefined;
  if (isApex(url, APEX) && parts.length === 2) {
    const [owner = '', post] = parts;
    const ok = USER.test(owner) || (PUBLICATION.test(owner) && !RESERVED_PATHS.has(owner));
    feed = ok ? owner : null;
    slug = post;
  } else if (label !== null && parts.length === 1) {
    feed = label;
    slug = parts[0];
  }
  const id = slug === undefined ? undefined : POST.exec(slug)?.[1];
  if (feed === null || slug === undefined || id === undefined) {
    return null;
  }
  const canonical =
    label === null ? `https://medium.com/${feed}/${slug}` : `https://${label}.medium.com/${slug}`;
  return { feed, id, canonical };
}
