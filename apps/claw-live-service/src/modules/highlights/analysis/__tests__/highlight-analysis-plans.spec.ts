import { describe, expect, it } from 'vitest';

import {
  batchHighlightSheets,
  highlightBlockMinutes,
  planHighlightBlocks,
} from '../utilities/highlight-observe-plan.utility';
import {
  planHighlightChunks,
  quietHighlightSeconds,
} from '../utilities/highlight-chunk-plan.utility';
import { detectHighlightSignalEvents } from '../utilities/highlight-signal-detect.utility';
import { trimHighlightOverlap } from '../utilities/highlight-transcript-stitch.utility';
import { signalSecond } from './support/highlight-analysis-world';

const SIX_HOURS_MS = 21_600_000;

describe('speech-to-text chunks', () => {
  it('cuts in the longest pause after 12 seconds', () => {
    const quiet = new Set([14, 20, 21, 25]);
    const [first, second] = planHighlightChunks(60_000, quiet);
    expect(first).toEqual({ seq: 0, startMs: 0, endMs: 21_000 });
    expect(second?.startMs).toBe(21_000);
  });

  it('overlaps by 1.5 seconds when there is no pause', () => {
    const chunks = planHighlightChunks(70_000, new Set());
    expect(chunks.map((chunk) => [chunk.startMs, chunk.endMs])).toEqual([
      [0, 29_000],
      [27_500, 56_500],
      [55_000, 70_000],
    ]);
  });

  it('skips long silence and sends no chunk that is all quiet', () => {
    const quiet = new Set(Array.from({ length: 90 }, (_, index) => index + 10));
    const chunks = planHighlightChunks(120_000, quiet);
    expect(chunks[0]?.startMs).toBe(0);
    expect(chunks.at(-1)).toMatchObject({ startMs: 100_000, endMs: 120_000 });
    const silent = new Set(Array.from({ length: 120 }, (_, index) => index));
    expect(planHighlightChunks(120_000, silent)).toEqual([]);
  });

  it('keeps every chunk within 29 seconds, in order and repeatable for 6 hours', () => {
    const quiet = new Set<number>();
    for (let second = 0; second < 21_600; second += 1) {
      if (second % 7 === 0 || (second % 500 < 40 && second % 500 > 5)) quiet.add(second);
    }
    const chunks = planHighlightChunks(SIX_HOURS_MS, quiet);
    expect(chunks).toEqual(planHighlightChunks(SIX_HOURS_MS, quiet));
    for (const [index, chunk] of chunks.entries()) {
      expect(chunk.seq).toBe(index);
      expect(chunk.endMs - chunk.startMs).toBeGreaterThan(0);
      expect(chunk.endMs - chunk.startMs).toBeLessThanOrEqual(29_000);
      expect(chunk.startMs).toBeGreaterThanOrEqual(chunks[index - 1]?.startMs ?? 0);
    }
  });

  it('treats only measured silence without speech as quiet', () => {
    const quiet = quietHighlightSeconds([
      signalSecond(0, { silent: true }),
      signalSecond(1, { silent: true, speech: 0 }),
      signalSecond(2, { silent: true, speech: 0.4 }),
      signalSecond(3, { speech: 0 }),
    ]);
    expect([...quiet]).toEqual([0, 1]);
  });
});

describe('analysis charge blocks', () => {
  it('never charges more minutes in total than the source has, rounded up', () => {
    for (let durationMs = 1_000; durationMs <= SIX_HOURS_MS; durationMs += 37_123) {
      const blocks = planHighlightBlocks(durationMs);
      const minutes = blocks.reduce((sum, block) => sum + highlightBlockMinutes(block), 0);
      expect(minutes).toBe(Math.ceil(durationMs / 60_000));
      for (const block of blocks) {
        expect(block.endSec - block.startSec).toBeLessThanOrEqual(600);
        expect(highlightBlockMinutes(block)).toBeLessThanOrEqual(10);
      }
    }
  });

  it('keeps the total exact however a block is split', () => {
    const split = [
      { startSec: 0, endSec: 90 },
      { startSec: 90, endSec: 271 },
      { startSec: 271, endSec: 600 },
    ];
    expect(split.reduce((sum, block) => sum + highlightBlockMinutes(block), 0)).toBe(10);
  });

  it('batches at most 8 sheets and 3 MB a request and leaves an oversized sheet out', () => {
    const sheet = (index: number, bytes: number) => ({
      path: `s${String(index)}`,
      bytes,
      startMs: index * 16_000,
      endMs: (index + 1) * 16_000,
    });
    const batches = batchHighlightSheets(
      Array.from({ length: 38 }, (_, index) => sheet(index, 150_000)),
    );
    expect(batches.map((batch) => batch.length)).toEqual([8, 8, 8, 8, 6]);
    const large = batchHighlightSheets([
      ...Array.from({ length: 12 }, (_, index) => sheet(index, 300 * 1024)),
      sheet(12, 300 * 1024 + 1),
    ]);
    expect(large.map((batch) => batch.length)).toEqual([8, 4]);
  });
});

describe('overlap stitching', () => {
  it('drops the words the next chunk repeats, in any script', () => {
    expect(trimHighlightOverlap('we are going to win', 'to win, this round now')).toBe(
      'this round now',
    );
    expect(trimHighlightOverlap('هذا هو الهدف الأول', 'الهدف الأول في المباراة')).toBe(
      'في المباراة',
    );
    expect(trimHighlightOverlap('今日は最高の試合', '最高の試合でした')).toBe('でした');
  });

  it('keeps the text when only one word or nothing repeats', () => {
    expect(trimHighlightOverlap('we saw the', 'the next one')).toBe('the next one');
    expect(trimHighlightOverlap('first part', 'second part here')).toBe('second part here');
  });
});

describe('local signal detectors', () => {
  const flat = (from: number, to: number) =>
    Array.from({ length: to - from }, (_, index) => signalSecond(from + index));

  it('flags a loud burst, a motion burst and a run of cuts, and nothing in flat footage', () => {
    expect(detectHighlightSignalEvents(flat(0, 600), 0, 600)).toEqual([]);
    const signals = flat(0, 600).map((second) => {
      if (second.second === 100 || second.second === 101) {
        return { ...second, loudnessLufs: -6 };
      }
      if (second.second === 300) return { ...second, motion: 40 };
      if (second.second >= 450 && second.second < 456) return { ...second, cuts: 1 };
      return second;
    });
    const events = detectHighlightSignalEvents(signals, 0, 600);
    expect(events.map((event) => event.fromMs)).toEqual([100_000, 300_000, 454_000]);
    expect(events[0]?.tags).toContain('local-loudness-spike');
    expect(events[1]?.tags).toEqual(['local-motion-burst']);
    expect(events[2]?.tags).toEqual(['local-cut-burst']);
    for (const event of events) {
      expect(event.intensity).toBeGreaterThan(0);
      expect(event.intensity).toBeLessThanOrEqual(9);
    }
  });

  it('never flags black or frozen seconds, unmeasured signals or seconds outside the range', () => {
    const signals = flat(0, 200).map((second) => {
      if (second.second === 50) return { ...second, loudnessLufs: -3, black: true };
      if (second.second === 60) return { ...second, motion: 80, frozen: true };
      if (second.second === 150) return { ...second, loudnessLufs: -3 };
      return second;
    });
    expect(detectHighlightSignalEvents(signals, 0, 100)).toEqual([]);
    const unmeasured = flat(0, 100).map((second) => ({
      ...second,
      loudnessLufs: null,
      motion: null,
    }));
    expect(detectHighlightSignalEvents(unmeasured, 0, 100)).toEqual([]);
  });

  it('keeps at most 40 events and stays fast on a whole block with its surroundings', () => {
    const noisy = flat(0, 900).map((second) =>
      second.second % 7 === 0 ? { ...second, loudnessLufs: -2, motion: 90, cuts: 6 } : second,
    );
    const started = performance.now();
    const events = detectHighlightSignalEvents(noisy, 150, 750);
    expect(performance.now() - started).toBeLessThan(3_000);
    expect(events.length).toBeLessThanOrEqual(40);
  });
});
