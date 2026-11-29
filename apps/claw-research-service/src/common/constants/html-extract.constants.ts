export const HTML_BLOCKED_SCHEMES = ['javascript:', 'vbscript:', 'data:', 'mailto:', 'blob:'];

// Openers and closers for the forward-only scans in `html-scan.utility.ts`. Never match a whole
// element with one pattern: on a fetched page that is quadratic (2026-11-29). A closer finds only
// where the end tag starts, `</name` and then a space, `/` or `>`, so `</script >` and
// `</script x>` end the element as they do in a browser.
export const HTML_REMOVED_BLOCK_OPENER_RE = /<(script|style|noscript|iframe|svg)\b/gi;
export const HTML_REMOVED_BLOCK_CLOSERS: ReadonlyMap<string, RegExp> = new Map([
  ['script', /<\/script(?=[\t\n\f\r />])/gi],
  ['style', /<\/style(?=[\t\n\f\r />])/gi],
  ['noscript', /<\/noscript(?=[\t\n\f\r />])/gi],
  ['iframe', /<\/iframe(?=[\t\n\f\r />])/gi],
  ['svg', /<\/svg(?=[\t\n\f\r />])/gi],
]);
export const HTML_TITLE_OPENER_RE = /<(title)/gi;
export const HTML_TITLE_CLOSERS: ReadonlyMap<string, RegExp> = new Map([
  ['title', /<\/title(?=[\t\n\f\r />])/gi],
]);
export const HTML_ANCHOR_OPENER_RE = /<(a)\b/gi;
/** The `href` of an anchor, never a `data-href`. */
export const HTML_ANCHOR_HREF_RE = /(?<![\w-])href\s*=\s*["']([^"']+)["']/i;
/** Longer addresses are junk, and every later step costs more the longer they are. */
export const HTML_MAX_URL_CHARS = 8192;
export const HTML_WHITESPACE_RE = /\s+/g;
export const HTML_ENTITY_RE = /&(lt|gt|amp|quot|#39|nbsp);/g;

// ─── Head metadata ──────────────────────────────────────────────────────────
//
// Attribute order inside a tag is not fixed (`<meta content="x" name="y">` is
// as valid as the reverse), so each tag is matched whole first and its
// attributes are pulled out of that substring individually — never assumed to
// appear in a specific order.

export const HTML_META_OPENER_RE = /<(meta)\b/gi;
export const HTML_LINK_OPENER_RE = /<(link)\b/gi;
export const HTML_SCRIPT_OPENER_RE = /<(script)\b/gi;
export const HTML_SCRIPT_CLOSERS: ReadonlyMap<string, RegExp> = new Map([
  ['script', /<\/script(?=[\t\n\f\r />])/gi],
]);
export const HTML_JSON_LD_TYPE_RE = /type\s*=\s*["']application\/ld\+json["']/i;

/**
 * Fixed, non-dynamic patterns for pulling one attribute out of an already-
 * matched tag substring. Kept as literals (never `new RegExp(name)`) so this
 * cannot become a non-literal-regexp finding.
 */
export const HTML_ATTR_RE = {
  name: /\bname\s*=\s*["']([^"']*)["']/i,
  property: /\bproperty\s*=\s*["']([^"']*)["']/i,
  content: /\bcontent\s*=\s*["']([^"']*)["']/i,
  href: /\bhref\s*=\s*["']([^"']*)["']/i,
  rel: /\brel\s*=\s*["']([^"']*)["']/i,
  hreflang: /\bhreflang\s*=\s*["']([^"']*)["']/i,
  type: /\btype\s*=\s*["']([^"']*)["']/i,
} as const;

/** The two feed content-types autodiscovery `<link>` tags declare. */
export const FEED_LINK_MIME_TYPES: ReadonlySet<string> = new Set([
  'application/rss+xml',
  'application/atom+xml',
]);

/** `og:` and `twitter:` properties/names are lowercase by spec convention. */
export const OG_PREFIX = 'og:';
export const TWITTER_PREFIX = 'twitter:';

export const HTML_ENTITY_MAP: ReadonlyMap<string, string> = new Map<string, string>([
  ['lt', '<'],
  ['gt', '>'],
  ['amp', '&'],
  ['quot', '"'],
  ['#39', "'"],
  ['nbsp', ' '],
]);
