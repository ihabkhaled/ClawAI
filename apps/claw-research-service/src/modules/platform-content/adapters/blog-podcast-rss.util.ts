import { isSafeSegment, segments } from './blog-host.util';

export const MEGAPHONE = 'feeds.megaphone.fm';
export const ANCHOR = 'anchor.fm';
export const SHOW_ID = /^[\w-]{1,64}$/u;
export const EPISODES_LISTED = 5;

/** Only a known public podcast FEED url: Megaphone `/<show>` and Anchor `/s/<id>/podcast/rss`. */
export function feedPath(url: URL): { host: string; path: string } | null {
  const host = url.hostname.toLowerCase();
  const parts = segments(url);
  const [first = '', second, third, fourth] = parts;
  if (host === MEGAPHONE && parts.length === 1 && SHOW_ID.test(first)) {
    return { host, path: `/${first}` };
  }
  const anchor =
    host === ANCHOR &&
    parts.length === 4 &&
    first === 's' &&
    second !== undefined &&
    isSafeSegment(second) &&
    third === 'podcast' &&
    fourth === 'rss';
  return anchor ? { host, path: `/s/${second}/podcast/rss` } : null;
}
