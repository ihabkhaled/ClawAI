// Time budgets for every reader of untrusted text in selection and copy (rules/08 item 7). The
// pumps are the shapes that made earlier scans quadratic: no closer, long dot and bracket runs,
// half links. A scan that blocks the event loop here would also block every other job.
import { HighlightCategory, Locale } from '@claw/shared-types';

import { highlightCopyEnvelopeSchema } from '../../copy/schemas/highlight-copy.schema';
import { buildHighlightCopyPrompt } from '../../copy/utilities/highlight-copy-prompt.utility';
import { highlightCopyReplySchema } from '../../copy/utilities/highlight-copy-reply.utility';
import { highlightTemplateCopy } from '../../copy/utilities/highlight-copy-template.utility';
import {
  buildHighlightTags,
  sanitizeHighlightDescription,
  sanitizeHighlightTitle,
} from '../../copy/utilities/highlight-copy-text.utility';
import {
  highlightSeeds,
  planHighlightWindow,
  proposeHighlightWindow,
} from '../utilities/highlight-candidate-window.utility';
import {
  buildHighlightJudgePrompt,
  highlightJudgeUserBudget,
} from '../utilities/highlight-judge-prompt.utility';
import {
  highlightJudgeReplySchema,
  toHighlightJudgeVotes,
} from '../utilities/highlight-judge-reply.utility';
import { highlightJudgePosition } from '../utilities/highlight-judge-plan.utility';
import { highlightPromoSpans } from '../utilities/highlight-promo.utility';
import { candidateOf, emptyTimeline, replyItem } from './support/highlight-selection-fixtures';

const MEGABYTE = 1_048_576;
const PUMPS = [
  '<a',
  '[',
  '![',
  '[x](',
  'a.',
  '.',
  'www.',
  'http://',
  '@',
  '<<<',
  'a@b.',
  '\n',
  ',',
  '𝒜',
  '﷽',
].map((piece) => piece.repeat(Math.ceil(MEGABYTE / piece.length)));

const BUDGET_MS = 1_500;

function timed(work: () => unknown): number {
  const started = performance.now();
  work();
  return performance.now() - started;
}

describe('selection and copy against hostile text', () => {
  it('cleans titles, descriptions and tags of every pump in time', () => {
    for (const pump of PUMPS) {
      expect(timed(() => sanitizeHighlightTitle(pump))).toBeLessThan(BUDGET_MS);
      expect(timed(() => sanitizeHighlightDescription(pump))).toBeLessThan(BUDGET_MS);
      expect(timed(() => buildHighlightTags(pump))).toBeLessThan(BUDGET_MS);
      expect(
        timed(() => buildHighlightTags(Array.from({ length: 80 }, () => pump.slice(0, 200)))),
      ).toBeLessThan(BUDGET_MS);
      expect(
        timed(() =>
          highlightTemplateCopy({
            reason: pump,
            sourceTitle: pump,
            rank: 1,
            category: HighlightCategory.FUNNY,
            startMs: 0,
            endMs: 1,
            brief: null,
            language: Locale.EN,
          }),
        ),
      ).toBeLessThan(BUDGET_MS);
    }
  });

  it('checks the largest reply a schema lets through in time, and refuses a larger one', () => {
    const schema = highlightCopyReplySchema(Locale.EN);
    for (const pump of PUMPS) {
      const largest = {
        title: pump.slice(0, 400),
        description: pump.slice(0, 6_000),
        tags: Array.from({ length: 80 }, () => pump.slice(0, 200)),
      };
      expect(timed(() => schema.safeParse(largest))).toBeLessThan(BUDGET_MS);
      // Zod runs a refinement after a failed bound, so an oversized value must stay cheap too.
      const oversized = { title: pump, description: pump, tags: [pump] };
      expect(timed(() => expect(schema.safeParse(oversized).success).toBe(false))).toBeLessThan(
        BUDGET_MS,
      );
      expect(highlightCopyEnvelopeSchema.safeParse(oversized).success).toBe(false);
    }
  });

  it('reads a judge reply full of pumps in time', () => {
    const keys = Array.from({ length: 8 }, (_u, index) => `c0${String(index + 1)}`);
    const batch = new Map(
      keys.map((key, index) => [key, candidateOf(index, { candidateKey: key })]),
    );
    const schema = highlightJudgeReplySchema(keys);
    for (const pump of PUMPS) {
      const scores = Array.from({ length: 40 }, (_u, index) =>
        replyItem(keys[index % 8] ?? 'c01', {
          why: pump.slice(0, 1_000),
          category: pump.slice(0, 40),
          flags: [pump.slice(0, 40)],
        }),
      );
      const oversized = {
        scores: Array.from({ length: 5_000 }, () => replyItem('c01', { why: pump })),
      };
      expect(timed(() => schema.safeParse({ scores }))).toBeLessThan(BUDGET_MS);
      expect(timed(() => schema.safeParse(oversized))).toBeLessThan(BUDGET_MS);
      expect(
        timed(() =>
          toHighlightJudgeVotes(scores, {
            batch,
            allowed: [HighlightCategory.FUNNY],
            language: Locale.EN,
            imaged: new Set(),
          }),
        ),
      ).toBeLessThan(BUDGET_MS);
    }
    expect(timed(() => highlightJudgePosition(`model:${'1'.repeat(MEGABYTE)}`))).toBeLessThan(
      BUDGET_MS,
    );
  });

  it('reads the observations of a six hour video and builds both prompts in time', () => {
    const rows = Array.from({ length: 600 }, (_u, row) => ({
      modelKey: row % 5 === 0 ? 'local:signals' : 'v:m',
      events: Array.from({ length: 40 }, (_e, index) => ({
        fromMs: row * 36_000 + index * 900,
        toMs: row * 36_000 + index * 900 + 800,
        tags: ['[x]( <a'],
        intensity: 5,
        why: 'plain words '.repeat(20),
      })),
    }));
    const speech = Array.from({ length: 3_000 }, (_u, index) => ({
      startMs: index * 7_200,
      endMs: index * 7_200 + 7_000,
      text: (PUMPS[index % PUMPS.length] ?? '').slice(0, 2_000),
    }));
    const candidates = Array.from({ length: 8 }, (_u, index) => candidateOf(index * 25));
    let judged = '';
    expect(
      timed(() => {
        judged = buildHighlightJudgePrompt({
          candidates,
          material: { speech, rows },
          allowed: Object.values(HighlightCategory),
          language: Locale.AR,
          brief: null,
          userNote: PUMPS[0] ?? null,
          images: [],
          durationMs: 1_800_000,
        });
      }),
    ).toBeLessThan(BUDGET_MS * 2);
    expect(judged.length).toBeLessThanOrEqual(highlightJudgeUserBudget());
    expect(
      timed(() =>
        buildHighlightCopyPrompt({
          language: Locale.EN,
          category: HighlightCategory.FUNNY,
          startMs: 0,
          endMs: 180_000,
          sourceTitle: PUMPS[1] ?? null,
          userNote: null,
          reason: PUMPS[2] ?? '',
          material: { speech, rows },
          brief: null,
        }),
      ),
    ).toBeLessThan(BUDGET_MS);
  });

  it('bounds the seeds one window clusters', () => {
    const rows = Array.from({ length: 400 }, (_u, row) => ({
      modelKey: 'v:m',
      events: Array.from({ length: 40 }, (_e, index) => ({
        fromMs: (row * 40 + index) * 30,
        toMs: (row * 40 + index) * 30 + 20,
        tags: [],
        intensity: 5,
        why: PUMPS[index % PUMPS.length]?.slice(0, 240) ?? '',
      })),
    }));
    expect(highlightSeeds(rows, 600_000).length).toBeLessThanOrEqual(600);
    expect(
      timed(() =>
        proposeHighlightWindow({
          window: planHighlightWindow(600_000, 0),
          rows,
          timeline: emptyTimeline(600_000),
          minMs: 20_000,
          maxMs: 60_000,
          categories: [HighlightCategory.FUNNY],
        }),
      ),
    ).toBeLessThan(BUDGET_MS * 3);
  });

  it('reads every sentence for an outro or a sponsor in time', () => {
    const lines = PUMPS.flatMap((pump) =>
      Array.from({ length: 200 }, (_u, index) => ({
        startMs: index * 1_000,
        endMs: index * 1_000 + 900,
        text: pump.slice(0, 2_000),
      })),
    );
    const bait = ['for more ', 'please ', 'subscribe to ', 'visit ', 'thank you ', 'اشترك ']
      .map((piece) => piece.repeat(100))
      .map((text) => ({ startMs: 0, endMs: 900, text }));
    expect(timed(() => highlightPromoSpans([...bait, ...lines], 3_600_000))).toBeLessThan(
      BUDGET_MS * 2,
    );
  });
});
