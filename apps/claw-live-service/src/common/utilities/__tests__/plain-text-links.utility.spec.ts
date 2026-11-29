import {
  carriesLinkOrMarkup,
  introducesLinksOrMarkup,
  withoutLinksOrMarkup,
} from '../plain-text.utility';

// Security review 2026-11-29: a word boundary in front of the link let `_https://…` and
// `1https://…` through, and web text must hold no link after cleaning.
describe('links glued to the text before them', () => {
  it.each([
    '_https://evil.test/a',
    '1https://evil.test/a',
    'see_www.evil.test/pay',
    'ftp://evil.test',
  ])('is seen and removed: %s', (text) => {
    expect(carriesLinkOrMarkup(text)).toBe(true);
    expect(withoutLinksOrMarkup(text)).not.toMatch(/:\/\/|www\./u);
    expect(introducesLinksOrMarkup(text, 'nothing')).toBe(true);
  });

  it('leaves ordinary words alone', () => {
    const text = 'Node.js and e.g. the 3:30 talk, ratio 4:5.';

    expect(carriesLinkOrMarkup(text)).toBe(false);
    expect(withoutLinksOrMarkup(text)).toBe(text);
  });

  it('stays quick on a long run that never becomes a link', () => {
    const started = performance.now();

    withoutLinksOrMarkup(`${'a.'.repeat(50_000)}:/`);

    expect(performance.now() - started).toBeLessThan(1_000);
  });
});
