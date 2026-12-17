import type { CatalogPageSignals } from '../types/catalog-reader.types';

/** Fixed patterns of the protocol readers. Literals only: a page never decides what a pattern looks for. */

export const NEWS_SITEMAP_URL_OPENER_RE = /<(url)\b/gi;
export const NEWS_SITEMAP_LOC_OPENER_RE = /<(loc)\b/gi;
export const NEWS_SITEMAP_NEWS_OPENER_RE = /<(news:news)\b/gi;
export const NEWS_SITEMAP_TITLE_OPENER_RE = /<(news:title)\b/gi;
export const NEWS_SITEMAP_DATE_OPENER_RE = /<(news:publication_date)\b/gi;
export const NEWS_SITEMAP_CLOSERS: ReadonlyMap<string, RegExp> = new Map([
  ['url', /<\/url(?=[\t\n\f\r />])/gi],
  ['loc', /<\/loc(?=[\t\n\f\r />])/gi],
  ['news:news', /<\/news:news(?=[\t\n\f\r />])/gi],
  ['news:title', /<\/news:title(?=[\t\n\f\r />])/gi],
  ['news:publication_date', /<\/news:publication_date(?=[\t\n\f\r />])/gi],
]);
export const XML_CDATA_RE = /^<!\[CDATA\[([\s\S]*?)\]\]>$/iu;
export const XML_ENTITY_DECLARATION_RE = /<!ENTITY/iu;
export const XML_DOCTYPE_SUBSET_RE = /<!DOCTYPE[^>]*\[/iu;
export const XML_TAG_RE = /<(\/?)([A-Za-z_][\w:.-]*)[^>]*?(\/?)>/gu;
export const XML_COMMENT_OR_CDATA_RE = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>/gu;

export const OEMBED_LINK_TYPES: ReadonlySet<string> = new Set([
  'application/json+oembed',
  'text/xml+oembed',
  'application/xml+oembed',
]);
export const WORDPRESS_API_REL = 'https://api.w.org/';
export const WORDPRESS_GENERATOR_RE = /\bwordpress\b/iu;
export const DISCOURSE_GENERATOR_RE = /\bdiscourse\b/iu;
export const GENERATOR_META_NAME = 'generator';
export const JSON_LD_ARTICLE_TYPES: ReadonlySet<string> = new Set([
  'article',
  'newsarticle',
  'blogposting',
  'reportagenewsarticle',
  'analysisnewsarticle',
  'liveblogposting',
]);
export const ACTIVITYPUB_NODEINFO_REL_PREFIX = 'http://nodeinfo.diaspora.software/ns/schema/';
export const ACTIVITYPUB_SOFTWARE_NAMES: ReadonlySet<string> = new Set([
  'mastodon',
  'pixelfed',
  'misskey',
  'pleroma',
  'akkoma',
  'gotosocial',
  'friendica',
  'hometown',
  'glitch-soc',
]);
export const HTML_TAG_STRIP_RE = /<[^>]*>/gu;
export const WHITESPACE_RE = /\s+/gu;
export const HOST_LABEL_RE = /^[a-z0-9-]+$/u;

export const NO_PAGE_SIGNALS: CatalogPageSignals = {
  wordpress: false,
  discourse: false,
  oembedUrl: null,
};
