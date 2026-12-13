// CANDIDATES: windows that cover the whole video, clusters that never chain, cuts code owns, and a
// shortlist no longer than the estimate the user approved assumed. Nothing is made up.
import { HighlightBoundaryQuality, HighlightCategory } from '@claw/shared-types';

import { highlightEstimate } from '../../billing/utilities/highlight-estimate.utility';
import type { HighlightSignalSecond } from '../../contracts/types/highlight-signal.types';
import type { HighlightProposal } from '../types/highlight-selection.types';
import { buildHighlightTimeline, cutHighlightClip } from '../utilities/highlight-boundary.utility';
import {
  highlightShortlistSize,
  mergeHighlightProposals,
} from '../utilities/highlight-candidate-merge.utility';
import {
  clusterHighlightSeeds,
  highlightSeeds,
  highlightWindowCount,
  planHighlightWindow,
  proposeHighlightWindow,
} from '../utilities/highlight-candidate-window.utility';
import { planHighlightJudgeUnits } from '../utilities/highlight-judge-plan.utility';
import { emptyTimeline } from './support/highlight-selection-fixtures';

function event(fromMs: number, toMs: number, intensity = 7, why = 'a moment'): object {
  return { fromMs, toMs, tags: ['clutch'], intensity, why };
}

function second(at: number, overrides: Partial<HighlightSignalSecond> = {}): HighlightSignalSecond {
  return {
    second: at,
    loudnessLufs: -20,
    motion: 1,
    cuts: 0,
    frozen: false,
    black: false,
    silent: false,
    speech: null,
    ...overrides,
  };
}

describe('highlight candidate windows', () => {
  it.each([30_000, 1_800_000, 7_200_000, 10_800_000, 21_600_000])(
    'own every moment of a %i ms source exactly once',
    (durationMs) => {
      const windows = Array.from({ length: highlightWindowCount(durationMs) }, (_u, index) =>
        planHighlightWindow(durationMs, index),
      );
      expect(windows[0]?.ownFromMs).toBe(0);
      expect(windows.at(-1)?.ownToMs).toBeGreaterThan(durationMs);
      for (const [index, window] of windows.entries()) {
        const next = windows.at(index + 1);
        if (next !== undefined) expect(window.ownToMs).toBe(next.ownFromMs);
        expect(window.readFromMs).toBeLessThanOrEqual(window.ownFromMs);
      }
    },
  );
});

describe('highlight seed clusters', () => {
  it('compares with the anchor only, so overlapping events never chain', () => {
    const seeds = highlightSeeds(
      [
        {
          modelKey: 'vision:model',
          events: [event(0, 20_000, 9), event(10_000, 30_000, 8), event(20_000, 40_000, 7)],
        },
      ],
      100_000,
    );
    expect(clusterHighlightSeeds(seeds)).toHaveLength(3);
  });

  it('joins a measured spike inside a seen moment, and the spike places the payoff', () => {
    const proposals = proposeHighlightWindow({
      window: planHighlightWindow(600_000, 0),
      rows: [
        { modelKey: 'vision:model', events: [event(100_000, 130_000, 8)] },
        { modelKey: 'local:signals', events: [event(104_000, 106_000, 6, 'Measured')] },
      ],
      timeline: emptyTimeline(600_000),
      minMs: 20_000,
      maxMs: 60_000,
      categories: [HighlightCategory.FUNNY, HighlightCategory.CLUTCH],
    });
    expect(proposals).toHaveLength(1);
    expect(proposals[0]?.payoffMs).toBe(105_000);
    expect(proposals[0]?.category).toBe(HighlightCategory.CLUTCH);
    expect(proposals[0]?.reason).toBe('a moment');
  });

  it('never shows a detector description and drops invalid or silent events', () => {
    const proposals = proposeHighlightWindow({
      window: planHighlightWindow(600_000, 0),
      rows: [
        {
          modelKey: 'local:signals',
          events: [
            event(50_000, 52_000, 5, 'Measured on our server: x'),
            event(200_000, 201_000, 0),
            { fromMs: 'x' },
            event(10, 5),
          ],
        },
      ],
      timeline: emptyTimeline(600_000),
      minMs: 15_000,
      maxMs: 60_000,
      categories: [HighlightCategory.FUNNY],
    });
    expect(proposals).toHaveLength(1);
    expect(proposals[0]?.reason).toBe('');
  });

  it('proposes nothing when nothing was observed: no clip is made up', () => {
    const proposals = proposeHighlightWindow({
      window: planHighlightWindow(600_000, 0),
      rows: [],
      timeline: emptyTimeline(600_000),
      minMs: 20_000,
      maxMs: 60_000,
      categories: [HighlightCategory.FUNNY],
    });
    expect(proposals).toEqual([]);
    expect(mergeHighlightProposals([proposals, []], 10)).toEqual([]);
  });
});

describe('highlight clip cuts', () => {
  const request = { minMs: 20_000, maxMs: 60_000 };

  it('keeps the time and says HARD when there is no pause or scene change', () => {
    const cut = cutHighlightClip(emptyTimeline(600_000), {
      ...request,
      coreStartMs: 100_000,
      coreEndMs: 130_000,
      payoffMs: 120_000,
    });
    expect(cut?.boundary).toBe(HighlightBoundaryQuality.HARD);
    expect(cut?.startMs).toBe(98_000);
    expect(cut?.endMs).toBe(130_000);
  });

  it('cuts on measured pauses and says SOFT', () => {
    const timeline = buildHighlightTimeline({
      durationMs: 600_000,
      signals: [96, 97, 131, 132].map((at) => second(at, { silent: true })),
      speech: [],
    });
    const cut = cutHighlightClip(timeline, {
      ...request,
      coreStartMs: 100_000,
      coreEndMs: 130_000,
      payoffMs: 120_000,
    });
    expect(cut).toEqual({
      startMs: 97_850,
      endMs: 131_300,
      boundary: 'SOFT',
      midSpeech: false,
    });
  });

  it('trims a long setup but never cuts off the payoff', () => {
    const cut = cutHighlightClip(emptyTimeline(600_000), {
      ...request,
      coreStartMs: 100_000,
      coreEndMs: 300_000,
      payoffMs: 280_000,
    });
    expect(cut).not.toBeNull();
    expect((cut?.endMs ?? 0) - (cut?.startMs ?? 0)).toBeLessThanOrEqual(60_000);
    expect(cut?.startMs).toBeLessThanOrEqual(280_000);
    expect(cut?.endMs).toBeGreaterThanOrEqual(282_000);
  });

  it.each([
    [0, 3_000, 1_000],
    [596_000, 600_000, 598_000],
    [300_000, 301_000, 300_500],
  ])('stays inside the video and the wanted length for %i..%i', (from, to, payoff) => {
    const cut = cutHighlightClip(emptyTimeline(600_000), {
      ...request,
      coreStartMs: from,
      coreEndMs: to,
      payoffMs: payoff,
    });
    const length = (cut?.endMs ?? 0) - (cut?.startMs ?? 0);
    expect(cut?.startMs).toBeGreaterThanOrEqual(0);
    expect(cut?.endMs).toBeLessThanOrEqual(600_000);
    expect(length).toBeGreaterThanOrEqual(20_000);
    expect(length).toBeLessThanOrEqual(60_000);
    expect(cut?.startMs).toBeLessThanOrEqual(payoff);
    expect(cut?.endMs).toBeGreaterThanOrEqual(payoff);
  });

  it('holds no clip when the whole source is shorter than the shortest clip', () => {
    expect(
      cutHighlightClip(emptyTimeline(10_000), {
        ...request,
        coreStartMs: 0,
        coreEndMs: 5_000,
        payoffMs: 3_000,
      }),
    ).toBeNull();
  });
});

describe('the shortlist and the approved call bounds', () => {
  function proposal(index: number, score: number): HighlightProposal {
    const startMs = index * 90_000;
    return {
      startMs,
      endMs: startMs + 30_000,
      payoffMs: startMs + 15_000,
      score,
      category: HighlightCategory.FUNNY,
      reason: '',
      boundary: HighlightBoundaryQuality.SOFT,
      midSpeech: false,
      evidence: [],
    };
  }

  it('is max(clips, min(5 x clips, 150)) long, with the best of each window first', () => {
    const loud = Array.from({ length: 30 }, (_u, index) => proposal(index, 90));
    const quiet = [proposal(100, 5)];
    const merged = mergeHighlightProposals([loud, quiet], 3);
    expect(merged).toHaveLength(15);
    expect(merged.some((item) => item.score === 5)).toBe(true);
    expect([...merged].sort((a, b) => a.startMs - b.startMs)).toEqual(merged);
  });

  // ADR-237 amendment 2026-12-13: it was 3 x clips up to 60 and judges averaged 38/100 over 60.
  it.each([
    [1, 5],
    [3, 15],
    [10, 50],
    [30, 150],
    [31, 150],
    [50, 150],
  ])('shortlists %i clips as %i candidates by default', (clips, size) => {
    expect(highlightShortlistSize(clips)).toBe(size);
    expect(highlightShortlistSize(clips, {})).toBe(size);
    expect(highlightShortlistSize(clips, null)).toBe(size);
  });

  it('follows the two policy settings when a version names them', () => {
    expect(highlightShortlistSize(10, { candidatesPerClip: 3, maxCandidates: 60 })).toBe(30);
    expect(highlightShortlistSize(30, { candidatesPerClip: 3, maxCandidates: 60 })).toBe(60);
    expect(highlightShortlistSize(30, { candidatesPerClip: 8 })).toBe(150);
    expect(highlightShortlistSize(10, { maxCandidates: 20 })).toBe(20);
  });

  it('never keeps fewer candidates than clips, even when the cap is lower than the clip count', () => {
    expect(highlightShortlistSize(30, { maxCandidates: 12 })).toBe(30);
    expect(highlightShortlistSize(30, { candidatesPerClip: 1 })).toBe(30);
  });

  it('merges to the shortlist the pinned policy sets, 150 of 200 for 30 clips', () => {
    const many = Array.from({ length: 200 }, (_u, index) => proposal(index, 90 - (index % 40)));
    expect(mergeHighlightProposals([many], 30)).toHaveLength(150);
    expect(
      mergeHighlightProposals([many], 30, { candidatesPerClip: 2, maxCandidates: 40 }),
    ).toHaveLength(40);
    expect(mergeHighlightProposals([many.slice(0, 40)], 30)).toHaveLength(40);
  });

  it('keeps one of two copies of a moment', () => {
    const first = proposal(1, 80);
    const second_ = { ...proposal(1, 60), startMs: first.startMs + 5_000 };
    expect(mergeHighlightProposals([[first, second_]], 5)).toEqual([first]);
  });

  it.each([1, 3, 5, 10, 20, 30, 50])(
    'never plans more judge calls than the estimate priced for %i clips',
    (clipCount) => {
      const keys = Array.from(
        { length: highlightShortlistSize(clipCount) },
        (_u, index) => `c${String(index)}`,
      );
      const units = planHighlightJudgeUnits('job-1', [0, 1, 2, 3, 4], keys);
      for (const unit of units) {
        const input = unit.input as { candidateKeys: string[] };
        expect(input.candidateKeys.length).toBeLessThanOrEqual(8);
      }
      // The estimate prices ceil(shortlist / 8) batches a pick (plus repairs): read it back with a
      // rate that costs exactly 1 micro-USD a judge call and nothing else.
      const rate = {
        isPriced: true,
        isFallbackRate: false,
        rates: { inputPerMillionMicroUsd: 0, outputPerMillionMicroUsd: 1 },
      };
      const free = { priceMicroUsdPerSourceMinute: 0, priceMicroUsdPerRendition: 0 };
      const estimate = highlightEstimate(
        {
          userId: 'u',
          planSlug: '',
          policy: { plans: {}, defaultPlan: free },
          sourceDurationMs: 60_000,
          clipCount,
          aspect: 'PORTRAIT',
          picks: [0, 1, 2, 3, 4].map(() => ({ supportsVision: true })),
        } as never,
        [0, 1, 2, 3, 4].map(() => rate) as never,
      );
      const batches = Math.ceil(highlightShortlistSize(clipCount) / 8);
      expect(units).toHaveLength(5 * batches);
      const copyCalls = clipCount + Math.ceil(clipCount / 4);
      const pricedJudgeCalls = Number(estimate.highMicroUsd) - copyCalls;
      expect(units.length).toBeLessThanOrEqual(pricedJudgeCalls);
    },
  );

  it('gives every pick the same candidates in its own order, the same on every plan', () => {
    const keys = Array.from({ length: 16 }, (_u, i) => `c${String(i)}`);
    const units = planHighlightJudgeUnits('job-1', [0, 1, 2], keys);
    expect(planHighlightJudgeUnits('job-1', [0, 1, 2], keys)).toEqual(units);
    const orderOf = (position: number): string[] =>
      units.flatMap((unit) => {
        const input = unit.input as { position: number; candidateKeys: string[] };
        return input.position === position ? input.candidateKeys : [];
      });
    expect([...orderOf(0)].sort()).toEqual([...keys].sort());
    expect(orderOf(0)).not.toEqual(orderOf(1));
    expect(units.slice(0, 3).map((unit) => unit.unitKey)).toEqual([
      'model:0:batch:0',
      'model:1:batch:0',
      'model:2:batch:0',
    ]);
  });
});
