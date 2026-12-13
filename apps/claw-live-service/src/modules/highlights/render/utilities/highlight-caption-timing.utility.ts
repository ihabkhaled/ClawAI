import type { HighlightRenditionAspect } from '@claw/shared-types';

import { baseLanguage, resolveSpokenLanguage } from '../../../../common/utilities/language.utility';
import { highlightPausesSchema } from '../../contracts/schemas/highlight-pause.schema';
import { highlightSentenceLines } from '../../contracts/utilities/highlight-sentence.utility';
import { highlightSpeechWithin } from '../../contracts/utilities/highlight-speech-window.utility';
import {
  HIGHLIGHT_CAPTION_LINES_PER_CUE,
  HIGHLIGHT_CAPTION_MAX_CLIP_CHARS,
  HIGHLIGHT_CAPTION_MAX_CUES,
  HIGHLIGHT_CAPTION_MAX_LINES,
  HIGHLIGHT_CAPTION_MIN_PHRASE_MS,
} from '../constants/highlight-caption-text.constants';
import type {
  HighlightCaptionContext,
  HighlightCaptionCue,
  HighlightCaptionPhrase,
  HighlightPhrasePause,
  HighlightSpokenPhrase,
} from '../types/highlight-caption.types';
import type { HighlightTranscriptLine } from '../types/highlight-render-records.types';
import type { HighlightCutRange } from '../types/highlight-render.types';
import { highlightCaptionText } from './highlight-caption-sanitize.utility';
import { highlightCaptionLineLimit, wrapHighlightCaption } from './highlight-caption-wrap.utility';

/** The measured silences of every line, in source milliseconds. A line without them adds none. */
function measuredPauses(lines: readonly HighlightTranscriptLine[]): HighlightPhrasePause[] {
  return lines.flatMap((line) => {
    const parsed = highlightPausesSchema.safeParse(line.pauses);
    return parsed.success ? parsed.data : [];
  });
}

/**
 * The clip's phrases from the transcript lines that overlap it: cleaned, cut to the words spoken
 * inside the clip, timed from its start, in order and never overlapping (a phrase ends where the
 * next one starts).
 */
export function highlightClipPhrases(
  lines: readonly HighlightTranscriptLine[],
  cut: HighlightCutRange,
): HighlightSpokenPhrase[] {
  // By sentence, timed by the measured pauses: closer than a share of a whole chunk.
  const used = lines.slice(0, HIGHLIGHT_CAPTION_MAX_LINES);
  const sorted = highlightSentenceLines(used);
  const silences = measuredPauses(used);
  const phrases: HighlightSpokenPhrase[] = [];
  let previousLanguage: string | null = null;
  let characterCount = 0;
  for (const line of sorted) {
    // Only the words spoken inside the cut are shown.
    const spoken = highlightSpeechWithin(
      { startMs: line.startMs, endMs: line.endMs, text: highlightCaptionText(line.text) },
      cut.startMs,
      cut.startMs + cut.durationMs,
    );
    if (spoken === null) continue;
    const startMs = spoken.startMs - cut.startMs;
    const endMs = spoken.endMs - cut.startMs;
    const { text } = spoken;
    if (endMs - startMs < HIGHLIGHT_CAPTION_MIN_PHRASE_MS || text === '') continue;
    characterCount += text.length;
    if (characterCount > HIGHLIGHT_CAPTION_MAX_CLIP_CHARS) break;
    const language: string | null = resolveSpokenLanguage(line.language, text, previousLanguage);
    previousLanguage = language ?? previousLanguage;
    const previous = phrases.at(-1);
    if (previous !== undefined && previous.endMs > startMs) previous.endMs = startMs;
    // Only the silences strictly inside the words: one at an edge is already taken off the times.
    const inside = silences
      .filter((pause) => pause.startMs > spoken.startMs && pause.endMs < spoken.endMs)
      .map((pause) => ({ startMs: pause.startMs - cut.startMs, endMs: pause.endMs - cut.startMs }));
    phrases.push(
      inside.length === 0
        ? { startMs, endMs, text, language }
        : { startMs, endMs, text, language, pauses: inside },
    );
  }
  return phrases.filter((phrase) => phrase.endMs > phrase.startMs);
}

/** The language most of the speech is in (by characters), or null when none is known. */
export function highlightDominantLanguage(
  phrases: readonly HighlightSpokenPhrase[],
): string | null {
  const weights = new Map<string, number>();
  for (const phrase of phrases) {
    const language = baseLanguage(phrase.language);
    if (language !== null) {
      weights.set(language, (weights.get(language) ?? 0) + phrase.text.length);
    }
  }
  const [first] = [...weights].sort((left, right) => right[1] - left[1]);
  return first?.[0] ?? null;
}

function characters(lines: readonly string[]): number {
  return lines.reduce((total, line) => total + line.length, 0);
}

/**
 * Cues of at most two wrapped lines. A phrase that needs more is split into several cues, and its
 * time is shared by their length: transcripts have no word timing, so this is an approximation.
 */
export function highlightCaptionCues(
  phrases: readonly HighlightCaptionPhrase[],
  language: string,
  aspect: HighlightRenditionAspect,
): HighlightCaptionCue[] {
  const limit = highlightCaptionLineLimit(language, aspect);
  const cues: HighlightCaptionCue[] = [];
  for (const phrase of phrases) {
    if (cues.length >= HIGHLIGHT_CAPTION_MAX_CUES) break;
    const wrapped = wrapHighlightCaption(phrase.text, language, limit);
    const total = characters(wrapped);
    const span = phrase.endMs - phrase.startMs;
    let used = 0;
    for (let at = 0; at < wrapped.length; at += HIGHLIGHT_CAPTION_LINES_PER_CUE) {
      const lines = wrapped.slice(at, at + HIGHLIGHT_CAPTION_LINES_PER_CUE);
      const startMs = phrase.startMs + Math.round((span * used) / total);
      used += characters(lines);
      const endMs = phrase.startMs + Math.round((span * used) / total);
      if (endMs > startMs) cues.push({ startMs, endMs, lines });
    }
  }
  return cues.slice(0, HIGHLIGHT_CAPTION_MAX_CUES);
}

/**
 * The speech just before and just after the clip, as plain lines for the correction prompt: the
 * nearest `count` phrases that end before the clip starts or start after it ends.
 */
export function highlightCaptionContext(
  lines: readonly HighlightTranscriptLine[],
  cut: HighlightCutRange,
  contextMs: number,
  count: number,
): HighlightCaptionContext {
  const startMs = Math.max(0, cut.startMs - contextMs);
  const lead = cut.startMs - startMs;
  const wide = highlightClipPhrases(lines, {
    startMs,
    durationMs: lead + cut.durationMs + contextMs,
  });
  return {
    before: wide
      .filter((phrase) => phrase.endMs <= lead)
      .slice(-count)
      .map((phrase) => phrase.text),
    after: wide
      .filter((phrase) => phrase.startMs >= lead + cut.durationMs)
      .slice(0, count)
      .map((phrase) => phrase.text),
  };
}
