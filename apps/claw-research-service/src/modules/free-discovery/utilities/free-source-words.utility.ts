import {
  FREE_SOURCE_URL_WORD_MAX_CHARS,
  FREE_SOURCE_URL_WORD_MIN_CHARS,
  FREE_SOURCE_URL_WORDS_MAX,
} from '../constants/free-discovery.constants';

/**
 * Up to three distinctive words of a topic (ASCII letters and digits only) to look for inside an address. Only these
 * characters ever reach an index filter, so a topic can never inject a pattern. A topic with none gives an empty list
 * and the address-index sources skip it.
 */
export function urlWordsOf(query: string): string[] {
  const words = query
    .normalize('NFKD')
    .toLowerCase()
    .split(/[^a-z\d]+/u)
    .filter(
      (word) =>
        word.length >= FREE_SOURCE_URL_WORD_MIN_CHARS &&
        word.length <= FREE_SOURCE_URL_WORD_MAX_CHARS,
    );
  return [...new Set(words)]
    .sort((a, b) => b.length - a.length)
    .slice(0, FREE_SOURCE_URL_WORDS_MAX);
}

/** The regular expression an index filter matches an address against: any of the words, anywhere. */
export function urlWordPattern(words: readonly string[]): string {
  return `.*(${words.join('|')}).*`;
}

/** A readable title from an address path when the index gives none: `/news/solar-power-2026` becomes `solar power 2026`. */
export function titleFromUrl(url: string): string {
  if (!URL.canParse(url)) {
    return '';
  }
  const parsed = new URL(url);
  const segments = parsed.pathname.split('/').filter((part) => part.length > 0);
  const last = segments.at(-1) ?? parsed.hostname;
  let decoded = last;
  try {
    decoded = decodeURIComponent(last);
  } catch {
    decoded = last;
  }
  return decoded
    .replace(/\.[a-z\d]{2,5}$/iu, '')
    .replaceAll(/[-_+]+/gu, ' ')
    .trim();
}

/** The hostnames of a host list as bare lower-case names with no www prefix, no duplicates, only plausible names. */
export function bareHosts(hosts: readonly string[], max: number): string[] {
  const names = hosts
    .map((host) => host.toLowerCase().replace(/^www\./u, ''))
    .filter((host) => /^[a-z\d.-]{3,253}$/u.test(host) && host.includes('.'));
  return [...new Set(names)].slice(0, max);
}
