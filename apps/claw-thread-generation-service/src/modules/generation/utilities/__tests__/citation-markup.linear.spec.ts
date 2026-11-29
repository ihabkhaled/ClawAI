import {
  BRACKET_FOLD,
  CJK_BRACKET_PATTERN,
  INVISIBLE_MARKS_PATTERN,
} from '../../constants/citation-markup.constants';
import { canonicalCitationText, normalizeEvidenceUrl } from '../citation-id.utility';
import { findCitationMarkers, replaceCitationMarkers } from '../citation-marker-scan.utility';
import { normalizeAuthorOutput } from '../normalize-author-output.utility';
import { splitCitationIds } from '../split-citation-ids.utility';
import { trimEndWhere } from '../trim-characters.utility';
import { elapsedMs, parityCases } from './linear-text.fixtures';

// The regexes these scans replaced (2026-11-29). Each cost the square of a hostile run; on short
// texts they are fast, so they serve as the reference here.
const OLD_MARKER = /[[［【〔]{1,2}\s*([^[\]［］【】〔〕\n]{4,200}?)\s*[\]］】〕]{1,2}/gu;
const OLD_ID_SPLIT = /\s*[,;،؛，；、]\s*/u;
const OLD_ID_WRAPPER = /^[\s[\](){}<>"'`“”‘’«»]+|[\s[\](){}<>"'`“”‘’«»]+$/gu;
const OLD_TRAILING_SLASHES = /\/+$/u;

const BUDGET_MS = 500;
const HOSTILE_CHARS = 200_000;

const MARKER_PIECES = [
  '[',
  ']',
  '［',
  '］',
  '【',
  '】',
  '〔',
  '〕',
  '「',
  ' ',
  '  ',
  '\n',
  '\t',
  '\r',
  '\u00A0',
  '\u2028',
  'a',
  'b1',
  'abcd',
  ',',
  '\u{1F600}',
  '\uD83D',
  '922197023defa567',
];

function oldMarkers(text: string): Array<[number, string, string]> {
  return [...text.matchAll(OLD_MARKER)].map((match) => [match.index, match[0], match[1] ?? '']);
}

function newMarkers(text: string): Array<[number, string, string]> {
  return findCitationMarkers(text).map(({ start, end, body }) => [
    start,
    text.slice(start, end),
    body,
  ]);
}

/** Bodies near the 4 and 200 code point limits, with blanks and line feeds around them. */
function limitCases(): string[] {
  const cases: string[] = [];
  const blanks = ['', ' ', '  ', '\n', ' \n ', '\n\n', '   \n', '\t \u00A0'];
  for (const before of blanks) {
    for (const after of blanks) {
      for (const size of [0, 1, 2, 3, 4, 5, 6, 198, 199, 200, 201, 202]) {
        for (const unit of ['x', '\u{1F600}', 'a b']) {
          const body = unit.repeat(size);
          cases.push(`[${before}${body}${after}]`, `[[${before}${body}${after}]]`);
          cases.push(`【${before}${body}${after}】】 tail`);
        }
      }
    }
  }
  return cases;
}

describe('findCitationMarkers matches the marker regex it replaced', () => {
  it('on 30,000 generated texts and every bracket and blank combination', () => {
    for (const text of parityCases(20261129, MARKER_PIECES, 14, 30_000)) {
      expect(newMarkers(text), JSON.stringify(text)).toEqual(oldMarkers(text));
    }
  });

  it('at the body length limits, counted in code points', () => {
    for (const text of limitCases()) {
      expect(newMarkers(text), JSON.stringify(text)).toEqual(oldMarkers(text));
    }
  });

  it('replaces exactly what replaceAll replaced', () => {
    const replace = (marker: string, body: string): string => `{${body}|${String(marker.length)}}`;
    for (const text of parityCases(7, MARKER_PIECES, 12, 10_000)) {
      expect(replaceCitationMarkers(text, replace)).toBe(
        text.replaceAll(OLD_MARKER, (marker, body: string) => replace(marker, body)),
      );
    }
  });

  it.each([
    ['one bracket and blanks', `[${' '.repeat(HOSTILE_CHARS - 1)}`],
    ['brackets only', '['.repeat(HOSTILE_CHARS)],
    ['bracket-blank pairs', '[ '.repeat(HOSTILE_CHARS / 2)],
    ['full-width brackets and blanks', `［【${'\u3000 '.repeat(HOSTILE_CHARS / 2)}`],
    ['a long unclosed body', `[${'a'.repeat(HOSTILE_CHARS - 1)}`],
  ])('reads %s (200,000 characters, no closing bracket) within the budget', (_name, text) => {
    expect(elapsedMs(() => findCitationMarkers(text))).toBeLessThan(BUDGET_MS);
  });

  it('normalises a hostile author draft within the budget', () => {
    const evidence = new Map([['922197023defa567', 'https://example.com/a']]);
    const markdown = `# T\n\nx [922197023defa567] [${' '.repeat(HOSTILE_CHARS)}`;
    let result: unknown;
    const ms = elapsedMs(() => {
      result = normalizeAuthorOutput({ markdown, citations: [] }, evidence);
    });

    expect(ms).toBeLessThan(BUDGET_MS);
    expect(result).toMatchObject({
      citations: [{ evidenceId: '922197023defa567', url: 'https://example.com/a' }],
    });
  });
});

describe('splitCitationIds matches the split regex it replaced', () => {
  const pieces = [
    ',',
    ';',
    '،',
    '؛',
    '，',
    '；',
    '、',
    ' ',
    '\n',
    '\t',
    '\u00A0',
    'a',
    'b1',
    '\u{1F600}',
  ];

  it('on 20,000 generated bodies', () => {
    for (const text of parityCases(42, pieces, 12, 20_000)) {
      expect(splitCitationIds(text), JSON.stringify(text)).toEqual(text.split(OLD_ID_SPLIT));
    }
  });

  it('splits 200,000 blanks with no separator within the budget', () => {
    const text = ' '.repeat(HOSTILE_CHARS);
    expect(elapsedMs(() => splitCitationIds(text))).toBeLessThan(BUDGET_MS);
    expect(splitCitationIds(text)).toEqual([text]);
  });
});

describe('canonicalCitationText trims the wrappers the regex trimmed', () => {
  const pieces = [
    '[',
    ']',
    '(',
    ')',
    '{',
    '}',
    '<',
    '>',
    '"',
    "'",
    '`',
    '“',
    '”',
    '‘',
    '’',
    '«',
    '»',
    '【',
    '】',
    ' ',
    '\n',
    '\u00A0',
    'a',
    '9f',
    '\u{1F600}',
    'http://x',
  ];
  // The steps before the trim are unchanged; with ASCII digits only they are what this applies.
  const oldCanonical = (raw: string): string =>
    raw
      .replaceAll(INVISIBLE_MARKS_PATTERN, '')
      .normalize('NFKC')
      .replaceAll(CJK_BRACKET_PATTERN, (char) => BRACKET_FOLD.get(char) ?? char)
      .replaceAll(OLD_ID_WRAPPER, '');

  it('on 20,000 generated ids', () => {
    for (const text of parityCases(9, pieces, 12, 20_000)) {
      expect(canonicalCitationText(text), JSON.stringify(text)).toBe(oldCanonical(text));
    }
  });

  it('trims a 200,000-character wrapper run that does not reach the end within the budget', () => {
    const text = `http://${' '.repeat(HOSTILE_CHARS)}x`;
    expect(elapsedMs(() => canonicalCitationText(text))).toBeLessThan(BUDGET_MS);
    expect(canonicalCitationText(text)).toBe(text);
  });
});

describe('normalizeEvidenceUrl trims trailing slashes as the regex did', () => {
  const isSlash = (character: string): boolean => character === '/';

  it('on generated paths', () => {
    for (const text of parityCases(5, ['/', '//', 'a', '%2F', '\u{1F600}', ' '], 10, 5_000)) {
      expect(trimEndWhere(text, isSlash)).toBe(text.replace(OLD_TRAILING_SLASHES, ''));
    }
    expect(normalizeEvidenceUrl('https://www.Example.com/a/b///?utm_source=x')).toBe(
      'example.com/a/b',
    );
  });

  it('reads a url with 200,000 slashes not at the end within the budget', () => {
    const url = `https://example.com${'/'.repeat(HOSTILE_CHARS)}a`;
    expect(elapsedMs(() => normalizeEvidenceUrl(url))).toBeLessThan(BUDGET_MS);
  });
});
