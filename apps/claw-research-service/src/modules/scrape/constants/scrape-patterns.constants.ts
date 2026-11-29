/**
 * HTML regex patterns used by the extractors. We avoid depending on a
 * full DOM parser in Session 1; a cheerio/JSDOM upgrade is tracked for
 * Session 2 behind a ScrapeAdapter interface.
 */
// Openers and closers for `html-scan.utility.ts`. Never match a whole element with one pattern: on
// a page whose tags never close that is quadratic (2026-11-29: 38 s for a 400 KB page). A closer
// finds where the end tag starts (`</p` and then a space, `/` or `>`), as a browser reads it.
export const SCRAPE_SCRIPT_STYLE_OPENER_RE = /<(script|style|noscript)\b/gi;
export const SCRAPE_SCRIPT_STYLE_CLOSERS: ReadonlyMap<string, RegExp> = new Map([
  ['script', /<\/script(?=[\t\n\f\r />])/gi],
  ['style', /<\/style(?=[\t\n\f\r />])/gi],
  ['noscript', /<\/noscript(?=[\t\n\f\r />])/gi],
]);
export const SCRAPE_NAV_FOOTER_OPENER_RE = /<(nav|footer|aside|header)\b/gi;
export const SCRAPE_NAV_FOOTER_CLOSERS: ReadonlyMap<string, RegExp> = new Map([
  ['nav', /<\/nav(?=[\t\n\f\r />])/gi],
  ['footer', /<\/footer(?=[\t\n\f\r />])/gi],
  ['aside', /<\/aside(?=[\t\n\f\r />])/gi],
  ['header', /<\/header(?=[\t\n\f\r />])/gi],
]);
export const SCRAPE_ASIDE_OPENER_RE = /<(aside)\b/gi;
export const SCRAPE_TITLE_OPENER_RE = /<(title)\b/gi;
export const SCRAPE_TITLE_CLOSERS: ReadonlyMap<string, RegExp> = new Map([
  ['title', /<\/title(?=[\t\n\f\r />])/gi],
]);
export const SCRAPE_HEADING_OPENER_RE = /<(h[1-6])\b/gi;
export const SCRAPE_HEADING_CLOSERS: ReadonlyMap<string, RegExp> = new Map([
  ['h1', /<\/h1(?=[\t\n\f\r />])/gi],
  ['h2', /<\/h2(?=[\t\n\f\r />])/gi],
  ['h3', /<\/h3(?=[\t\n\f\r />])/gi],
  ['h4', /<\/h4(?=[\t\n\f\r />])/gi],
  ['h5', /<\/h5(?=[\t\n\f\r />])/gi],
  ['h6', /<\/h6(?=[\t\n\f\r />])/gi],
]);
export const SCRAPE_PARAGRAPH_OPENER_RE = /<(p)\b/gi;
export const SCRAPE_PARAGRAPH_CLOSERS: ReadonlyMap<string, RegExp> = new Map([
  ['p', /<\/p(?=[\t\n\f\r />])/gi],
]);
export const SCRAPE_TABLE_OPENER_RE = /<(table)\b/gi;
export const SCRAPE_TABLE_CLOSERS: ReadonlyMap<string, RegExp> = new Map([
  ['table', /<\/table(?=[\t\n\f\r />])/gi],
]);
export const SCRAPE_TABLE_ROW_OPENER_RE = /<(tr)\b/gi;
export const SCRAPE_TABLE_ROW_CLOSERS: ReadonlyMap<string, RegExp> = new Map([
  ['tr', /<\/tr(?=[\t\n\f\r />])/gi],
]);
export const SCRAPE_TABLE_CELL_OPENER_RE = /<(th|td)\b/gi;
export const SCRAPE_TABLE_CELL_CLOSERS: ReadonlyMap<string, RegExp> = new Map([
  ['th', /<\/th(?=[\t\n\f\r />])/gi],
  ['td', /<\/td(?=[\t\n\f\r />])/gi],
]);
export const SCRAPE_WS_RE = /\s+/g;

export const SCRAPE_ARTICLE_MAX_PARAGRAPHS = 200;
export const SCRAPE_DOCS_MAX_HEADINGS = 100;
export const SCRAPE_TABLE_MAX_TABLES = 20;
export const SCRAPE_TABLE_MAX_ROWS = 200;
export const SCRAPE_TEXT_MAX_CHARS = 50_000;
