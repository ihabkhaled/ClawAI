import { streamDataBlock } from '../../../processing/utilities/stream-prompt.utility';
import {
  cleanHighlightText,
  cutHighlightText,
} from '../../research/utilities/highlight-untrusted-text.utility';
import type { HighlightResearchBrief } from '../../contracts/schemas/highlight-research-brief.schema';
import {
  HIGHLIGHT_OBSERVE_BRIEF_MAX_CHARS,
  HIGHLIGHT_OBSERVE_BRIEF_PLAYS,
  HIGHLIGHT_OBSERVE_BRIEF_RULES,
  HIGHLIGHT_OBSERVE_BRIEF_TERMS,
  HIGHLIGHT_OBSERVE_NOTE_MAX_CHARS,
  HIGHLIGHT_OBSERVE_SPEECH_MAX_CHARS,
  HIGHLIGHT_SEGMENT_MAX_CHARS,
} from '../constants/highlight-analysis.constants';
import type {
  HighlightObserveMaterial,
  HighlightReadableSheet,
  HighlightTimeRange,
} from '../types/highlight-analysis.types';

function overlaps(item: HighlightTimeRange, range: HighlightTimeRange): boolean {
  return item.startMs < range.endMs && item.endMs > range.startMs;
}

/** The topic, its terms, what counts as a great moment and the rules. Explains, proves nothing. */
export function renderHighlightBrief(brief: HighlightResearchBrief | null): string {
  if (brief === null) return '(none)';
  const lines = [
    `${brief.category}: ${brief.topic}`,
    ...brief.glossary
      .slice(0, HIGHLIGHT_OBSERVE_BRIEF_TERMS)
      .map((entry) => `term ${entry.term}: ${entry.meaning}`),
    ...brief.greatPlays
      .slice(0, HIGHLIGHT_OBSERVE_BRIEF_PLAYS)
      .map((play) => `great moment ${play.label}: ${play.why}`),
    ...brief.rules.slice(0, HIGHLIGHT_OBSERVE_BRIEF_RULES).map((rule) => `rule: ${rule}`),
  ];
  // Cleaned again: the brief is stored data, and a data-block delimiter must never survive.
  return lines
    .map((line) => cleanHighlightText(line, HIGHLIGHT_SEGMENT_MAX_CHARS))
    .reduce((text, line) => {
      const next = `${text}\n${line}`;
      return next.length > HIGHLIGHT_OBSERVE_BRIEF_MAX_CHARS ? text : next;
    }, '')
    .trim();
}

function renderSpeech(material: HighlightObserveMaterial, range: HighlightTimeRange): string {
  const lines = material.speech
    .filter((line) => overlaps(line, range))
    .map(
      (line) =>
        `[${String(Math.floor(line.startMs / 1_000))}] ${cleanHighlightText(line.text, HIGHLIGHT_SEGMENT_MAX_CHARS)}`,
    );
  return cutHighlightText(lines.join('\n'), HIGHLIGHT_OBSERVE_SPEECH_MAX_CHARS) || '(no speech)';
}

function renderHints(material: HighlightObserveMaterial, range: HighlightTimeRange): string {
  const lines = material.hints
    .filter((hint) => overlaps({ startMs: hint.fromMs, endMs: hint.toMs }, range))
    .map(
      (hint) =>
        `[${String(Math.floor(hint.fromMs / 1_000))}-${String(Math.ceil(hint.toMs / 1_000))}] ${hint.tags.join(', ')} ${String(hint.intensity)}`,
    );
  return lines.join('\n') || '(none)';
}

/** The source range the sheets of one request cover. */
export function highlightBatchRange(sheets: readonly HighlightReadableSheet[]): HighlightTimeRange {
  return {
    startMs: Math.min(...sheets.map((sheet) => sheet.startMs)),
    endMs: Math.max(...sheets.map((sheet) => sheet.endMs)),
  };
}

/**
 * One request's user message. Outside the data block: only numbers and category names this service
 * wrote. Speech, the brief, the user's note and the measurements are all inside it. No address is
 * part of the material.
 */
export function buildHighlightObservePrompt(
  material: HighlightObserveMaterial,
  sheets: readonly HighlightReadableSheet[],
): string {
  const range = highlightBatchRange(sheets);
  const images = sheets.map(
    (sheet, index) =>
      `Image ${String(index + 1)}: seconds ${String(Math.floor(sheet.startMs / 1_000))} to ${String(Math.ceil(sheet.endMs / 1_000) - 1)}`,
  );
  const note = cleanHighlightText(material.userNote ?? '', HIGHLIGHT_OBSERVE_NOTE_MAX_CHARS);
  return [
    `Wanted moment kinds: ${material.categories.join(', ')}`,
    ...images,
    streamDataBlock(
      [
        'TOPIC_BRIEF:',
        renderHighlightBrief(material.brief),
        `USER_NOTE: ${note || '(none)'}`,
        'SPEECH:',
        renderSpeech(material, range),
        'MEASUREMENTS:',
        renderHints(material, range),
      ].join('\n'),
    ),
  ].join('\n');
}
