// One TRANSCRIBE unit's audio is sent to speech-to-text in short pieces cut at its measured pauses.
// A piece edge is a known second, so a full stop is placed far better than inside 29 s.
import { describe, expect, it } from 'vitest';

import {
  highlightPiecePauses,
  highlightPieceSeq,
  maxHighlightPieces,
  planHighlightPieces,
  sliceHighlightWav,
} from '../utilities/highlight-speech-piece.utility';
import { pcmToWav } from '../../../processing/utilities/wav.utility';

const chunk = { seq: 3, startMs: 60_000, endMs: 89_000 };
const pause = (startMs: number, endMs: number) => ({ startMs, endMs });

describe('speech pieces', () => {
  it('keeps a chunk of at most 12 s whole', () => {
    expect(planHighlightPieces({ startMs: 0, endMs: 12_000 }, [pause(6_000, 7_000)])).toEqual([
      { startMs: 0, endMs: 12_000 },
    ]);
  });

  it('cuts in the middle of the longest pause 5 to 12 s into each piece', () => {
    const pieces = planHighlightPieces(chunk, [
      pause(62_000, 63_000), // too early: before 5 s
      pause(66_000, 66_300),
      pause(69_000, 69_800), // longest in 65-72 s
      pause(75_000, 75_400),
      pause(79_000, 79_900), // longest in 74.4-81.4 s
    ]);
    expect(pieces).toEqual([
      { startMs: 60_000, endMs: 69_400 },
      { startMs: 69_400, endMs: 79_450 },
      { startMs: 79_450, endMs: 89_000 },
    ]);
  });

  it('with no pause cuts at 12 s and starts 1.5 s earlier, so no word is lost', () => {
    expect(planHighlightPieces(chunk, [])).toEqual([
      { startMs: 60_000, endMs: 72_000 },
      { startMs: 70_500, endMs: 82_500 },
      { startMs: 81_000, endMs: 89_000 },
    ]);
  });

  it('never leaves a tail under 1 s and never makes more than six pieces', () => {
    for (let length = 12_001; length <= 29_000; length += 97) {
      const dense = Array.from({ length: 60 }, (_, index) => pause(index * 500, index * 500 + 240));
      const pieces = planHighlightPieces({ startMs: 0, endMs: length }, dense);
      expect(pieces.length).toBeLessThanOrEqual(6);
      expect(pieces[0]?.startMs).toBe(0);
      expect(pieces.at(-1)?.endMs).toBe(length);
      for (const [index, piece] of pieces.entries()) {
        expect(piece.endMs - piece.startMs).toBeGreaterThanOrEqual(1_000);
        expect(piece.endMs - piece.startMs).toBeLessThanOrEqual(12_000);
        const next = pieces[index + 1];
        if (next !== undefined) expect(next.startMs).toBeLessThanOrEqual(piece.endMs);
      }
    }
  });

  it('cuts the exact samples of a piece out of the chunk audio', () => {
    // One second of 16 kHz mono whose sample value is the index of its millisecond.
    const pcm = Buffer.alloc(32_000);
    for (let sample = 0; sample < 16_000; sample += 1) {
      pcm.writeInt16LE(Math.floor(sample / 16), sample * 2);
    }
    const wav = pcmToWav(pcm, 16_000, 1);
    const cut = sliceHighlightWav(wav, 250, 750);
    expect(cut).not.toBeNull();
    expect(cut?.length).toBe(44 + 500 * 32);
    expect(cut?.readInt16LE(44)).toBe(250);
    expect(cut?.readInt16LE((cut?.length ?? 0) - 2)).toBe(749);
    expect(sliceHighlightWav(Buffer.from('not audio'), 0, 100)).toBeNull();
  });

  it('gives each piece the pauses inside it, clipped to its edges', () => {
    expect(
      highlightPiecePauses([pause(59_800, 60_300), pause(69_000, 69_800), pause(75_000, 75_400)], {
        startMs: 60_000,
        endMs: 69_400,
      }),
    ).toEqual([pause(60_000, 60_300), pause(69_000, 69_400)]);
    expect(highlightPiecePauses(null, { startMs: 0, endMs: 1 })).toBeNull();
  });

  // The gateway bounds a taken-over worker's platform-paid speech calls with this.
  it('bounds a source’s pieces by its length: one each 5 s, and one more a chunk', () => {
    expect(maxHighlightPieces(20 * 60_000)).toBe(240 + 101);
    expect(maxHighlightPieces(1)).toBe(1 + 2);
    for (const length of [29_000, 100_000, 3_600_000]) {
      const chunks = Math.ceil(length / 12_000) + 1;
      expect(maxHighlightPieces(length)).toBeLessThan(chunks * 6);
    }
  });

  it('numbers pieces apart from the old one-row-a-chunk numbers and in order', () => {
    expect(highlightPieceSeq(0, 0)).toBe(10_000);
    expect(highlightPieceSeq(3, 2)).toBe(10_032);
    // The longest source (6 h, one chunk every 10.5 s at worst) stays under the wire's bound.
    expect(highlightPieceSeq(Math.ceil(21_600_000 / 10_500), 5)).toBeLessThanOrEqual(100_000);
  });
});
