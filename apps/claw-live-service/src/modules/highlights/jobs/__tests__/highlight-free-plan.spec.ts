// Owner decision 2026-11-30: ClawAI pays a Free job's picks. The lead decision gives Free the
// smallest pick count, so ClawAI never pays more judges than a job needs.

import { HighlightErrorCode, type HighlightPolicyConfig } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import { toHighlightLimits } from '../utilities/highlight-config.utility';
import { highlightPicksShapeError } from '../utilities/highlight-picks.utility';

const CONFIG = {
  minPickedModels: 3,
  maxPickedModels: 5,
  minVisionModels: 2,
  minClipMs: 15_000,
  maxClipMs: 180_000,
  defaultClipMinMs: 20_000,
  defaultClipMaxMs: 60_000,
} as unknown as HighlightPolicyConfig;

const PLAN = {
  maxSourceSeconds: 900,
  maxClips: 3,
  maxOutputHeight: 720,
  concurrentJobs: 1,
  jobsPerDay: 3,
  jobsPerMonth: 1,
} as never;

const picks = (count: number) =>
  Array.from({ length: count }, (_unused, index) => ({ provider: 'A', model: String(index) }));

describe('the pick count of a plan whose models ClawAI pays', () => {
  it('lets Free choose exactly the minimum, and says so in its limits', () => {
    expect(highlightPicksShapeError(picks(3), CONFIG, 'free')).toBeNull();
    expect(highlightPicksShapeError(picks(4), CONFIG, 'free')).toBe(
      HighlightErrorCode.HIGHLIGHT_MODELS_INVALID,
    );
    expect(toHighlightLimits(CONFIG, PLAN, 0, 'free')).toMatchObject({
      minModels: 3,
      maxModels: 3,
    });
  });

  it('leaves every paid plan as the policy says', () => {
    expect(highlightPicksShapeError(picks(5), CONFIG, 'pro')).toBeNull();
    expect(highlightPicksShapeError(picks(6), CONFIG, 'pro')).toBe(
      HighlightErrorCode.HIGHLIGHT_MODELS_INVALID,
    );
    expect(toHighlightLimits(CONFIG, PLAN, 0, 'pro')).toMatchObject({ maxModels: 5 });
    expect(toHighlightLimits(CONFIG, PLAN, 0, null)).toMatchObject({ maxModels: 5 });
  });
});

// The browser refuses a file before sending it with these (the upload check stays the authority).
describe('the source picture limits in the config', () => {
  it("says the policy's height and the decoder's pixel cap", () => {
    const config = { ...(CONFIG as object), maxSourceHeight: 1440 } as typeof CONFIG;
    expect(toHighlightLimits(config, PLAN, 0, 'pro')).toMatchObject({
      maxSourceHeight: 1440,
      maxSourcePixels: 4096 * 2304,
    });
  });
});
