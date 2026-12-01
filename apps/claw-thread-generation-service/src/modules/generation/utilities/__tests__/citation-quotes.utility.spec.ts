import {
  EVIDENCE_BUNDLE_MAX_CHARS,
  EVIDENCE_BUNDLE_MAX_ITEMS,
} from '../../constants/evidence-gap.constants';
import { FOLLOW_UP_RESERVED_ITEMS } from '../../constants/research-requests.constants';
import type { ResearchQueryResult } from '../../types/research-queries.types';
import { quotedCitationsOf, unverifiedQuotes } from '../citation-quotes.utility';
import { mergeEvidenceBundles } from '../evidence-merge.utility';
import { combineQueryResults } from '../research-bundle.utility';

const citations = [
  { evidenceId: 'aaaa1111', url: 'https://a.example/one' },
  { evidenceId: 'bbbb2222', url: 'https://b.example/two' },
];
const QUOTE = 'the launch price was set at five hundred dollars';

describe('quotedCitationsOf (ADR-243 consumer)', () => {
  it('pairs a quoted passage with the sources cited on its line', () => {
    expect(
      quotedCitationsOf(`# T\n\nThe maker said "${QUOTE}" [aaaa1111, bbbb2222].`, citations),
    ).toEqual([{ quote: QUOTE, urls: ['https://a.example/one', 'https://b.example/two'] }]);
  });

  it.each([
    ['a short quoted name', 'The "Acme Phone" shipped [aaaa1111].'],
    ['a long quote with no citation on its line', `He said "${QUOTE}".\n\nA claim [aaaa1111].`],
    ['an unknown marker', `He said "${QUOTE}" [zzzz9999].`],
    ['text with no quote', 'The price was high [aaaa1111].'],
  ])('ignores %s', (_label, markdown) => {
    expect(quotedCitationsOf(markdown, citations)).toEqual([]);
  });

  it('reads curly, angle and corner quotes, once each, and a bounded number of them', () => {
    const lines = Array.from(
      { length: 40 },
      (_, i) => `He wrote “${QUOTE} number ${String(i)}” [aaaa1111].`,
    );
    const found = quotedCitationsOf(
      [`«${QUOTE}» [bbbb2222]`, ...lines, ...lines].join('\n'),
      citations,
    );

    expect(found[0]).toEqual({ quote: QUOTE, urls: ['https://b.example/two'] });
    expect(found.length).toBeLessThanOrEqual(20);
    expect(new Set(found.map(({ quote }) => quote)).size).toBe(found.length);
  });
});

describe('unverifiedQuotes', () => {
  const quoted = [{ quote: QUOTE, urls: ['https://a.example/one', 'https://b.example/two'] }];
  const check = (url: string, status: string): { quote: string; url: string; status: string } => ({
    quote: QUOTE,
    url,
    status,
  });

  it('keeps a quote found in no checked source', () => {
    expect(
      unverifiedQuotes(quoted, [
        check('https://a.example/one', 'QUOTE_NOT_FOUND'),
        check('https://b.example/two', 'QUOTE_NOT_FOUND'),
      ]),
    ).toEqual([QUOTE]);
  });

  it.each([
    ['one cited source holds it', [check('https://a.example/one', 'VERIFIED')]],
    ['the run does not hold that source', [check('https://a.example/one', 'URL_NOT_IN_EVIDENCE')]],
    ['nothing could be checked', []],
    ['an unknown status', [check('https://a.example/one', 'SOMETHING_NEW')]],
  ])('accepts it when %s', (_label, checks) => {
    expect(unverifiedQuotes(quoted, checks)).toEqual([]);
  });
});

// 2026-12-01: the first pass filled all 45 slots, so every later pass (evidence gap or requested) merged nothing.
describe('the first research pass leaves room for later passes', () => {
  const result = (query: string, count: number, size = 20): ResearchQueryResult => ({
    query,
    evidence: {
      researchRunId: query,
      bundle: {
        items: Array.from({ length: count }, (_, i) => ({
          id: `${query}-${String(i)}`,
          url: `https://${query}.example.com/${String(i)}`,
          snippet: 'x'.repeat(size),
        })),
      },
      sha256: 'a'.repeat(64),
      version: 1,
    },
    itemCount: count,
    skippedForSpend: false,
  });
  const extra = {
    items: [{ id: 'late', url: 'https://late.example.com/x', snippet: 'y'.repeat(5_000) }],
  };

  it.each([
    ['by item count', 10, 20],
    ['by size', 10, 2_500],
  ])('still merges a new source after six full queries, %s', (_label, count, size) => {
    const first = combineQueryResults(
      ['a', 'b', 'c', 'd', 'e', 'f'].map((query) => result(query, count, size)),
      { reserveFollowUpRoom: true },
    );
    const items = first?.bundle['items'] as unknown[];

    expect(items.length).toBeLessThanOrEqual(EVIDENCE_BUNDLE_MAX_ITEMS - FOLLOW_UP_RESERVED_ITEMS);
    expect(JSON.stringify(first?.bundle).length).toBeLessThan(EVIDENCE_BUNDLE_MAX_CHARS);
    expect(mergeEvidenceBundles(first?.bundle ?? {}, extra).addedIds).toEqual(['late']);
  });
});
