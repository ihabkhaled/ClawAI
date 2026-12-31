import type { HtmlMetadata } from '../../../common/types/html-extract.types';
import { decodeEntities } from '../../../common/utilities/html-entities.utility';
import {
  PAGE_PICTURE_MAX_URL_CHARS,
  PAGE_PICTURE_OG_KEYS,
  PAGE_PICTURE_TWITTER_KEYS,
} from '../constants/page-picture.constants';

/**
 * The absolute http(s) address of the picture a page names for itself, or null. Untrusted text: it is only
 * stored here, and whoever fetches it goes through the guarded egress. Credentials in it are refused.
 */
export function pagePictureUrl(metadata: HtmlMetadata | undefined, pageUrl: string): string | null {
  if (metadata === undefined) {
    return null;
  }
  const openGraph = new Map(Object.entries(metadata.openGraph));
  const twitter = new Map(Object.entries(metadata.twitterCard));
  const named = [
    ...PAGE_PICTURE_OG_KEYS.map((key) => openGraph.get(key)),
    ...PAGE_PICTURE_TWITTER_KEYS.map((key) => twitter.get(key)),
  ];
  for (const value of named) {
    const address = value === undefined ? null : absoluteHttpUrl(value, pageUrl);
    if (address !== null) {
      return address;
    }
  }
  return null;
}

function absoluteHttpUrl(value: string, pageUrl: string): string | null {
  const text = value.length > PAGE_PICTURE_MAX_URL_CHARS ? '' : decodeEntities(value).trim();
  if (text === '' || !URL.canParse(text, pageUrl)) {
    return null;
  }
  const url = new URL(text, pageUrl);
  const isWeb = url.protocol === 'https:' || url.protocol === 'http:';
  return isWeb &&
    url.username === '' &&
    url.password === '' &&
    url.href.length <= PAGE_PICTURE_MAX_URL_CHARS
    ? url.href
    : null;
}
