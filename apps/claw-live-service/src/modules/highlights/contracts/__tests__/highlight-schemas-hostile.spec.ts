import { describe, expect, it } from 'vitest';

import {
  highlightCandidateEvidenceSchema,
  highlightVoteDetailsSchema,
} from '../schemas/highlight-candidate.schema';
import { highlightObservationEventsSchema } from '../schemas/highlight-observation-event.schema';
import { highlightPlainText } from '../schemas/highlight-plain-text.schema';
import { highlightResearchBriefSchema } from '../schemas/highlight-research-brief.schema';

// Time budget (rules/08 item 7). Everything these schemas read is model output or a stored column
// that held model output, so a hostile value must be rejected in time that does not grow with its
// size. The markup scan is quadratic on a pump: before the length check came first, one megabyte of
// `<a` took minutes. The budget is far above the milliseconds the fixed code needs and far below
// what the quadratic path needs, so it holds on a slow CI machine.
const BUDGET_MS = 1500;
const MEGABYTE = 1_048_576;

type Hostile = { name: string; text: string };

const hostile: Hostile[] = [
  { name: 'open-tag pump with no closing character', text: '<a'.repeat(MEGABYTE / 2) },
  { name: 'open-bracket pump with no closing bracket', text: '['.repeat(MEGABYTE) },
  { name: 'image-bracket pump', text: '!['.repeat(MEGABYTE / 2) },
  { name: 'link-text pump that never reaches a destination', text: '[a]('.repeat(MEGABYTE / 4) },
  { name: 'one very long token', text: 'a'.repeat(5 * MEGABYTE) },
  { name: 'scheme pump', text: 'http://'.repeat(MEGABYTE / 7) },
  { name: 'e-mail pump', text: 'a@'.repeat(MEGABYTE / 2) },
  { name: 'unicode pump (astral plane and accents)', text: 'é\u{1F600}'.repeat(MEGABYTE / 4) },
];

function elapsedMs(run: () => void): number {
  const started = process.hrtime.bigint();
  run();
  return Number(process.hrtime.bigint() - started) / 1e6;
}

describe.each(hostile)('hostile text: $name', ({ text }) => {
  it('is rejected by the plain-text builder within the time budget', () => {
    const schema = highlightPlainText(200);
    let accepted = true;
    const took = elapsedMs(() => {
      accepted = schema.safeParse(text).success;
    });
    expect(accepted).toBe(false);
    expect(took).toBeLessThan(BUDGET_MS);
  });

  it('is rejected inside a research brief within the time budget', () => {
    let accepted = true;
    const took = elapsedMs(() => {
      accepted = highlightResearchBriefSchema.safeParse({ topic: text, rules: [text] }).success;
    });
    expect(accepted).toBe(false);
    expect(took).toBeLessThan(BUDGET_MS);
  });

  it('is rejected as an observation explanation or tag within the time budget', () => {
    let accepted = true;
    const took = elapsedMs(() => {
      accepted = highlightObservationEventsSchema.safeParse([
        { fromMs: 0, toMs: 1, tags: [text], intensity: 1, why: text },
      ]).success;
    });
    expect(accepted).toBe(false);
    expect(took).toBeLessThan(BUDGET_MS);
  });

  it('is rejected as evidence or a judge explanation within the time budget', () => {
    let accepted = true;
    const took = elapsedMs(() => {
      accepted =
        highlightCandidateEvidenceSchema.safeParse([{ source: 'SPEECH', atMs: 1, note: text }])
          .success ||
        highlightVoteDetailsSchema.safeParse({
          hook: 1,
          payoff: 1,
          standalone: 1,
          categoryFit: 1,
          betterStartMs: null,
          betterEndMs: null,
          flags: [],
          why: text,
        }).success;
    });
    expect(accepted).toBe(false);
    expect(took).toBeLessThan(BUDGET_MS);
  });
});

describe('hostile text at the bound', () => {
  it('still scans a value that is exactly at the limit, in time', () => {
    const schema = highlightPlainText(240);
    for (const pump of ['<a', '[', '![', '[a](']) {
      const text = pump.repeat(Math.ceil(240 / pump.length)).slice(0, 240);
      expect(text).toHaveLength(240);
      let accepted = false;
      const took = elapsedMs(() => {
        accepted = schema.safeParse(text).success;
      });
      expect(took).toBeLessThan(BUDGET_MS);
      // An unclosed pump holds no complete tag or link: it is plain text and passes.
      expect(accepted).toBe(true);
    }
    // A complete tag or link at the very end of a value of exactly the limit is still caught.
    expect(schema.safeParse(`${'x'.repeat(233)}<b>x</b>`.slice(0, 240)).success).toBe(false);
    expect(schema.safeParse(`${'x'.repeat(200)} https://example.com/a`).success).toBe(false);
    expect(schema.safeParse('<b>x</b>').success).toBe(false);
  });

  it('keeps the explicit length bound, so an over-long value is rejected for its length', () => {
    const schema = highlightPlainText(10);
    expect(schema.safeParse('x'.repeat(10)).success).toBe(true);
    expect(schema.safeParse('x'.repeat(11)).success).toBe(false);
    expect(highlightPlainText(10, 1).safeParse('').success).toBe(false);
  });

  it('treats empty input, CRLF text and a value that ends exactly on the closing character', () => {
    const schema = highlightPlainText(100);
    expect(schema.safeParse('').success).toBe(true);
    expect(schema.safeParse('line one\r\nline two').success).toBe(true);
    expect(schema.safeParse('a <b> tag').success).toBe(false);
    expect(schema.safeParse('ends exactly on the close>').success).toBe(true);
    expect(schema.safeParse('<b>').success).toBe(false);
    expect(schema.safeParse('مرحبا \u{1F600}').success).toBe(true);
  });
});
