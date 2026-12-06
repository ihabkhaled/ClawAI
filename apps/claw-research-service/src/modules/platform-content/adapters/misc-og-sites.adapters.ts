import { PlatformContentKind } from '../enums/platform-content-kind.enum';
import type { PlatformContentAdapter } from '../types/platform-content.types';
import { bareHost, pathSegments } from '../utilities/url.utility';
import { createOgPageAdapter } from './misc-og-page.adapters';

const IMGUR_SLUG = /^[\w-]{3,80}$/u;
const IMGUR_FILE = /^([A-Za-z0-9]{5,8})\.(?:jpe?g|png|gif|gifv|webp|mp4)$/iu;
const IMGUR_SLOGAN = /^Imgur is home to the web/iu;
const UNSPLASH_SLUG = /^[\w-]{6,200}$/u;
const UNSPLASH_AUTHOR = /^(?:Photo|Image|Photograph) by (.+?) on Unsplash$/iu;

export const IMGUR_IMAGE_WARNING = 'image not analysed: only the page text was read';

function matchImgur(url: URL): { canonicalUrl: string; params: Record<string, string> } | null {
  const host = bareHost(url);
  const [first, second] = pathSegments(url);
  const album = host === 'imgur.com' && (first === 'gallery' || first === 'a') ? second : undefined;
  if (album !== undefined) {
    return IMGUR_SLUG.test(album)
      ? { canonicalUrl: `https://imgur.com/${first}/${album}`, params: { id: album } }
      : null;
  }
  const file =
    host === 'i.imgur.com' && first !== undefined ? IMGUR_FILE.exec(first)?.[1] : undefined;
  return file === undefined
    ? null
    : { canonicalUrl: `https://imgur.com/${file}`, params: { id: file } };
}

function matchUnsplash(url: URL): { canonicalUrl: string; params: Record<string, string> } | null {
  const [first, slug] = pathSegments(url);
  const ok =
    bareHost(url) === 'unsplash.com' &&
    first === 'photos' &&
    slug !== undefined &&
    UNSPLASH_SLUG.test(slug);
  return ok ? { canonicalUrl: `https://unsplash.com/photos/${slug}`, params: { id: slug } } : null;
}

/**
 * Imgur: no public oEmbed (probe 2026-12-06: the oEmbed route is a 404 page) and the page is a 5 KB script shell,
 * so a link with no Open Graph text is `js-only`, never guessed. Unsplash: the public pages carry clean Open Graph
 * data; the JSON API needs a key and is not used. Pexels answered 403, Pixabay and itch.io (one host per author)
 * and GOG (page over the 1 MiB read cap) are not read.
 */
export const MISC_OG_SITE_ADAPTERS: readonly PlatformContentAdapter[] = [
  createOgPageAdapter({
    id: 'misc-imgur',
    platform: 'Imgur',
    kind: PlatformContentKind.IMAGE,
    hosts: ['imgur.com'],
    matchUrl: matchImgur,
    ignoreText: IMGUR_SLOGAN,
    imageNotes: true,
    warnings: [IMGUR_IMAGE_WARNING],
  }),
  createOgPageAdapter({
    id: 'misc-unsplash',
    platform: 'Unsplash',
    kind: PlatformContentKind.IMAGE,
    hosts: ['unsplash.com'],
    matchUrl: matchUnsplash,
    authorFromTitle: UNSPLASH_AUTHOR,
    imageNotes: true,
    warnings: [IMGUR_IMAGE_WARNING],
  }),
];
