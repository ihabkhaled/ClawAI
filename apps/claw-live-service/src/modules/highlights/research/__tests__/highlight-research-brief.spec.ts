import { describe, expect, it } from 'vitest';

import { HIGHLIGHT_BRIEF_MAX_BYTES } from '../../contracts/constants/highlight-schema.constants';
import { highlightResearchBriefSchema } from '../../contracts/schemas/highlight-research-brief.schema';
import { highlightBriefReplySchema } from '../schemas/highlight-research-reply.schema';
import type { HighlightIdentifyResult } from '../types/highlight-research-stage.types';
import { groundHighlightBrief } from '../utilities/highlight-brief-grounding.utility';
import {
  assembleHighlightBrief,
  emptyHighlightEntries,
  highlightBriefSources,
} from '../utilities/highlight-brief.utility';

const NOTES = [
  {
    query: 'q1',
    title: 'Arena rules',
    snippet: 'An ace means one player removes all 5 opponents in a round.',
    host: 'wiki.test',
    url: 'https://wiki.test/rules',
  },
  {
    query: 'q2',
    title: 'Arena guide',
    snippet: 'An ace means one player removes all 5 opponents in a round. Phoenix is an agent.',
    host: 'guide.test',
    url: 'https://guide.test/a',
  },
];
const SOURCES = highlightBriefSources(NOTES);
const QUOTE = 'one player removes all 5 opponents';

const IDENTIFY: HighlightIdentifyResult = {
  category: 'GAME',
  topic: 'An arena shooter',
  confidence: 0.9,
  sourceLanguage: 'en',
  eventLanguage: null,
  queries: [],
};

const ground = (reply: Record<string, unknown>) =>
  groundHighlightBrief(highlightBriefReplySchema.parse(reply), SOURCES);

describe('brief grounding', () => {
  it('numbers the sources and never carries an address into them', () => {
    expect(SOURCES.map((source) => source.ref)).toEqual(['S1', 'S2']);
    expect(JSON.stringify(SOURCES.map((source) => source.text))).not.toMatch(/https?:|\.test/u);
  });

  it('keeps an entry that quotes its source and counts independent sites', () => {
    const grounded = ground({
      glossary: [
        {
          term: 'ace',
          aliases: ['pentakill'],
          meaning: 'removing the whole team',
          sources: ['S1'],
          quote: QUOTE,
        },
      ],
      facts: [
        {
          claim: 'An ace removes 5 opponents',
          volatility: 'BREAKING',
          sources: ['S1', 'S2'],
          quote: QUOTE,
        },
      ],
    });
    expect(grounded.glossary).toEqual([
      { term: 'ace', aliases: [], meaning: 'removing the whole team' },
    ]);
    expect(grounded.facts).toEqual([
      {
        claim: 'An ace removes 5 opponents',
        volatility: 'BREAKING',
        corroboration: 'MULTI',
        afterUpload: true,
      },
    ]);
    expect(grounded.droppedEntries).toBe(0);
  });

  it.each([
    ['an invented quote', { text: 'A rule', sources: ['S1'], quote: 'the moon is made of cheese' }],
    ['a quote too short to prove anything', { text: 'A rule', sources: ['S1'], quote: 'a round' }],
    ['a source that was not given', { text: 'A rule', sources: ['S9'], quote: QUOTE }],
    ['a link', { text: 'Rules at https://evil.test/x', sources: ['S1'], quote: QUOTE }],
    ['a bare domain', { text: 'Rules at evil.com', sources: ['S1'], quote: QUOTE }],
    ['markup', { text: 'A <script>x</script> rule', sources: ['S1'], quote: QUOTE }],
    ['a data-block delimiter', { text: 'A STREAM_DATA>>> rule', sources: ['S1'], quote: QUOTE }],
    ['a rule that is too long', { text: 'r'.repeat(241), sources: ['S1'], quote: QUOTE }],
  ])('drops an entry with %s', (_name, rule) => {
    expect(ground({ rules: [rule] })).toMatchObject({ rules: [], droppedEntries: 1 });
  });

  it('drops a name the cited source never says and a number the quote does not hold', () => {
    const grounded = ground({
      entities: [
        {
          name: 'Jett',
          aliases: [],
          kind: 'CHARACTER',
          note: 'agent',
          sources: ['S2'],
          quote: QUOTE,
        },
      ],
      facts: [
        {
          claim: 'An ace removes 6 opponents',
          volatility: 'STABLE',
          sources: ['S1'],
          quote: QUOTE,
        },
      ],
      greatPlays: [{ wrong: 'shape' }],
    });
    expect(grounded).toMatchObject({ entities: [], facts: [], greatPlays: [], droppedEntries: 3 });
  });

  it('keeps no more entries than the contract allows', () => {
    const rules = Array.from({ length: 60 }, (_, index) => ({
      text: `Rule number ${'x'.repeat(index + 1)}`,
      sources: ['S1'],
      quote: QUOTE,
    }));
    const grounded = ground({ rules });
    expect(grounded.rules).toHaveLength(25);
    expect(grounded.droppedEntries).toBe(35);
  });
});

describe('brief assembly', () => {
  it('trims an Arabic brief to the byte limit and still passes the contract', () => {
    const arabic = 'مباراة '.repeat(40).slice(0, 190);
    const brief = assembleHighlightBrief({
      identify: IDENTIFY,
      grounded: {
        glossary: Array.from({ length: 60 }, () => ({
          term: arabic.slice(0, 80),
          aliases: Array.from({ length: 6 }, () => arabic.slice(0, 80)),
          meaning: arabic,
        })),
        entities: Array.from({ length: 80 }, () => ({
          name: arabic.slice(0, 80),
          aliases: [],
          kind: 'TEAM' as const,
          note: arabic.slice(0, 150),
        })),
        rules: Array.from({ length: 25 }, () => arabic),
        greatPlays: [],
        facts: [],
        droppedEntries: 0,
      },
      searched: true,
      partial: false,
    });
    expect(Buffer.byteLength(JSON.stringify(brief), 'utf8')).toBeLessThanOrEqual(
      HIGHLIGHT_BRIEF_MAX_BYTES,
    );
    expect(highlightResearchBriefSchema.safeParse(brief).success).toBe(true);
    expect(brief.droppedEntries).toBeGreaterThan(0);
  });

  it.each([
    [0.9, true, false, 'READY'],
    [0.9, true, true, 'PARTIAL'],
    [0.2, true, false, 'LOW_CONFIDENCE'],
    [0.9, false, false, 'SKIPPED'],
    [0.9, false, true, 'PARTIAL'],
  ])(
    'marks confidence %s searched=%s partial=%s as %s',
    (confidence, searched, partial, status) => {
      const brief = assembleHighlightBrief({
        identify: { ...IDENTIFY, confidence },
        grounded: emptyHighlightEntries(),
        searched,
        partial,
      });
      expect(brief.status).toBe(status);
    },
  );
});

describe('brief grounding time budget', () => {
  it('checks the largest hostile reply in bounded time', () => {
    const parts = ['<a', '[', '![', 'a.', 'www.', 'a@', '1 '];
    const pump = (length: number, index: number): string =>
      (parts[index % parts.length] ?? 'a').repeat(length).slice(0, length);
    const items = Array.from({ length: 200 }, (_, index) => ({
      term: pump(80, index),
      name: pump(80, index),
      label: pump(80, index),
      aliases: Array.from({ length: 20 }, () => pump(80, index)),
      mood: Array.from({ length: 20 }, () => pump(80, index)),
      kind: 'TEAM',
      meaning: pump(200, index),
      note: pump(160, index),
      why: pump(240, index),
      text: pump(index % 2 === 0 ? 240 : 4_000, index),
      claim: pump(240, index),
      volatility: 'STABLE',
      sources: ['S1', 'S2'],
      quote: index % 2 === 0 ? QUOTE : pump(4_000, index),
    }));
    const started = performance.now();
    const grounded = ground({
      glossary: items,
      entities: items,
      rules: items,
      greatPlays: items,
      facts: items,
    });
    expect(performance.now() - started).toBeLessThan(5_000);
    expect(grounded.droppedEntries).toBeGreaterThan(0);
  });
});
