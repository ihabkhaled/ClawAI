import { performance } from 'node:perf_hooks';

import { describe, expect, it } from 'vitest';

import { highlightPolicySchema } from '../../policy/schemas/highlight-policy.schema';
import { isStalePartialName } from '../../retention/utilities/highlight-partial.utility';
import { HIGHLIGHT_IDEMPOTENCY_KEY_PATTERN } from '../constants/highlight-job.constants';
import { highlightUpdateClipBodySchema } from '../dto/highlight-clip.dto';
import { highlightCreateJobBodySchema } from '../dto/highlight-job.dto';
import { highlightStoredExplanationSchema } from '../../contracts/schemas/highlight-clip-explanation.schema';
import type { HighlightClipRow } from '../types/highlight-clip-records.types';
import { toHighlightClipView } from '../utilities/highlight-clip-view.utility';
import { decodeHighlightCursor } from '../utilities/highlight-cursor.utility';
import { safeHighlightLink } from '../utilities/highlight-job-view.utility';
import {
  cleanHighlightLine,
  highlightLocaleFromHeader,
  validHighlightDescription,
  validHighlightTags,
  validHighlightTitle,
} from '../utilities/highlight-text.utility';
import { seededPolicy } from './fixtures/highlight-world.fixture';

// Every reader of text a user, a model or the web chose. Each must stay linear: a quadratic scan
// takes seconds on these inputs and would block the event loop.

const SIZE = 1_000_000;
const BUDGET_MS = 750;

const PUMPS: [string, string][] = [
  '<a',
  '[',
  '![',
  '](',
  'a@',
  'http://',
  ',',
  ' ',
  '.part-',
  '1.',
].map((unit) => [unit, unit.repeat(Math.ceil(SIZE / unit.length))]);

function clipRow(text: string): HighlightClipRow {
  return {
    id: 'c',
    jobId: 'j',
    rank: 1,
    status: 'READY',
    category: 'CLUTCH',
    language: 'en',
    explanation: {
      reason: text,
      evidence: [],
      proposedBy: 1,
      jurorCount: 3,
      agreement: null,
      boundary: null,
      verification: null,
      flags: [],
    },
    renditions: [],
    edits: [],
    candidate: {
      finalScore: 1,
      votes: [{ modelPosition: 0, score: 5, category: null, comment: text }],
    },
    job: { clipsExpireAt: null, models: [{ position: 0, provider: 'p', model: 'm' }] },
  } as unknown as HighlightClipRow;
}

const READERS: [string, (text: string) => unknown][] = [
  ['clip title', validHighlightTitle],
  ['clip description', validHighlightDescription],
  ['clip tags', validHighlightTags],
  ['user note and source title', (text) => cleanHighlightLine(text, 500)],
  ['accept-language', highlightLocaleFromHeader],
  ['cursor', decodeHighlightCursor],
  ['research link', safeHighlightLink],
  ['idempotency key', (text) => HIGHLIGHT_IDEMPOTENCY_KEY_PATTERN.test(text)],
  ['partial file name', (text) => isStalePartialName(text, 3)],
  ['stored explanation', (text) => highlightStoredExplanationSchema.safeParse({ reason: text })],
  ['clip view of model text', (text) => toHighlightClipView(clipRow(text), [])],
  [
    'edit body',
    (text) => highlightUpdateClipBodySchema.safeParse({ copyVersion: 1, description: text }),
  ],
  [
    'create body',
    (text) =>
      highlightCreateJobBodySchema.safeParse({ probeToken: text, settings: { userNote: text } }),
  ],
  [
    'policy body',
    (text) =>
      highlightPolicySchema.safeParse({
        ...seededPolicy(),
        plans: { [text]: seededPolicy().defaultPlan },
        platformModelChains: {
          vision: [{ connector: text, model: text, style: 'OLLAMA' }],
          text: [],
        },
      }),
  ],
];

describe('hostile text stays within the time budget', () => {
  it.each(READERS)('%s', (_name, read) => {
    for (const [unit, text] of PUMPS) {
      const started = performance.now();
      read(text);
      expect([unit, performance.now() - started < BUDGET_MS]).toEqual([unit, true]);
    }
  });
});

describe('clip text rules', () => {
  it('keeps a title to 100 code points and one line without angle brackets', () => {
    expect(validHighlightTitle(`  ${'😀'.repeat(100)}  `)).toBe('😀'.repeat(100));
    expect(validHighlightTitle('a'.repeat(101))).toBeNull();
    for (const bad of ['', '   ', 'a\nb', 'a\tb', '<b>', 'a\u2028b']) {
      expect(validHighlightTitle(bad)).toBeNull();
    }
  });

  it('counts a description in UTF-8 bytes and keeps its new lines', () => {
    expect(validHighlightDescription('line one\r\nline two')).toBe('line one\nline two');
    expect(validHighlightDescription('م'.repeat(2500))).toHaveLength(2500);
    expect(validHighlightDescription('م'.repeat(2501))).toBeNull();
    expect(validHighlightDescription('bad\u0000byte')).toBeNull();
    expect(validHighlightDescription('https://my.example is allowed')).not.toBeNull();
  });

  it('makes one comma-separated string of at most 500 characters', () => {
    expect(validHighlightTags(' ace , clutch,, Ace ,\nwin ')).toBe('ace,clutch,win');
    expect(validHighlightTags('')).toBe('');
    expect(validHighlightTags('<x>')).toBeNull();
    expect(
      validHighlightTags(Array.from({ length: 80 }, (_v, i) => `tag-${String(i)}`).join()),
    ).toBe(null);
  });

  it('only lets a plain web link out', () => {
    expect(safeHighlightLink('https://news.example/a')).toBe('https://news.example/a');
    for (const bad of [
      'javascript:alert(1)',
      'data:text/html,x',
      'file:///etc/passwd',
      'https://user:secret@news.example/',
      'not a url',
      null,
    ]) {
      expect(safeHighlightLink(bad)).toBeNull();
    }
  });

  it('strips links and markup from a judge comment and drops an unsafe explanation', () => {
    const view = toHighlightClipView(clipRow('good <b>play</b> https://evil.example'), []);
    expect(view.explanation).toBeNull();
    const clean = clipRow('a clean reason');
    const [vote] = toHighlightClipView(clean, []).explanation?.votes ?? [];
    expect(vote?.comment).toBe('a clean reason');
  });

  it('reads only its own cursors', () => {
    const valid = Buffer.from('1764417600000.job1').toString('base64url');
    expect(decodeHighlightCursor(valid)).toEqual({
      createdAt: new Date(1_764_417_600_000),
      id: 'job1',
    });
    for (const bad of ['', 'abc', Buffer.from('1.a/b').toString('base64url'), 'x'.repeat(201)]) {
      expect(decodeHighlightCursor(bad)).toBeNull();
    }
  });
});
