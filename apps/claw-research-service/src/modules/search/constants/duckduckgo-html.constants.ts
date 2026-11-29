// The pieces of a DuckDuckGo HTML results page that `duckduckgo-html.utility.ts` looks for, each
// on its own and case-insensitive like the single pattern they replaced (2026-11-29).
export const DDG_ANCHOR_OPEN_RE = /<a/gi;
export const DDG_ANCHOR_CLOSE_RE = /<\/a>/gi;
export const DDG_RESULT_CLASS_RE = /class="result__a"/gi;
export const DDG_SNIPPET_CLASS_RE = /class="result__snippet"/gi;
export const DDG_HREF_RE = /href="/gi;
