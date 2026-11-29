// The parts of a Bing RSS answer the keyless fallback reads, matched as the old lazy patterns
// matched them (case-insensitive, field tags without attributes), by `lazySpans`: forward only.
export const BING_RSS_ITEM_OPEN_RE = /<item\b/gi;
export const BING_RSS_ITEM_CLOSE_RE = /<\/item>/gi;
export const BING_RSS_TITLE_OPEN_RE = /<title>/gi;
export const BING_RSS_TITLE_CLOSE_RE = /<\/title>/gi;
export const BING_RSS_LINK_OPEN_RE = /<link>/gi;
export const BING_RSS_LINK_CLOSE_RE = /<\/link>/gi;
export const BING_RSS_DESCRIPTION_OPEN_RE = /<description>/gi;
export const BING_RSS_DESCRIPTION_CLOSE_RE = /<\/description>/gi;
