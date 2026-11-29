import { Locale } from '@claw/shared-types';

import { hasLimitationsSection } from '../accepted-gaps.utility';
import { parseHeadingLine } from '../format-markdown-scan.utility';
import { elapsedMs, parityCases } from './linear-text.fixtures';

// The regex `limitationsSections` used until 2026-11-29. The lazy title and the two blank runs
// after it overlap, so a model's heading line with a long blank run cost the cube of its length
// (5.3 s at 4,000 blanks). On short lines it is fast, so it serves as the reference here.
const OLD_HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/u;

const BUDGET_MS = 500;
const HOSTILE_CHARS = 200_000;

const HEADING_PIECES = [
  '#',
  '##',
  '#######',
  ' ',
  '  ',
  '\t',
  ' ',
  '　',
  ' ',
  ' ',
  '\r',
  '\n',
  '﻿',
  'a',
  'Limitations',
  '\u{1F600}',
  '\uD83D',
  '\uDE00',
];

function oldHeading(line: string): { level: number; text: string } | null {
  const match = OLD_HEADING.exec(line);
  return match ? { level: (match[1] ?? '').length, text: match[2] ?? '' } : null;
}

describe('a heading line of a model draft is read as the old regex read it', () => {
  it('on 40,000 generated lines and every pair of pieces', () => {
    for (const line of parityCases(20261129, HEADING_PIECES, 10, 40_000)) {
      expect(parseHeadingLine(line), JSON.stringify(line)).toEqual(oldHeading(line));
    }
  });

  it.each([
    ['blanks after the title', `# a${' '.repeat(HOSTILE_CHARS)}x`],
    ['only blanks after the marks', `# ${' '.repeat(HOSTILE_CHARS)}x`],
    ['tabs and no-break spaces', `## a${'\t '.repeat(HOSTILE_CHARS / 2)}x`],
    ['blank and hash pairs', `# a${' #'.repeat(HOSTILE_CHARS / 2)}x`],
    ['blanks to the end of the line', `# a${' '.repeat(HOSTILE_CHARS)}`],
    ['marks without a title', `#${' '.repeat(HOSTILE_CHARS)}`],
  ])('reads %s (200,000 characters) within the budget', (_name, line) => {
    expect(elapsedMs(() => parseHeadingLine(line))).toBeLessThan(BUDGET_MS);
  });

  it('checks a hostile draft for its limitations section within the budget', () => {
    const markdown = `## Limitations\n- The sources are thin.\n\n# a${' '.repeat(HOSTILE_CHARS)}x\n- more`;
    let found = false;
    const ms = elapsedMs(() => {
      found = hasLimitationsSection(markdown, ['sources are thin'], Locale.EN);
    });

    expect(ms).toBeLessThan(BUDGET_MS);
    expect(found).toBe(true);
  });
});
