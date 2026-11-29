import { STEP_REDACTED_MARK, STEP_SECRET_PATTERNS } from '../../constants/step-recorder.constants';
import { buildEvidenceGapQuery } from '../evidence-gap-query.utility';
import { redactSensitiveText, toExcerpt } from '../redact-excerpt.utility';
import { redactKeyedSecrets } from '../redact-keyed-secrets.utility';
import { stripUrlQueries } from '../strip-url-queries.utility';
import { elapsedMs, parityCases } from './linear-text.fixtures';

// The two regexes these scans replaced (2026-11-29), kept here as the reference on short texts.
const OLD_KEYED_SECRET =
  /["']?\b[\w-]*(?:api[_-]?key|token|secret|password)\b["']?\s*[:=]\s*(?:"(?:[^"\\]|\\.)*"|'[^']*'|\S+)/giu;
const OLD_URL_QUERY = /(https?:\/\/[^\s"'<>?#]+)\?[^\s"'<>#]*/gu;

const BUDGET_MS = 500;
const HOSTILE_CHARS = 200_000;

function oldRedact(raw: string): string {
  let text = raw.replaceAll(OLD_URL_QUERY, '$1');
  for (const pattern of STEP_SECRET_PATTERNS) text = text.replace(pattern, STEP_REDACTED_MARK);
  return text.replaceAll(OLD_KEYED_SECRET, STEP_REDACTED_MARK);
}

const SECRET_PIECES = [
  'token',
  'Token',
  'TOKEN',
  'api_key',
  'apikey',
  'api-key',
  'API_KEY',
  'apiKey',
  'secret',
  'password',
  'passwd',
  'to\u212Aen',
  '\u017Fecret',
  'my',
  'x',
  '-',
  '_',
  ' ',
  '  ',
  '\n',
  '\t',
  '\u00A0',
  ':',
  '=',
  '"',
  "'",
  '\\',
  '\\"',
  '\\\n',
  'v',
  '1',
  '.',
  '{',
  '}',
  '\u2028',
  '\u{1F600}',
  'sk-abcdefghijklmnopqrstuv',
  '="v w"',
  ": 'v w'",
  '"token"',
  "'secret'",
];

const URL_PIECES = [
  'http://',
  'https://',
  'http:/',
  'http',
  'HTTP://',
  'ttp://',
  'a',
  'b.c',
  '/',
  '?',
  '??',
  '#',
  '"',
  "'",
  '<',
  '>',
  ' ',
  '\n',
  '=',
  '&',
  '\u{1F600}',
];

describe('redactKeyedSecrets matches the key = value regex it replaced', () => {
  it('on 40,000 generated texts', () => {
    for (const text of parityCases(11, SECRET_PIECES, 10, 40_000)) {
      expect(redactKeyedSecrets(text, STEP_REDACTED_MARK), JSON.stringify(text)).toBe(
        text.replaceAll(OLD_KEYED_SECRET, STEP_REDACTED_MARK),
      );
    }
  });

  it('keeps the documented cases', () => {
    expect(redactKeyedSecrets('{"password": "hunter 2", "ok": "kept"}', '#')).toBe(
      '{#, "ok": "kept"}',
    );
    expect(redactKeyedSecrets("say 'token': 't0k' now", '#')).toBe('say # now');
    expect(redactKeyedSecrets('The model ran out of token budget', '#')).toBe(
      'The model ran out of token budget',
    );
  });

  it('redacts 200,000 characters of word-and-hyphen runs within the budget', () => {
    const text = 'a-'.repeat(HOSTILE_CHARS / 2);
    expect(elapsedMs(() => redactKeyedSecrets(text, STEP_REDACTED_MARK))).toBeLessThan(BUDGET_MS);
  });

  it('reads unclosed quoted values and long blank runs within the budget', () => {
    const quoted = `token="${'a\\"'.repeat(HOSTILE_CHARS / 3)}`;
    const blanks = `token${' '.repeat(HOSTILE_CHARS)}x`;
    expect(elapsedMs(() => redactKeyedSecrets(quoted, STEP_REDACTED_MARK))).toBeLessThan(BUDGET_MS);
    expect(elapsedMs(() => redactKeyedSecrets(blanks, STEP_REDACTED_MARK))).toBeLessThan(BUDGET_MS);
  });
});

describe('stripUrlQueries matches the url query regex it replaced', () => {
  it('on 30,000 generated texts', () => {
    for (const text of parityCases(13, URL_PIECES, 10, 30_000)) {
      expect(stripUrlQueries(text), JSON.stringify(text)).toBe(
        text.replaceAll(OLD_URL_QUERY, '$1'),
      );
    }
  });

  it('reads 200,000 characters of http:// with no query within the budget', () => {
    const text = `<${'http://'.repeat(HOSTILE_CHARS / 7)}`;
    expect(elapsedMs(() => stripUrlQueries(text))).toBeLessThan(BUDGET_MS);
  });
});

describe('redactSensitiveText and toExcerpt', () => {
  it('give the old redaction on generated mixed texts', () => {
    for (const text of parityCases(17, [...SECRET_PIECES, ...URL_PIECES], 10, 20_000)) {
      expect(redactSensitiveText(text), JSON.stringify(text)).toBe(oldRedact(text));
    }
  });

  it('bound a 200,000-character hostile model reply within the budget', () => {
    const reply = `${'a-'.repeat(HOSTILE_CHARS / 4)}<${'http://'.repeat(HOSTILE_CHARS / 14)}`;
    let excerpt: string | null = null;
    expect(elapsedMs(() => (excerpt = toExcerpt(reply)))).toBeLessThan(BUDGET_MS);
    expect(excerpt).toHaveLength(600);
  });

  it('builds an evidence-gap query from a hostile topic within the budget', () => {
    const topic = 'token-'.repeat(HOSTILE_CHARS / 6);
    expect(elapsedMs(() => buildEvidenceGapQuery(topic, ['needs a source']))).toBeLessThan(
      BUDGET_MS,
    );
  });
});
