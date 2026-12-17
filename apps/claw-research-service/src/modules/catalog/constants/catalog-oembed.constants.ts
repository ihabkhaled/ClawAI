/** Fixed literals of the oEmbed reader (oembed.com spec, section 2.3). A page never decides what the reader looks for. */

/** The four response types the spec defines; any other `type` is refused. */
export const OEMBED_TYPES: ReadonlySet<string> = new Set(['photo', 'video', 'link', 'rich']);
/** The only protocol version the spec defines. */
export const OEMBED_VERSION = '1.0';
/** Most characters of the `html` field looked at, before any scan: the field is bounded work, never the whole body. */
export const OEMBED_HTML_MAX_CHARS = 20_000;
/** Elements whose content is dropped whole (code, styling, frames and plugins) before tags are stripped. */
export const OEMBED_DROPPED_ELEMENTS_RE =
  /<(script|style|iframe|object|template)\b[\s\S]*?<\/\1\s*>/giu;
/** An unclosed dropped element: everything after its opening tag is dropped too. */
export const OEMBED_UNCLOSED_ELEMENT_RE = /<(?:script|style|iframe|object|template)\b[\s\S]*$/iu;
export const OEMBED_XML_ROOT = 'oembed';
export const OEMBED_JOIN = ' · ';
