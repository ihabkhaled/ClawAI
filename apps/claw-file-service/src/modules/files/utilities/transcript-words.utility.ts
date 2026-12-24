import {
  GEMINI_TRANSCRIBE_TEXT_CONTENT_TYPE,
  GEMINI_TRANSCRIBE_WORD_INFO_TYPE,
  TRANSCRIPT_MS_PER_SECOND,
  TRANSCRIPT_OFFSET_PATTERN,
  TRANSCRIPT_SEGMENT_GAP_MS,
  TRANSCRIPT_SEGMENT_MAX_WORDS,
  TRANSCRIPT_SENTENCE_END_PATTERN,
} from '../constants/transcription.constants';
import {
  type GeminiTranscribeResponse,
  type OpenAiTranscriptionWord,
  type TranscriptWord,
} from '../types/transcription.types';
import { type TranscriptSegment } from '../types/video-processing.types';

/** "0.120s" becomes 120. Anything else is not a time and gives null, never a guess. */
export function parseOffsetMs(offset: string | undefined): number | null {
  if (offset === undefined) {
    return null;
  }
  const match = TRANSCRIPT_OFFSET_PATTERN.exec(offset.trim());
  const seconds = match?.[1] === undefined ? Number.NaN : Number(match[1]);
  return Number.isFinite(seconds) ? Math.round(seconds * TRANSCRIPT_MS_PER_SECOND) : null;
}

/**
 * The transcript and the timed words of a `gemini-transcribe-1` answer. A `word_info` without both
 * offsets is dropped, so a caption is never built on a missing time. Text parts are joined in order.
 */
export function readGeminiTranscribe(response: GeminiTranscribeResponse): {
  text: string;
  words: TranscriptWord[];
  language: string | null;
} {
  const texts: string[] = [];
  const words: TranscriptWord[] = [];
  let language: string | null = null;
  for (const step of response.steps ?? []) {
    for (const content of step.content ?? []) {
      if (content.type !== GEMINI_TRANSCRIBE_TEXT_CONTENT_TYPE) {
        continue;
      }
      texts.push(content.text ?? '');
      for (const note of content.annotations ?? []) {
        const startMs = parseOffsetMs(note.start_offset);
        const endMs = parseOffsetMs(note.end_offset);
        const text = (note.text ?? '').trim();
        if (
          note.type === GEMINI_TRANSCRIBE_WORD_INFO_TYPE &&
          startMs !== null &&
          endMs !== null &&
          endMs >= startMs &&
          text.length > 0
        ) {
          words.push({ startMs, endMs, text });
          if (
            language === null &&
            note.language_code !== undefined &&
            note.language_code.length > 0
          ) {
            language = note.language_code;
          }
        }
      }
    }
  }
  return { text: texts.join('\n').trim(), words, language };
}

/** Seconds from the start, as `verbose_json` gives them, become whole-millisecond words; unusable ones are dropped. */
export function wordsFromOpenAi(
  words: readonly OpenAiTranscriptionWord[] | undefined,
): TranscriptWord[] {
  const out: TranscriptWord[] = [];
  for (const word of words ?? []) {
    const text = (word.word ?? '').trim();
    if (
      text.length > 0 &&
      typeof word.start === 'number' &&
      typeof word.end === 'number' &&
      Number.isFinite(word.start) &&
      Number.isFinite(word.end) &&
      word.end >= word.start
    ) {
      out.push({
        startMs: Math.round(word.start * TRANSCRIPT_MS_PER_SECOND),
        endMs: Math.round(word.end * TRANSCRIPT_MS_PER_SECOND),
        text,
      });
    }
  }
  return out;
}

/**
 * Words grouped into timed lines: a line ends at sentence punctuation, at a silence longer than
 * `TRANSCRIPT_SEGMENT_GAP_MS`, or at `TRANSCRIPT_SEGMENT_MAX_WORDS` words.
 */
export function segmentsFromWords(words: readonly TranscriptWord[]): TranscriptSegment[] {
  const segments: TranscriptSegment[] = [];
  let current: TranscriptWord[] = [];
  const flush = (): void => {
    const first = current.at(0);
    const last = current.at(-1);
    if (first !== undefined && last !== undefined) {
      segments.push({
        startMs: first.startMs,
        endMs: last.endMs,
        text: current.map((word) => word.text).join(' '),
      });
    }
    current = [];
  };
  for (const word of words) {
    const previous = current.at(-1);
    if (previous !== undefined && word.startMs - previous.endMs > TRANSCRIPT_SEGMENT_GAP_MS) {
      flush();
    }
    current.push(word);
    if (
      TRANSCRIPT_SENTENCE_END_PATTERN.test(word.text) ||
      current.length >= TRANSCRIPT_SEGMENT_MAX_WORDS
    ) {
      flush();
    }
  }
  flush();
  return segments;
}
