import {
  elapsedMs,
  parityCases,
} from '../../../../common/utilities/__tests__/linear-text.fixtures';
import { definitionDestinations } from '../definition-destinations.utility';
import { addsNoLinksOrMarkup } from '../translation-output.utility';

// The regex this scan replaced (2026-11-29): its blanks cross lines, so a run of empty lines was
// re-scanned from every line start. On short texts it is the reference.
const OLD_DEFINITION = /^\s*\[[^\]\n]+\]:\s*<?(\S+?)>?\s*$/gmu;

const BUDGET_MS = 500;
const HOSTILE_CHARS = 200_000;

const PIECES = [
  '[',
  ']',
  ':',
  ']:',
  '[a]:',
  '[b]: ',
  ' ',
  '  ',
  '\n',
  '\n\n',
  '\r',
  '\r\n',
  '\u2028',
  '\t',
  '\u00A0',
  '<',
  '>',
  'a',
  '#x',
  'https://x.test/a',
  '\u{1F600}',
];

function oldDestinations(text: string): string[] {
  return [...text.matchAll(OLD_DEFINITION)].map((match) => match[1] ?? '');
}

describe('definitionDestinations matches the definition regex it replaced', () => {
  it('on 40,000 generated texts', () => {
    for (const text of parityCases(19, PIECES, 12, 40_000)) {
      expect(definitionDestinations(text), JSON.stringify(text)).toEqual(oldDestinations(text));
    }
  });

  it('keeps the documented forms', () => {
    const text =
      '[a]: https://x.test/a\n[b]: <https://x.test/b> \n  [c]:\n\n  https://x.test/c\n[d]: e f';
    expect(definitionDestinations(text)).toEqual([
      'https://x.test/a',
      'https://x.test/b',
      'https://x.test/c',
    ]);
    expect(definitionDestinations(text)).toEqual(oldDestinations(text));
  });

  it.each([
    ['line breaks', '\n'.repeat(HOSTILE_CHARS)],
    ['blank lines before a bracket that never closes', `${' \n'.repeat(HOSTILE_CHARS / 2)}[a`],
    ['carriage returns inside one label', `${'[a\r'.repeat(HOSTILE_CHARS / 3)}`],
    ['definitions whose line goes on', '[a]: b c\n'.repeat(HOSTILE_CHARS / 9)],
  ])('reads %s (200,000 characters) within the budget', (_name, text) => {
    expect(elapsedMs(() => definitionDestinations(text))).toBeLessThan(BUDGET_MS);
  });

  it('checks a hostile translation within the budget', () => {
    // Empty lines, a link ending in a long dot run and a non-ASCII host ending in a long slash run.
    const tail = `${'\n'.repeat(HOSTILE_CHARS / 2)} //${'.'.repeat(HOSTILE_CHARS / 4)}x //ж${'/'.repeat(HOSTILE_CHARS / 4)}x`;
    let accepted: boolean | null = null;
    const ms = elapsedMs(() => {
      accepted = addsNoLinksOrMarkup(
        `Read [the doc](https://example.org/a).${tail}`,
        `Lisez [la doc](https://example.org/a).${tail}`,
      );
    });

    expect(ms).toBeLessThan(BUDGET_MS);
    expect(accepted).toBe(true);
    expect(addsNoLinksOrMarkup(`Read.${tail}`, `Lisez.${tail} //жж.x`)).toBe(false);
  });
});
