import { HighlightCategory, Locale } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import type { HighlightStoredCandidate } from '../../selection/types/highlight-selection.types';
import { buildHighlightJudgePrompt } from '../../selection/utilities/highlight-judge-prompt.utility';
import { buildHighlightCopyPrompt } from '../utilities/highlight-copy-prompt.utility';

// From the first real job (2026-11-30): transcript lines are chunks of up to 29 s and run to about
// 500 characters. The copy and judge prompts cut each at 300, so the end of most chunks never
// reached a model, and they sent the whole chunk when only part of it was inside the clip.
const CHUNK = {
  startMs: 192_500,
  endMs: 220_000,
  text:
    'Into their chemistry is completely different. Normal flames produce soot, carbon dioxide and water. ' +
    'Cool flames produce carbon monoxide and formaldehyde. Similar cool flames have been produced on ' +
    'Earth, but they flicker out almost immediately. On the space station, however, cool flames can burn ' +
    'for nearly a minute. There are practical implications of these results, notes Williams. For ' +
    'instance, they could lead to cleaner auto ignitions.',
};

const material = { speech: [CHUNK], rows: [] };

const copyPrompt = (startMs: number, endMs: number): string =>
  buildHighlightCopyPrompt({
    language: Locale.EN,
    category: HighlightCategory.INFORMATIVE,
    startMs,
    endMs,
    sourceTitle: 'Strange flames',
    userNote: null,
    reason: 'Explains cool flames',
    material,
    brief: null,
  });

const judgePrompt = (startMs: number, endMs: number): string =>
  buildHighlightJudgePrompt({
    candidates: [{ candidateKey: 'c01', startMs, endMs } as unknown as HighlightStoredCandidate],
    material,
    allowed: [HighlightCategory.INFORMATIVE],
    language: Locale.EN,
    brief: null,
    userNote: null,
    images: [],
    durationMs: 1_800_000,
  });

describe('speech in the copy and judge prompts', () => {
  it('gives the copy model the whole of a long line that is inside the clip', () => {
    expect(copyPrompt(190_000, 221_000)).toContain('could lead to cleaner auto ignitions.');
  });

  it('gives the copy model only the words spoken inside the clip', () => {
    const prompt = copyPrompt(192_500, 202_000);

    expect(prompt).toContain('Normal flames produce soot');
    expect(prompt).not.toContain('cleaner auto ignitions');
  });

  it('gives a judge the whole of a long line near its candidate', () => {
    expect(judgePrompt(192_500, 220_000)).toContain('could lead to cleaner auto ignitions.');
  });

  // Seen on the first real job: a judge's reason claimed "droplets burning without flames", words
  // spoken after the clip ended. It had them in the same SPEECH list as the clip's own words.
  it('keeps what a judge hears before and after the clip apart from what the clip says', () => {
    const prompt = judgePrompt(200_000, 210_000);
    const block = prompt.slice(prompt.indexOf('CANDIDATE'));
    const section = (label: string): string => {
      const from = block.indexOf(label);
      const next = block.slice(from + label.length).search(/\n(?:[A-Z][A-Z ,]+):/u);
      return block.slice(from, next === -1 ? undefined : from + label.length + next);
    };

    expect(section('SPEECH:')).toContain('flicker out almost immediately');
    expect(section('SPEECH:')).not.toContain('Normal flames produce soot');
    expect(section('SPEECH:')).not.toContain('practical implications');
    expect(section('BEFORE THE CLIP, NOT IN IT:')).toContain('Normal flames produce soot');
    expect(section('AFTER THE CLIP, NOT IN IT:')).toContain('practical implications');
  });

  it('gives a judge nothing spoken beyond the context window of its candidate', () => {
    const prompt = judgePrompt(170_000, 195_000);

    expect(prompt).toContain('Into their chemistry');
    expect(prompt).not.toContain('cleaner auto ignitions');
  });
});
