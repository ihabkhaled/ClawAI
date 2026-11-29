export const SITEMAP_INDEX_ROOT_RE = /<sitemapindex\b/i;
export const SITEMAP_URLSET_ROOT_RE = /<urlset\b/i;

// Openers and closers for `html-scan.utility.ts`; a sitemap is attacker input (2026-11-29).
export const SITEMAP_SITEMAP_ENTRY_OPENER_RE = /<(sitemap)\b/gi;
export const SITEMAP_URL_ENTRY_OPENER_RE = /<(url)\b/gi;

export const SITEMAP_LOC_OPENER_RE = /<(loc)\b/gi;
export const SITEMAP_LASTMOD_OPENER_RE = /<(lastmod)\b/gi;
export const SITEMAP_CHANGEFREQ_OPENER_RE = /<(changefreq)\b/gi;
export const SITEMAP_PRIORITY_OPENER_RE = /<(priority)\b/gi;

/** Where each end tag starts; `</loc >` is a valid XML end tag (`S?` before the `>`). */
export const SITEMAP_CLOSERS: ReadonlyMap<string, RegExp> = new Map([
  ['sitemap', /<\/sitemap(?=[\t\n\f\r />])/gi],
  ['url', /<\/url(?=[\t\n\f\r />])/gi],
  ['loc', /<\/loc(?=[\t\n\f\r />])/gi],
  ['lastmod', /<\/lastmod(?=[\t\n\f\r />])/gi],
  ['changefreq', /<\/changefreq(?=[\t\n\f\r />])/gi],
  ['priority', /<\/priority(?=[\t\n\f\r />])/gi],
]);

/**
 * `xhtml:link` is the namespaced form the sitemaps.org hreflang extension
 * documents; some generators emit a bare `link` instead when they declare
 * the xhtml namespace as default. Both are self-closing (`.../>` or
 * `...></xhtml:link>` are both seen in the wild), so this matches the OPEN
 * tag only and reads its attributes, not tag content.
 */
export const SITEMAP_ALTERNATE_LINK_OPENER_RE = /<((?:xhtml:)?link)\b/gi;
export const SITEMAP_ALTERNATE_REL_RE = /rel\s*=\s*["']alternate["']/i;

export const SITEMAP_CDATA_RE = /^<!\[CDATA\[([\s\S]*?)\]\]>$/i;
