import { SOCIAL_MAX_HTML_CHARS } from './social-adapter.constants';
import type { SocialOgData } from './social-adapter.types';
import { decodeEntities } from '../../../common/utilities/html-entities.utility';

const META_TAG = /<meta\b[^>]{0,2000}>/giu;
const ATTRIBUTE = /([\w:-]{1,40})\s*=\s*(?:"([^"]{0,4000})"|'([^']{0,4000})')/gu;
const TITLE_TAG = /<title[^>]{0,200}>([^<]{0,500})<\/title>/iu;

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

/** `og:` / `twitter:` / `article:` meta of a page. The page is cut at a cap first; first tag wins per key. */
export function parseOgTags(html: string, maxChars = SOCIAL_MAX_HTML_CHARS): SocialOgData {
  const head = html.slice(0, maxChars);
  const tags = new Map<string, string>();
  for (const tag of head.matchAll(META_TAG)) {
    const attributes = attributesOf(tag[0]);
    const key = (attributes.get('property') ?? attributes.get('name') ?? '').toLowerCase();
    const content = attributes.get('content');
    if (key.length > 0 && content !== undefined && !tags.has(key)) {
      tags.set(key, decodeEntities(content).trim());
    }
  }
  const pick = (...keys: string[]): string | undefined => {
    for (const key of keys) {
      const value = tags.get(key);
      if (value !== undefined && value.length > 0) {
        return value;
      }
    }
    return undefined;
  };
  const pageTitle = TITLE_TAG.exec(head)?.[1];
  const data: SocialOgData = {};
  const title = pick('og:title', 'twitter:title');
  const description = pick('og:description', 'twitter:description', 'description');
  const image = pick('og:image', 'twitter:image');
  const siteName = pick('og:site_name');
  const type = pick('og:type');
  const publishedTime = pick('article:published_time');
  const page = pageTitle === undefined ? undefined : decodeEntities(pageTitle).trim();
  if (title !== undefined) data.title = title;
  if (description !== undefined) data.description = description;
  if (image !== undefined) data.image = image;
  if (siteName !== undefined) data.siteName = siteName;
  if (type !== undefined) data.type = type;
  if (publishedTime !== undefined) data.publishedTime = publishedTime;
  if (page !== undefined && page.length > 0) data.pageTitle = page;
  return data;
}

export function hasOgContent(og: SocialOgData): boolean {
  return og.title !== undefined || og.description !== undefined;
}
