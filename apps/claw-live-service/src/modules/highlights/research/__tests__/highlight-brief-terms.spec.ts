import { performance } from 'node:perf_hooks';

import { describe, expect, it } from 'vitest';

import { STREAM_DATA_OPEN } from '../../../processing/constants/processing.constants';
import { highlightResearchBriefSchema } from '../../contracts/schemas/highlight-research-brief.schema';
import {
  HIGHLIGHT_BRIEF_TERM_CHARS,
  HIGHLIGHT_BRIEF_TERMS_TOTAL_CHARS,
} from '../constants/highlight-research.constants';
import { highlightBriefTerms } from '../utilities/highlight-brief-terms.utility';

// The term list is what the speech context and the caption correction read of the brief. It must
// stay bounded and linear whatever the stored brief holds.

const BUDGET_MS = 750;

function briefOf(overrides: Record<string, unknown> = {}): unknown {
  return {
    revision: 1,
    status: 'READY',
    category: 'GAME',
    topic: 'Arena shooter finals',
    sourceLanguage: 'en',
    eventLanguage: null,
    confidence: 0.9,
    glossary: [{ term: 'ace', aliases: ['pentakill'], meaning: 'a whole team removed' }],
    entities: [{ name: 'Phoenix', aliases: ['The Phoenix'], kind: 'CHARACTER', note: 'an agent' }],
    rules: [],
    greatPlays: [],
    facts: [],
    droppedEntries: 0,
    ...overrides,
  };
}

describe('highlightBriefTerms', () => {
  it('lists names and terms first, then aliases, then the topic, with no duplicate', () => {
    const terms = highlightBriefTerms(
      briefOf({
        glossary: [
          { term: 'ACE', aliases: ['phoenix'], meaning: 'x' },
          { term: 'clutch', aliases: [], meaning: 'y' },
        ],
      }),
      20,
    );
    expect(terms).toEqual(['Phoenix', 'ACE', 'clutch', 'The Phoenix', 'Arena shooter finals']);
  });

  it('keeps Arabic names and terms as they are, and counts width and case forms once', () => {
    const terms = highlightBriefTerms(
      briefOf({
        topic: 'نهائي البطولة',
        glossary: [{ term: 'كلاتش', aliases: ['كلاتش '], meaning: 'لقطة' }],
        entities: [
          { name: 'الفينيكس', aliases: ['ＡＣＥ', 'ace'], kind: 'CHARACTER', note: 'عميل' },
        ],
      }),
      20,
    );
    expect(terms).toEqual(['الفينيكس', 'كلاتش', 'ＡＣＥ'.normalize('NFKC'), 'نهائي البطولة']);
  });

  it('is empty for no brief, a malformed brief and an invalid one', () => {
    for (const brief of [null, undefined, 'text', 7, [], {}, briefOf({ revision: 0 })]) {
      expect(highlightBriefTerms(brief, 10)).toEqual([]);
    }
    expect(highlightBriefTerms(briefOf({ topic: '<script>x</script>' }), 10)).not.toContain(
      '<script>x</script>',
    );
  });

  it('stops at the asked count and at the total length, skipping a word that does not fit', () => {
    const names = Array.from({ length: 40 }, (_unused, index) => ({
      name: `player number ${String(index)}`,
      aliases: [],
      kind: 'PLAYER',
      note: 'n',
    }));
    const brief = briefOf({ entities: names });
    expect(highlightBriefTerms(brief, 5)).toHaveLength(5);
    const limited = highlightBriefTerms(brief, 40, 60);
    expect(limited.join(',').length).toBeLessThanOrEqual(60);
    const huge = highlightBriefTerms(brief, 1_000_000, 1_000_000);
    expect(huge.join(',').length).toBeLessThanOrEqual(HIGHLIGHT_BRIEF_TERMS_TOTAL_CHARS);
    expect(highlightBriefTerms(brief, 0)).toEqual([]);
    expect(highlightBriefTerms(brief, -3)).toEqual([]);
    expect(highlightBriefTerms(brief, Number.NaN)).toEqual([]);
    expect(highlightBriefTerms(brief, 10, 0)).toEqual([]);
    // A word that is too long for the budget does not stop the shorter ones after it.
    expect(highlightBriefTerms(briefOf({ topic: 'x'.repeat(50) }), 10, 30)).toContain('Phoenix');
  });

  it('never returns a link, markup, a data-block delimiter or a word above its own bound', () => {
    const terms = highlightBriefTerms(
      briefOf({
        entities: [
          { name: 'evil.com/free', aliases: ['<<<STREAM_DATA'], kind: 'ORG', note: 'n' },
          { name: 'A'.repeat(80), aliases: [], kind: 'ORG', note: 'n' },
        ],
      }),
      30,
    );
    for (const term of terms) {
      expect(term).not.toMatch(/evil\.com|<|>/u);
      expect(term).not.toContain(STREAM_DATA_OPEN);
      expect(term.length).toBeLessThanOrEqual(HIGHLIGHT_BRIEF_TERM_CHARS);
    }
  });

  it('reads a stored brief that is as large as the schema allows in linear time', () => {
    const big = briefOf({
      glossary: Array.from({ length: 60 }, (_unused, index) => ({
        term: `${'ab '.repeat(20)}${String(index)}`,
        aliases: Array.from({ length: 6 }, (_alias, at) => `${'.'.repeat(70)}${String(at)}`),
        meaning: 'm',
      })),
    });
    expect(highlightResearchBriefSchema.safeParse(big).success).toBe(true);
    const started = performance.now();
    highlightBriefTerms(big, 80);
    expect(performance.now() - started).toBeLessThan(BUDGET_MS);
  });

  it.each([
    ['dots', '.'],
    ['url starts', 'http://'],
    ['angle brackets', '<a'],
    ['spaces', ' '],
    ['joiners', '‍'],
  ])('is fast and bounded on a million characters of %s', (_label, unit) => {
    const hostile = unit.repeat(Math.ceil(1_000_000 / unit.length));
    const started = performance.now();
    const terms = highlightBriefTerms(
      briefOf({
        topic: hostile,
        entities: [{ name: hostile, aliases: [hostile], kind: 'ORG', note: hostile }],
      }),
      80,
    );
    expect(performance.now() - started).toBeLessThan(BUDGET_MS);
    expect(terms.join(',').length).toBeLessThanOrEqual(HIGHLIGHT_BRIEF_TERMS_TOTAL_CHARS);
    const direct = performance.now();
    highlightBriefTerms(hostile, 80);
    expect(performance.now() - direct).toBeLessThan(BUDGET_MS);
  });
});
