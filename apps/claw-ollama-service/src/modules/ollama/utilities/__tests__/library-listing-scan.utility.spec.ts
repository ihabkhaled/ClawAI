import { scanLibraryItems } from '../library-listing-scan.utility';
import { LIBRARY_SCAN_FIXTURES } from './library-listing-scan.fixtures';

// The old code read the page with one global pattern of nested lazy groups. That
// pattern matches tags, so it is not repeated here: the fixtures hold what it found
// on 833 pages (realistic cards, malformed ones and seeded random markup), recorded
// from it on 2026-11-29. The hostile inputs are 200,000 characters that never close
// a card; the old pattern took 4.3 s on the first one (Node 24).

function within500ms(run: () => unknown): void {
  const started = performance.now();
  run();
  expect(performance.now() - started).toBeLessThan(500);
}

describe('scanLibraryItems', () => {
  it('finds the cards the old pattern found on every recorded page', () => {
    for (const fixture of LIBRARY_SCAN_FIXTURES) {
      expect(scanLibraryItems(fixture.html, 100), fixture.html).toEqual(fixture.items);
    }
  });

  it('stops at the limit with the first cards, as slicing the full list did', () => {
    for (const fixture of LIBRARY_SCAN_FIXTURES) {
      expect(scanLibraryItems(fixture.html, 1), fixture.html).toEqual(fixture.items.slice(0, 1));
    }
  });

  it('reads a card with its trimmed name and summary', () => {
    const html =
      '<a href="/library/llama3" class="x"><h2> Llama 3 </h2><p> Meta model </p></a>' +
      '<a href="/library/qwen3"><h2>Qwen 3</h2><p></p></a>';
    expect(scanLibraryItems(html, 20)).toEqual([
      { slug: 'llama3', displayName: 'Llama 3', description: 'Meta model' },
      { slug: 'qwen3', displayName: 'Qwen 3', description: '' },
    ]);
  });

  it('keeps only the first 20 cards of a long page', () => {
    const page = Array.from(
      { length: 60 },
      (_, order) => `<a href="/library/m${String(order)}"><h2>M${String(order)}</h2><p>d</p></a>`,
    ).join('');
    const items = scanLibraryItems(page, 20);
    expect(items).toHaveLength(20);
    expect(items.at(-1)?.slug).toBe('m19');
  });

  it('reads 200,000 characters of "<a " in under 500 ms (old: 4.3 s)', () => {
    within500ms(() => expect(scanLibraryItems('<a '.repeat(66_667), 20)).toEqual([]));
  });

  it('reads 200,000 characters of anchors that never get a title in under 500 ms', () => {
    const hostile = '<a href="/library/x">'.repeat(9_524);
    within500ms(() => expect(scanLibraryItems(hostile, 20)).toEqual([]));
  });

  it('reads 200,000 characters of titles with no closing tag in under 500 ms', () => {
    const hostile = `<a href="/library/x">${'<h2>t'.repeat(40_000)}`;
    within500ms(() => expect(scanLibraryItems(hostile, 20)).toEqual([]));
  });

  it('reads one tag that holds 200,000 characters of attributes in under 500 ms', () => {
    const hostile = `${'<a x '.repeat(40_000)}>`;
    within500ms(() => expect(scanLibraryItems(hostile, 20)).toEqual([]));
  });

  it('reads 200,000 characters of cards that all repeat the same href in under 500 ms', () => {
    const hostile = `${'<a href="/library/x" '.repeat(9_000)}>`;
    within500ms(() => expect(scanLibraryItems(hostile, 20)).toEqual([]));
  });
});
