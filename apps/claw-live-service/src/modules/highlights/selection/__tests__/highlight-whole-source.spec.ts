// A user's own complete short video is the content, not an advert inside one: the judges are told so
// and the ranking does not drop it for that. Skipping a sponsor break inside a longer video stays.
import { HighlightCategory, Locale } from '@claw/shared-types';

import { HIGHLIGHT_JUDGE_SYSTEM_PROMPT } from '../constants/highlight-judge-prompt.constants';
import type { HighlightStoredCandidate } from '../types/highlight-selection.types';
import { buildHighlightJudgePrompt } from '../utilities/highlight-judge-prompt.utility';
import { isHighlightWholeSource } from '../utilities/highlight-whole-source.utility';

const DURATION_MS = 27_900;

function promptFor(startMs: number, endMs: number, durationMs: number): string {
  return buildHighlightJudgePrompt({
    candidates: [{ candidateKey: 'c01', startMs, endMs } as unknown as HighlightStoredCandidate],
    material: { speech: [], rows: [] },
    allowed: [HighlightCategory.FUNNY],
    language: Locale.AR,
    brief: null,
    userNote: null,
    images: [],
    durationMs,
  });
}

describe('the whole source', () => {
  it('is a span from the first to the last second, give or take the end of the last word', () => {
    expect(isHighlightWholeSource({ startMs: 0, endMs: 27_334 }, DURATION_MS)).toBe(true);
    expect(isHighlightWholeSource({ startMs: 400, endMs: DURATION_MS }, DURATION_MS)).toBe(true);
    expect(isHighlightWholeSource({ startMs: 5_000, endMs: DURATION_MS }, DURATION_MS)).toBe(false);
    expect(isHighlightWholeSource({ startMs: 0, endMs: 20_000 }, DURATION_MS)).toBe(false);
    expect(isHighlightWholeSource({ startMs: 0, endMs: 30_000 }, 1_800_000)).toBe(false);
    expect(isHighlightWholeSource({ startMs: 0, endMs: 0 }, 0)).toBe(false);
  });

  it('is marked for the judges, and a stretch of a longer video is not', () => {
    expect(promptFor(0, 27_334, DURATION_MS)).toContain('CANDIDATE c01 (WHOLE VIDEO):');
    expect(promptFor(0, 27_334, 1_800_000)).not.toContain('WHOLE VIDEO');
  });

  it('is explained in the system prompt, beside the rule that refuses adverts', () => {
    expect(HIGHLIGHT_JUDGE_SYSTEM_PROMPT).toContain('never AD_OR_SPONSOR');
    expect(HIGHLIGHT_JUDGE_SYSTEM_PROMPT).toContain(
      'subscribe, follow, visit a site or watch more',
    );
  });
});
