import { Locale } from '@claw/shared-types';

import { authorDraftSchema } from '../../types/generation-pipeline.types';
import { validateFormatted } from '../format-guard.utility';
import { escapeFormatReply } from '../format-reply.utility';
import { parseModelJson } from '../parse-model-json.utility';
import { stripCodeFence } from '../strip-code-fence.utility';
import { trimEndWhere } from '../trim-characters.utility';
import { elapsedMs, parityCases } from './linear-text.fixtures';

// The regexes these scans replaced (2026-11-29), kept as the reference on short texts.
const OLD_JSON_FENCE = /^\s*```(?:json)?\s*\n([\s\S]*?)\n?```\s*$/iu;
const OLD_MARKDOWN_FENCE = /^\s*```(?:markdown|md)?\s*\n([\s\S]*?)\n?```\s*$/iu;
const OLD_NUMBER_PUNCTUATION = /[.,]+$/u;

const BUDGET_MS = 500;
const HOSTILE_CHARS = 200_000;

const FENCE_PIECES = [
  '```',
  '`',
  '``',
  'json',
  'JSON',
  'j\u017Fon',
  'markdown',
  'MarkDown',
  'mar\u212Adown',
  'md',
  'MD',
  '\n',
  '\n\n',
  ' ',
  '\r\n',
  '\t',
  '\u00A0',
  '{',
  '}',
  'a',
  '"x"',
];

describe('the whole-reply fence scan matches the fence regexes it replaced', () => {
  it('stripCodeFence on 40,000 generated replies', () => {
    for (const text of parityCases(23, FENCE_PIECES, 10, 40_000)) {
      expect(stripCodeFence(text), JSON.stringify(text)).toBe(
        OLD_JSON_FENCE.exec(text)?.[1] ?? text,
      );
    }
  });

  it('escapeFormatReply on 40,000 generated replies', () => {
    for (const text of parityCases(29, FENCE_PIECES, 10, 40_000)) {
      expect(escapeFormatReply(text), JSON.stringify(text)).toBe(
        (OLD_MARKDOWN_FENCE.exec(text)?.[1] ?? text).trim(),
      );
    }
  });

  it('keeps the documented cases', () => {
    expect(stripCodeFence('```json\n{"a":1}\n```')).toBe('{"a":1}');
    expect(stripCodeFence('```\n```')).toBe('');
    expect(escapeFormatReply('```markdown\n# Title\n\nBody\n```\n')).toBe('# Title\n\nBody');
    expect(escapeFormatReply('```md\n\n\n# T\n\n```')).toBe('# T');
  });

  it.each([
    ['an opening fence and line breaks', `\`\`\`${'\n'.repeat(HOSTILE_CHARS)}`],
    ['an opening fence and blanks', `\`\`\`json${' \n'.repeat(HOSTILE_CHARS / 2)}x`],
    ['many fences', '```\n'.repeat(HOSTILE_CHARS / 4)],
  ])('reads %s (200,000 characters, never closed) within the budget', (_name, text) => {
    expect(elapsedMs(() => stripCodeFence(text))).toBeLessThan(BUDGET_MS);
    expect(elapsedMs(() => escapeFormatReply(text))).toBeLessThan(BUDGET_MS);
  });

  it('parses a hostile role reply within the budget', () => {
    const reply = `\`\`\`json\n${'\n'.repeat(HOSTILE_CHARS)}`;
    expect(elapsedMs(() => parseModelJson(reply, authorDraftSchema))).toBeLessThan(BUDGET_MS);
  });
});

describe('number tokens lose their trailing dots and commas as the regex removed them', () => {
  const isNumberPunctuation = (character: string): boolean =>
    character === '.' || character === ',';

  it('on generated tokens', () => {
    for (const text of parityCases(31, ['1', '.', ',', '..', '9', 'a'], 12, 10_000)) {
      expect(trimEndWhere(text, isNumberPunctuation)).toBe(
        text.replace(OLD_NUMBER_PUNCTUATION, ''),
      );
    }
  });

  it('checks a draft holding a 200,000-character number within the budget', () => {
    const number = `1${'.'.repeat(HOSTILE_CHARS)}1`;
    const before = `# Title\n\nThe figure ${number} matters.`;
    let violation: string | null = 'unset';
    const ms = elapsedMs(() => {
      violation = validateFormatted({
        before,
        after: before,
        evidenceIds: [],
        citationUrls: [],
        locale: Locale.EN,
      });
    });

    expect(ms).toBeLessThan(BUDGET_MS);
    expect(violation).toBeNull();
  });
});
