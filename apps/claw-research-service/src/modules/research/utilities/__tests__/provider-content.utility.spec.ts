import { isUsableProviderText, pageFromProviderText } from '../provider-content.utility';
import type { EvidenceItem } from '../../types/evidence-bundle.types';

const long = (text: string, chars: number): string =>
  `${text} `.repeat(Math.ceil(chars / text.length));

describe('isUsableProviderText', () => {
  it('uses real text at or over the minimum', () => {
    expect(
      isUsableProviderText(long('Inflation rose in March because of energy prices.', 2000), 1500),
    ).toBe(true);
  });

  it('refuses text under the minimum, empty text and whitespace', () => {
    expect(isUsableProviderText('short text', 1500)).toBe(false);
    expect(isUsableProviderText('   ', 1500)).toBe(false);
    expect(isUsableProviderText('', 0 + 1)).toBe(false);
  });

  it('refuses a short "turn on JavaScript" or sign-in wall even when it is over the minimum', () => {
    const wall = long('Please enable JavaScript to view this page.', 1600);
    expect(wall.length).toBeLessThan(2000);
    expect(isUsableProviderText(wall, 1500)).toBe(false);
    expect(isUsableProviderText(long('Sign in to continue reading.', 1600), 1500)).toBe(false);
  });
});

describe('pageFromProviderText', () => {
  const target: EvidenceItem = {
    id: 'h1',
    title: 'Result',
    url: 'https://example.com/a',
    snippet: 'snippet',
    source: 'search',
    providerKind: null,
    publishedAt: '2026-01-01',
    fetchedAt: null,
    confidence: 0.9,
    query: 'q',
  };

  it('becomes a page that was read, with no claim about how it was fetched', () => {
    const page = pageFromProviderText(target, '  full page text  ');
    expect(page.source).toBe('fetch');
    expect(page.fetchStatus).toBe('OK');
    expect(page.snippet).toBe('full page text');
    expect(page.fetch).toBeUndefined();
    expect(page.url).toBe(target.url);
    expect(page.query).toBe('q');
    expect(page.confidence).toBeCloseTo(0.95);
  });
});
