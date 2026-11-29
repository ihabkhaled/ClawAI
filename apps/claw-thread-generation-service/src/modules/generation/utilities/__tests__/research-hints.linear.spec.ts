import { extractRepositories, extractSourceHints } from '../research-hints.utility';
import { buildResearchQueries } from '../research-query.utility';
import { findQuotedRuns } from '../quoted-run-scan.utility';
import { elapsedMs, parityCases } from './linear-text.fixtures';

// The two regexes these scans replaced (2026-11-29). Both are run on the topic box, which takes
// up to 1,000,000 characters, and both cost the square of a hostile run. On short texts they are
// fast, so they serve as the reference here.
const OLD_QUOTED_RUN = /["“„«「『]([^"“”»」』\n]+)["”»」』]/gu;
const OLD_REPOSITORY =
  /(?:\brepo(?:sitory)?|\bgithub|مستودع|リポジトリ|\bRepository)\s*:?\s+([\w.-]{1,39}\/[\w.-]{1,100})/giu;

const BUDGET_MS = 500;
const HOSTILE_CHARS = 200_000;

const QUOTE_PIECES = [
  '"',
  '“',
  '”',
  '„',
  '«',
  '»',
  '「',
  '」',
  '『',
  '』',
  '\n',
  ' ',
  'a',
  'Title of a work',
  '\u{1F600}',
  '\uD83D',
];

const REPOSITORY_PIECES = [
  'repo',
  'repository',
  'Repository',
  'REPO',
  'github',
  'GitHub',
  'مستودع',
  'リポジトリ',
  ' ',
  '  ',
  '\n',
  '\t',
  ' ',
  ':',
  ' : ',
  'owner/name',
  'a/b.c',
  'x',
  '/',
  '-',
  '.',
  'ſ',
  'K',
];

describe('findQuotedRuns matches the quoted-title regex it replaced', () => {
  it('on 40,000 generated texts', () => {
    let withRuns = 0;
    for (const text of parityCases(61, QUOTE_PIECES, 14, 40_000)) {
      const old = [...text.matchAll(OLD_QUOTED_RUN)].map((match) => match[1] ?? '');
      expect(findQuotedRuns(text), JSON.stringify(text)).toEqual(old);
      if (old.length > 0) withRuns += 1;
    }
    // The generator must reach the match branch often, or the parity proves nothing.
    expect(withRuns).toBeGreaterThan(5_000);
  });

  it('keeps the documented cases', () => {
    expect(findQuotedRuns('See “Attention Is All You Need” and «Un titre» too.')).toEqual([
      'Attention Is All You Need',
      'Un titre',
    ]);
    expect(findQuotedRuns('“unclosed title\nsecond “closed one”')).toEqual(['closed one']);
    expect(findQuotedRuns('„„„ „title” ””')).toEqual(['„„ „title']);
  });

  it.each([
    ['low double quotes', '„'.repeat(HOSTILE_CHARS)],
    ['guillemets', '«'.repeat(HOSTILE_CHARS)],
    ['corner brackets', '「'.repeat(HOSTILE_CHARS)],
    ['opening quotes and letters', '「a'.repeat(HOSTILE_CHARS / 2)],
    ['one opening quote and a long body', `„${'a'.repeat(HOSTILE_CHARS)}`],
  ])('reads %s (200,000 characters, never closed) within the budget', (_name, text) => {
    expect(elapsedMs(() => findQuotedRuns(text))).toBeLessThan(BUDGET_MS);
    expect(findQuotedRuns(text)).toEqual([]);
  });

  it('finds a title after a long run of opening quotes', () => {
    expect(findQuotedRuns(`${'„'.repeat(HOSTILE_CHARS)}x” end`)).toEqual([
      `${'„'.repeat(HOSTILE_CHARS - 1)}x`,
    ]);
  });
});

describe('the repository pattern keeps its matches and reads long blanks once', () => {
  it('on 40,000 generated texts', () => {
    let withMatches = 0;
    for (const text of parityCases(67, REPOSITORY_PIECES, 10, 40_000)) {
      const old = [...text.matchAll(OLD_REPOSITORY)].map((match) => match[1] ?? '');
      const found = [...extractRepositories(text)];
      // extractRepositories also reads github.com urls and drops a ".git" tail; compare through the
      // reference regex alone by rebuilding what it adds for these pieces (no urls are generated).
      const expected = [
        ...new Set(
          old.flatMap((pair) => {
            const [owner = '', repo = ''] = pair.split('/');
            const bare = repo.endsWith('.git') ? repo.slice(0, -'.git'.length) : repo;
            let end = bare.length;
            while (end > 0 && '.-'.includes(bare.charAt(end - 1))) end -= 1;
            const name = bare.slice(0, end);
            return owner.length > 0 && name.length > 0 ? [`${owner}/${name}`] : [];
          }),
        ),
      ];
      expect(found, JSON.stringify(text)).toEqual(expected);
      if (old.length > 0) withMatches += 1;
    }
    expect(withMatches).toBeGreaterThan(1_000);
  });

  it('keeps the documented cases', () => {
    expect(extractRepositories('the repository: owner/name is open')).toEqual(['owner/name']);
    expect(extractRepositories('GitHub  a/b.c.')).toEqual(['a/b.c']);
    expect(extractRepositories('repo x/y')).toEqual(['x/y']);
    expect(extractRepositories('repo : x/y')).toEqual(['x/y']);
  });

  it.each([
    ['blanks after the word', `repo${' '.repeat(HOSTILE_CHARS)}x`],
    ['blank-colon runs', `repo${' :'.repeat(HOSTILE_CHARS / 2)}x`],
    ['the word again and again', 'repo '.repeat(HOSTILE_CHARS / 5)],
    ['line breaks after the word', `github${'\n'.repeat(HOSTILE_CHARS)}`],
  ])('reads %s (200,000 characters) within the budget', (_name, text) => {
    expect(elapsedMs(() => extractRepositories(text))).toBeLessThan(BUDGET_MS);
  });
});

describe('the research queries of a hostile topic', () => {
  it.each([
    ['low double quotes', '„'.repeat(HOSTILE_CHARS)],
    ['blanks after repo', `repo${' '.repeat(HOSTILE_CHARS)}x`],
    ['quoted titles that never close', '“'.repeat(HOSTILE_CHARS / 2)],
  ])('are built from 200,000 characters of %s within the budget', (_name, topic) => {
    expect(elapsedMs(() => buildResearchQueries(topic))).toBeLessThan(BUDGET_MS);
    expect(elapsedMs(() => extractSourceHints(topic))).toBeLessThan(BUDGET_MS);
  });
});
