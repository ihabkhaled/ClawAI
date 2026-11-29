import { describe, expect, it } from 'vitest';

import { canonicalUrlKey } from '../canonical-url.utility';

// The implementation before 2026-11-29: a delete per tracking name, then a slash-trim pattern.
const OLD_TRACKING_PARAMS = new Set([
  'fbclid',
  'gclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'ref',
  'ref_src',
]);
function oldCanonicalUrlKey(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    for (const key of [...url.searchParams.keys()]) {
      const lower = key.toLowerCase();
      if (lower.startsWith('utm_') || OLD_TRACKING_PARAMS.has(lower)) {
        url.searchParams.delete(key);
      }
    }
    url.searchParams.sort();
    const host = url.host.toLowerCase().replace(/^www\./u, '');
    const path = url.pathname.replace(/\/+$/u, '');
    return `${host}${path}${url.search}`;
  } catch {
    return rawUrl.trim().toLowerCase();
  }
}

const ORIGINS = [
  'https://www.A.example',
  'http://a.example:8080',
  'https://a.example',
  'HTTPS://WWW.a.EXAMPLE:443',
];
const PATHS = ['', '/', '//', '/x', '/x/', '/X//', '/a%20b/', '/%2F/'];
const QUERIES = [
  '',
  '?',
  '?b=2&a=1',
  '?utm_source=x',
  '?UTM_Medium=y&z=1',
  '?fbclid=1&ref=2&keep=3',
  '?a=1&a=2&utm_x',
  '?q=a+b&q=%7E&Ref_Src=1',
  '?=x&&',
  '?msclkid=1&MC_CID=2&gclid',
];
const FRAGMENTS = ['', '#top'];
const URLS = [
  ...ORIGINS.flatMap((origin) =>
    PATHS.flatMap((path) =>
      QUERIES.flatMap((query) =>
        FRAGMENTS.map((fragment) => `${origin}${path}${query}${fragment}`),
      ),
    ),
  ),
  'not a url',
  '  HTTP://X ',
  '',
];

describe('canonicalUrlKey keeps the keys it made before', () => {
  it(`on ${String(URLS.length)} URLs of every host, path, query and fragment shape`, () => {
    for (const url of URLS) {
      expect(canonicalUrlKey(url)).toBe(oldCanonicalUrlKey(url));
    }
  });
});

// Old code: 20,000 distinct tracking names took 21 s, a 200,000-slash path 16.5 s.
describe('canonicalUrlKey on hostile URLs', () => {
  it.each([
    [
      '20,000 distinct tracking parameters',
      `https://a.example/p?${Array.from({ length: 20_000 }, (_, index) => `utm_${String(index)}=1`).join('&')}&keep=1`,
      'a.example/p?keep=1',
    ],
    ['a path of 200,000 slashes and a letter', `https://a.example/${'/'.repeat(200_000)}a`, null],
    [
      'a path ending in 200,000 slashes',
      `https://a.example/p${'/'.repeat(200_000)}`,
      'a.example/p',
    ],
  ])('%s: under 500 ms', (_name, url, expected) => {
    const started = performance.now();
    const key = canonicalUrlKey(url);
    expect(performance.now() - started).toBeLessThan(500);
    if (expected !== null) {
      expect(key).toBe(expected);
    }
  });
});
