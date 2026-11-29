/**
 * What a viewer can click: scheme URLs, `www.` hosts, `mailto:` and e-mail addresses. Matched
 * anywhere (a word boundary let `_https://…` through) with bounded repeats, so it stays linear.
 */
export const LINK_PATTERN =
  /(?:[a-z][a-z0-9+.-]{0,30}:\/\/|www\.|mailto:)[^\s"'<>]+|[a-z0-9._%+-]{1,64}@[a-z0-9.-]{1,190}\.[a-z]{2,24}/giu;
export const LINK_REMOVAL_MAX_PASSES = 4;

/**
 * Markup a model could add: HTML tags, markdown links/images, code fences. Every repeat is bounded
 * (a tag 2000 characters after its first letter, link text 500, a destination 2000): without a
 * bound, one megabyte of `<a<a<a` or `[[[[` with no closer is quadratic. A longer tag or link
 * stays as text.
 */
export const MARKUP_PATTERN = /<\/?[a-z][^>]{0,2000}>|!?\[[^\]]{0,500}\]\([^)]{0,2000}\)|```/giu;
