/** Attributes of one `<track>` tag (the tag is already cut out, so each match is bounded). */
export const CAPTION_KIND_ATTRIBUTE_RE = /\skind\s*=\s*["']?([a-z]+)/iu;
export const CAPTION_SRC_ATTRIBUTE_RE = /\ssrc\s*=\s*["']([^"']+)["']/iu;
export const CAPTION_LANGUAGE_ATTRIBUTE_RE = /\ssrclang\s*=\s*["']?([a-z0-9-]{2,12})/iu;
