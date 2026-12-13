import {
  HIGHLIGHT_CAPTION_CUE_BREAK_PAUSE_MS,
  HIGHLIGHT_CAPTION_CUE_MAX_MS,
  HIGHLIGHT_CAPTION_CUE_MIN_MS,
} from '../constants/highlight-caption-cue.constants';
import type {
  HighlightCaptionPhrase,
  HighlightPhrasePause,
  HighlightSpokenPhrase,
  HighlightVoicedRun as Run,
} from '../types/highlight-caption.types';
import type { HighlightCaptionToken } from '../types/highlight-caption-wrap.types';
import { highlightCaptionTokens, highlightGraphemes } from './highlight-caption-wrap.utility';

// A transcript sentence can last ten seconds and more, and the transcript has no word times. This cuts
// a phrase into cues of about two to three seconds. It breaks at the silences that were measured (a
// cue never starts before the words after a pause, and never runs on into it) and shares the rest of
// the time by the length of the words, which is an estimate and is right to about a word.

/** The stretches of a phrase between the silences that count as a break. */
function voicedRuns(
  phrase: HighlightCaptionPhrase,
  pauses: readonly HighlightPhrasePause[],
): Run[] {
  const breaks = pauses
    .filter(
      (pause) =>
        pause.endMs - pause.startMs >= HIGHLIGHT_CAPTION_CUE_BREAK_PAUSE_MS &&
        pause.startMs > phrase.startMs &&
        pause.endMs < phrase.endMs,
    )
    .sort((first, second) => first.startMs - second.startMs);
  const runs: Run[] = [];
  let from = phrase.startMs;
  for (const pause of breaks) {
    if (pause.startMs < from) continue;
    runs.push({ startMs: from, endMs: pause.startMs });
    from = pause.endMs;
  }
  runs.push({ startMs: from, endMs: phrase.endMs });
  return runs.filter((run) => run.endMs > run.startMs);
}

/** A run too short to read joins the next one when both fit in one cue. */
function joinShortRuns(runs: readonly Run[]): Run[] {
  const joined: Run[] = [];
  for (const run of runs) {
    const last = joined.at(-1);
    if (
      last !== undefined &&
      last.endMs - last.startMs < HIGHLIGHT_CAPTION_CUE_MIN_MS &&
      run.endMs - last.startMs <= HIGHLIGHT_CAPTION_CUE_MAX_MS
    ) {
      last.endMs = run.endMs;
    } else {
      joined.push({ ...run });
    }
  }
  return joined;
}

/** The word boundary in `[low, high]` whose running weight is closest to `target`. */
function boundaryNear(
  prefix: readonly number[],
  target: number,
  low: number,
  high: number,
): number {
  let best = low;
  let bestGap = Number.POSITIVE_INFINITY;
  for (let at = low; at <= high; at += 1) {
    const gap = Math.abs((prefix.at(at) ?? 0) - target);
    if (gap < bestGap) {
      best = at;
      bestGap = gap;
    }
  }
  return best;
}

function joinTokens(tokens: readonly HighlightCaptionToken[]): string {
  return tokens.map((token, at) => (at > 0 && token.spaceBefore ? ' ' : '') + token.text).join('');
}

/** The first word of each run: the words are shared among the runs by how long each is. */
function runStarts(prefix: readonly number[], runs: readonly Run[], words: number): number[] {
  const total = prefix.at(-1) ?? 0;
  const spanned = runs.reduce((sum, run) => sum + run.endMs - run.startMs, 0);
  const starts = [0];
  let heard = 0;
  for (const run of runs.slice(0, -1)) {
    heard += run.endMs - run.startMs;
    starts.push(boundaryNear(prefix, (total * heard) / spanned, starts.at(-1) ?? 0, words));
  }
  return starts;
}

/** The cues of one run: `ceil(span / longest cue)` equal parts, cut at word boundaries. */
function runCues(
  run: Run,
  tokens: readonly HighlightCaptionToken[],
  prefix: readonly number[],
  first: number,
  end: number,
): HighlightCaptionPhrase[] {
  const count = Math.min(
    end - first,
    Math.max(1, Math.ceil((run.endMs - run.startMs) / HIGHLIGHT_CAPTION_CUE_MAX_MS)),
  );
  const base = prefix.at(first) ?? 0;
  const weight = (prefix.at(end) ?? 0) - base;
  const span = run.endMs - run.startMs;
  const cues: HighlightCaptionPhrase[] = [];
  let from = first;
  for (let part = 1; part <= count; part += 1) {
    const to =
      part === count
        ? end
        : boundaryNear(prefix, base + (weight * part) / count, from + 1, end - (count - part));
    const startMs = run.startMs + Math.round((span * ((prefix.at(from) ?? 0) - base)) / weight);
    // A cue never outlasts its limit, even when one long word is all it holds.
    const endMs = Math.min(
      startMs + HIGHLIGHT_CAPTION_CUE_MAX_MS,
      run.startMs + Math.round((span * ((prefix.at(to) ?? 0) - base)) / weight),
    );
    const text = joinTokens(tokens.slice(from, to));
    if (endMs > startMs && text !== '') cues.push({ startMs, endMs, text });
    from = to;
  }
  return cues;
}

/**
 * A phrase as cues of at most three seconds. A phrase that is short enough and has no break inside
 * stays as it is.
 */
export function splitHighlightPhrase(
  phrase: HighlightSpokenPhrase,
  language: string,
): HighlightCaptionPhrase[] {
  const whole = { startMs: phrase.startMs, endMs: phrase.endMs, text: phrase.text };
  const runs = joinShortRuns(voicedRuns(phrase, phrase.pauses ?? []));
  if (runs.length <= 1 && phrase.endMs - phrase.startMs <= HIGHLIGHT_CAPTION_CUE_MAX_MS) {
    return [whole];
  }
  const tokens = highlightCaptionTokens(phrase.text, language);
  if (tokens.length < 2 || runs.length === 0) return [whole];
  const prefix = [0];
  for (const token of tokens) {
    const weight = Math.max(1, highlightGraphemes(token.text).length + (token.spaceBefore ? 1 : 0));
    prefix.push((prefix.at(-1) ?? 0) + weight);
  }
  const starts = runStarts(prefix, runs, tokens.length);
  const cues: HighlightCaptionPhrase[] = [];
  for (const [at, run] of runs.entries()) {
    const first = starts.at(at) ?? tokens.length;
    const end = starts.at(at + 1) ?? tokens.length;
    if (end > first) cues.push(...runCues(run, tokens, prefix, first, end));
  }
  return cues.length === 0 ? [whole] : cues;
}
