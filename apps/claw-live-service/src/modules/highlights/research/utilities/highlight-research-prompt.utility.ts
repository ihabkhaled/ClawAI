import { streamDataBlock } from '../../../processing/utilities/stream-prompt.utility';
import {
  HIGHLIGHT_PROMPT_NOTE_MAX_CHARS,
  HIGHLIGHT_PROMPT_TITLE_MAX_CHARS,
  HIGHLIGHT_SAMPLE_PART_CHARS,
} from '../constants/highlight-research.constants';
import type {
  HighlightBriefSource,
  HighlightIdentifyMaterial,
  HighlightIdentifyResult,
  HighlightTimedText,
} from '../types/highlight-research-stage.types';
import { cleanHighlightText, cutHighlightText } from './highlight-untrusted-text.utility';

/**
 * Speech from the start, the middle and the end of the video, in time order. Only the parts that
 * are sent are cleaned: a 6 hour transcript is megabytes, and cleaning it all would block the
 * event loop.
 */
export function sampleHighlightSpeech(
  lines: readonly HighlightTimedText[],
  partChars: number = HIGHLIGHT_SAMPLE_PART_CHARS,
): string {
  const whole = lines.map((line) => cutHighlightText(line.text, partChars)).join(' ');
  if (whole.length <= partChars * 3) return cleanHighlightText(whole, partChars * 3);
  const middle = Math.floor((whole.length - partChars) / 2);
  return [0, middle, whole.length - partChars]
    .map((from) => cleanHighlightText(whole.slice(from, from + partChars), partChars))
    .join(' ... ');
}

/** The identify user message. The source address is not part of the material, so it cannot leak. */
export function buildHighlightIdentifyPrompt(material: HighlightIdentifyMaterial): string {
  const title = cleanHighlightText(material.title ?? '', HIGHLIGHT_PROMPT_TITLE_MAX_CHARS);
  const note = cleanHighlightText(material.userNote ?? '', HIGHLIGHT_PROMPT_NOTE_MAX_CHARS);
  return [
    `Length in minutes: ${String(Math.ceil(material.durationMs / 60_000))}`,
    `Platform: ${material.platform}`,
    `Moments the user wants: ${material.categories.join(', ')}`,
    streamDataBlock(
      [
        `TITLE: ${title || '(none)'}`,
        `USER_NOTE: ${note || '(none)'}`,
        `SPEECH_SAMPLE: ${material.speechSample || '(no speech heard)'}`,
      ].join('\n'),
    ),
  ].join('\n');
}

/** The brief user message: the topic and the numbered sources, all of it inside the data block. */
export function buildHighlightBriefPrompt(
  identify: HighlightIdentifyResult,
  sources: readonly HighlightBriefSource[],
): string {
  return [
    `Category: ${identify.category}`,
    streamDataBlock(
      [
        `TOPIC: ${identify.topic}`,
        ...sources.map((source) => `[${source.ref}] ${source.text}`),
      ].join('\n'),
    ),
  ].join('\n');
}
