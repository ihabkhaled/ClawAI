import { gdeltCountryFilter, gdeltQueryOf } from '../utilities/gdelt-query.utility';
import { vetFreeHits, vettedFreeUrl } from '../utilities/free-source-hit.utility';
import {
  bareHosts,
  titleFromUrl,
  urlWordPattern,
  urlWordsOf,
} from '../utilities/free-source-words.utility';
import type { FreeSourceHit } from '../types/free-discovery.types';

const hit = (url: string, extra: Partial<FreeSourceHit> = {}): FreeSourceHit => ({
  url,
  title: 't',
  snippet: 's',
  publishedAt: null,
  language: null,
  ...extra,
});

describe('vetting of free source hits', () => {
  it.each([
    'javascript:alert(1)',
    'file:///etc/passwd',
    'ftp://example.org/x',
    'https://user:pass@example.org/',
    'http://127.0.0.1/admin',
    'http://localhost/x',
    'http://169.254.169.254/latest',
    'http://[::1]/',
    'http://intranet/',
    'not a url',
    `https://example.org/${'a'.repeat(2100)}`,
  ])('drops %s', (url) => {
    expect(vettedFreeUrl(url)).toBeNull();
  });

  it('keeps a web address without its fragment, deduplicates, cuts and strips markup', () => {
    const vetted = vetFreeHits(
      [
        hit('https://example.org/a#top', { title: '<script>x</script>Hello', language: 'FR' }),
        hit('https://example.org/a', { language: 'french' }),
        hit('https://example.org/b', { publishedAt: 'garbage' }),
        hit('https://example.org/c'),
      ],
      2,
    );
    expect(vetted.map((entry) => entry.url)).toEqual([
      'https://example.org/a',
      'https://example.org/b',
    ]);
    expect(vetted[0]).toMatchObject({ language: 'fr' });
    expect(vetted[0]?.title).not.toContain('<');
    expect(vetted[1]?.publishedAt).toBeNull();
  });

  it('never keeps more than the hard ceiling whatever the caller asks', () => {
    const many = Array.from({ length: 300 }, (_, index) =>
      hit(`https://example.org/p${String(index)}`),
    );
    expect(vetFreeHits(many, 10_000)).toHaveLength(100);
  });
});

describe('query helpers', () => {
  it('builds a GDELT phrase with the planner language and country', () => {
    expect(gdeltQueryOf('climate summit', 'fr', 'FR')).toBe(
      '"climate summit" sourcelang:french sourcecountry:france',
    );
    expect(gdeltQueryOf('a long topic about solar power in remote villages', null, null)).toBe(
      'long topic about solar',
    );
    expect(gdeltQueryOf('!!', 'fr', null)).toBeNull();
    expect(gdeltCountryFilter('US')).toBe('sourcecountry:unitedstates');
    expect(gdeltCountryFilter('zz1')).toBeNull();
  });

  it('only lets letters and digits into an address filter', () => {
    const words = urlWordsOf('Solar-power (2026) ".*)|(x" eolienne énergie');
    expect(words.every((word) => /^[a-z\d]+$/u.test(word))).toBe(true);
    expect(urlWordPattern(['solar', 'power'])).toBe('.*(solar|power).*');
    expect(urlWordsOf('ab cd')).toEqual([]);
  });

  it('cleans hosts and titles', () => {
    expect(bareHosts(['WWW.Example.org', 'example.org', 'localhost', 'a b.com'], 5)).toEqual([
      'example.org',
    ]);
    expect(titleFromUrl('https://x.org/news/solar-power_2026.html')).toBe('solar power 2026');
    expect(titleFromUrl('nonsense')).toBe('');
  });
});
