// CTC forced alignment: the best path through "blank, letter 1, blank, letter 2, ..." over the
// model's per-frame scores. Only score differences inside a frame matter, so raw logits are used.

import {
  HIGHLIGHT_CTC_BLANK_ID,
  HIGHLIGHT_CTC_FIRST_LETTER_ID,
  HIGHLIGHT_CTC_FRAME_MS,
  HIGHLIGHT_CTC_VOCABULARY,
  HIGHLIGHT_CTC_VOCABULARY_SIZE,
  HIGHLIGHT_CTC_WORD_MARK,
  HIGHLIGHT_SPEAKABLE_PATTERN,
} from '../constants/highlight-word-timing.constants';
import type {
  HighlightCtcLabel,
  HighlightCtcPath,
  HighlightWordTime,
} from '../types/highlight-word-timing.types';

/** Zero mean, unit variance: what the model was trained on. */
export function highlightCtcInput(samples: Float32Array): Float32Array {
  const count = Math.max(1, samples.length);
  const mean = samples.reduce((sum, value) => sum + value, 0) / count;
  const variance = samples.reduce((sum, value) => sum + (value - mean) ** 2, 0) / count;
  const scale = Math.sqrt(variance + 1e-7);
  return samples.map((value) => (value - mean) / scale);
}

/** The letters of each word that the model knows; accents are dropped. */
export function highlightCtcLabels(tokens: readonly string[]): HighlightCtcLabel[] {
  const labels: HighlightCtcLabel[] = [];
  for (const [token, word] of tokens.entries()) {
    const flat = word.normalize('NFKD').toUpperCase().replaceAll('’', "'");
    const ids: (number | null)[] = [...flat].flatMap((letter) => {
      const id = HIGHLIGHT_CTC_VOCABULARY.get(letter);
      return id === undefined || letter === HIGHLIGHT_CTC_WORD_MARK ? [] : [id];
    });
    if (ids.length === 0 && HIGHLIGHT_SPEAKABLE_PATTERN.test(word)) ids.push(null);
    if (ids.length === 0) continue;
    if (labels.length > 0) {
      labels.push({
        id: HIGHLIGHT_CTC_VOCABULARY.get(HIGHLIGHT_CTC_WORD_MARK) ?? null,
        token: null,
      });
    }
    labels.push(...ids.map((id) => ({ id, token })));
  }
  return labels;
}

/** One frame's score for each state: even states are blank, odd ones are the labels. */
function emissions(
  logits: Float32Array,
  frame: number,
  labels: readonly HighlightCtcLabel[],
): Float64Array {
  const row = logits.subarray(
    frame * HIGHLIGHT_CTC_VOCABULARY_SIZE,
    (frame + 1) * HIGHLIGHT_CTC_VOCABULARY_SIZE,
  );
  const anyLetter = row
    .subarray(HIGHLIGHT_CTC_FIRST_LETTER_ID)
    .reduce((best, score) => Math.max(best, score), Number.NEGATIVE_INFINITY);
  const blank = row.at(HIGHLIGHT_CTC_BLANK_ID) ?? 0;
  const out = new Float64Array(2 * labels.length + 1).fill(blank);
  for (const [index, label] of labels.entries()) {
    out.set([label.id === null ? anyLetter : (row.at(label.id) ?? 0)], 2 * index + 1);
  }
  return out;
}

/** A blank may be skipped between two letters that differ: a doubled letter needs its blank. */
function skippable(labels: readonly HighlightCtcLabel[]): boolean[] {
  return Array.from({ length: 2 * labels.length + 1 }, (_unused, state) => {
    const index = (state - 1) / 2;
    if (!Number.isInteger(index) || index === 0) return false;
    const here = labels.at(index);
    return here?.id === null || here?.id !== labels.at(index - 1)?.id;
  });
}

/** For each frame and state, how many states back the best path came from (0, 1 or 2). */
function forward(
  logits: Float32Array,
  frames: number,
  labels: readonly HighlightCtcLabel[],
): { back: Uint8Array[]; score: Float64Array } {
  const canSkip = skippable(labels);
  const opening = emissions(logits, 0, labels);
  let score = opening.map((emit, state) => (state < 2 ? emit : Number.NEGATIVE_INFINITY));
  const back: Uint8Array[] = [new Uint8Array(score.length)];
  for (let frame = 1; frame < frames; frame += 1) {
    const emit = emissions(logits, frame, labels);
    const came = new Uint8Array(score.length);
    const previous = score;
    score = previous.map((stay, state) => {
      let best = stay;
      let step = 0;
      const one = state >= 1 ? (previous.at(state - 1) ?? 0) : Number.NEGATIVE_INFINITY;
      if (one > best) [best, step] = [one, 1];
      const two =
        canSkip.at(state) === true ? (previous.at(state - 2) ?? 0) : Number.NEGATIVE_INFINITY;
      if (two > best) [best, step] = [two, 2];
      came.set([step], state);
      return best + (emit.at(state) ?? 0);
    });
    back.push(came);
  }
  return { back, score };
}

/** Walks the best path back and notes the frames of every label. */
function backtrace(
  back: readonly Uint8Array[],
  score: Float64Array,
  labelCount: number,
): HighlightCtcPath | null {
  const end = score.length - 1;
  let state = (score.at(end) ?? 0) >= (score.at(end - 1) ?? 0) ? end : end - 1;
  if (!Number.isFinite(score.at(state) ?? Number.NEGATIVE_INFINITY)) return null;
  const first = new Array<number | undefined>(labelCount);
  const last = new Array<number | undefined>(labelCount);
  for (let frame = back.length - 1; frame >= 0; frame -= 1) {
    if (state % 2 === 1) {
      const index = (state - 1) / 2;
      first.splice(index, 1, frame);
      if (last.at(index) === undefined) last.splice(index, 1, frame);
    }
    state -= back.at(frame)?.at(state) ?? 0;
  }
  return { first, last };
}

/**
 * When each token is spoken, from the start of the audio. Null entries are tokens with nothing to
 * say. Null at all when the scores do not fit the words.
 */
export function alignHighlightCtc(
  logits: Float32Array,
  frames: number,
  tokens: readonly string[],
): (HighlightWordTime | null)[] | null {
  const labels = highlightCtcLabels(tokens);
  if (labels.length === 0 || frames < labels.length) return null;
  if (logits.length !== frames * HIGHLIGHT_CTC_VOCABULARY_SIZE) return null;
  const { back, score } = forward(logits, frames, labels);
  const path = backtrace(back, score, labels.length);
  if (path === null) return null;
  const words = new Array<HighlightWordTime | null>(tokens.length).fill(null);
  for (const [index, label] of labels.entries()) {
    const from = path.first.at(index);
    const to = path.last.at(index);
    if (from === undefined || to === undefined) return null;
    if (label.token === null) continue;
    const endMs = (to + 1) * HIGHLIGHT_CTC_FRAME_MS;
    const known = words.at(label.token);
    words.splice(label.token, 1, {
      startMs: known?.startMs ?? from * HIGHLIGHT_CTC_FRAME_MS,
      endMs,
    });
  }
  return words;
}
