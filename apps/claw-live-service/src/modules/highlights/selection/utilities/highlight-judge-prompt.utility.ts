// One judge call's user message. Outside the data block: only numbers, category names, the
// language's name and candidate ids this service wrote. Speech, frame notes, the research brief and
// the user's note are cleaned and sit inside the block. No address is part of the material, and the
// whole message stays inside the size the user's estimate assumed.

import { type HighlightCategory, type Locale } from '@claw/shared-types';

import { HIGHLIGHT_SPEECH_LINE_MAX_CHARS } from '../../contracts/constants/highlight-speech.constants';
import { highlightSpeechWithin } from '../../contracts/utilities/highlight-speech-window.utility';
import { streamDataBlock } from '../../../processing/utilities/stream-prompt.utility';
import type { HighlightResearchBrief } from '../../contracts/schemas/highlight-research-brief.schema';
import { highlightObservationEventSchema } from '../../contracts/schemas/highlight-observation-event.schema';
import { HIGHLIGHT_OBSERVATION_MAX_EVENTS } from '../../contracts/constants/highlight-schema.constants';
import {
  cleanHighlightText,
  cutHighlightText,
} from '../../research/utilities/highlight-untrusted-text.utility';
import { HIGHLIGHT_LOCAL_SIGNAL_MODEL_KEY } from '../constants/highlight-candidate.constants';
import {
  HIGHLIGHT_JUDGE_BRIEF_ENTITIES,
  HIGHLIGHT_JUDGE_BRIEF_MAX_CHARS,
  HIGHLIGHT_JUDGE_BRIEF_PLAYS,
  HIGHLIGHT_JUDGE_BRIEF_RULES,
  HIGHLIGHT_JUDGE_BRIEF_TERMS,
  HIGHLIGHT_JUDGE_CONTEXT_MS,
  HIGHLIGHT_JUDGE_LINE_MAX_CHARS,
  HIGHLIGHT_JUDGE_MAX_PROMPT_CHARS,
  HIGHLIGHT_JUDGE_NOTE_MAX_CHARS,
  HIGHLIGHT_JUDGE_PROMPT_SAFETY_CHARS,
  HIGHLIGHT_JUDGE_SPEECH_SHARE,
} from '../constants/highlight-judge.constants';
import {
  HIGHLIGHT_CATEGORY_DEFINITIONS,
  HIGHLIGHT_JUDGE_AFTER_LINE,
  HIGHLIGHT_JUDGE_BEFORE_LINE,
  HIGHLIGHT_JUDGE_CANDIDATE_LINE,
  HIGHLIGHT_JUDGE_CATEGORY_LINE,
  HIGHLIGHT_JUDGE_LANGUAGE_LINE,
  HIGHLIGHT_JUDGE_SYSTEM_PROMPT,
  HIGHLIGHT_JUDGE_WHOLE_VIDEO_MARK,
  HIGHLIGHT_LANGUAGE_NAMES,
} from '../constants/highlight-judge-prompt.constants';
import type {
  HighlightJudgeImage,
  HighlightJudgeMaterial,
  HighlightSpan,
  HighlightStoredCandidate,
} from '../types/highlight-selection.types';
import { HIGHLIGHT_MODEL_REPAIR_INSTRUCTION } from '../../contracts/constants/highlight-model-call.constants';
import { isHighlightWholeSource } from './highlight-whole-source.utility';

function second(ms: number): string {
  return String(Math.floor(ms / 1_000));
}

/** Whole lines while they fit: half a line is never sent. */
export function fitHighlightLines(lines: readonly string[], maxChars: number): string {
  let used = 0;
  const kept: string[] = [];
  for (const line of lines) {
    if (used + line.length + 1 > maxChars) break;
    used += line.length + 1;
    kept.push(line);
  }
  return kept.join('\n');
}

function promptLine(text: string): string {
  return cleanHighlightText(text, HIGHLIGHT_JUDGE_LINE_MAX_CHARS);
}

/** The topic, its terms and what counts as a great moment. It explains; it proves nothing. */
export function renderHighlightJudgeBrief(brief: HighlightResearchBrief | null): string {
  if (brief === null) return '(none)';
  const lines = [
    `${brief.category}: ${brief.topic}`,
    ...brief.greatPlays
      .slice(0, HIGHLIGHT_JUDGE_BRIEF_PLAYS)
      .map((play) => `great moment ${play.label}: ${play.why}`),
    ...brief.glossary
      .slice(0, HIGHLIGHT_JUDGE_BRIEF_TERMS)
      .map((entry) => `term ${entry.term}: ${entry.meaning}`),
    ...brief.entities
      .slice(0, HIGHLIGHT_JUDGE_BRIEF_ENTITIES)
      .map((entry) => `name ${entry.name} (${entry.kind}): ${entry.note}`),
    ...brief.rules.slice(0, HIGHLIGHT_JUDGE_BRIEF_RULES).map((rule) => `rule: ${rule}`),
  ];
  // Cleaned again: the brief is stored data, and a data-block delimiter must never survive.
  return fitHighlightLines(lines.map(promptLine), HIGHLIGHT_JUDGE_BRIEF_MAX_CHARS);
}

function overlaps(item: HighlightSpan, range: HighlightSpan): boolean {
  return item.startMs < range.endMs && item.endMs > range.startMs;
}

/** The speech inside the range only: a transcript line is a long chunk that may start before it. */
function speechLines(material: HighlightJudgeMaterial, range: HighlightSpan): string[] {
  return material.speech
    .filter((item) => overlaps(item, range))
    .flatMap((item) => {
      const spoken = highlightSpeechWithin(
        {
          startMs: item.startMs,
          endMs: item.endMs,
          text: cleanHighlightText(item.text, HIGHLIGHT_SPEECH_LINE_MAX_CHARS),
        },
        range.startMs,
        range.endMs,
      );
      return spoken === null ? [] : [`[${second(spoken.startMs)}] ${spoken.text}`];
    });
}

/** True when a stored event's own numbers put it in the range. */
function isNearRange(item: unknown, range: HighlightSpan): boolean {
  if (typeof item !== 'object' || item === null) return false;
  const from: unknown = Reflect.get(item, 'fromMs');
  const to: unknown = Reflect.get(item, 'toMs');
  return (
    typeof from === 'number' &&
    typeof to === 'number' &&
    overlaps({ startMs: from, endMs: to + 1 }, range)
  );
}

/** What the vision models and the local detectors noted in the range, in time order. */
export function highlightSeenLines(
  material: HighlightJudgeMaterial,
  range: HighlightSpan,
): string[] {
  return material.rows
    .flatMap((row) => {
      const measured = row.modelKey === HIGHLIGHT_LOCAL_SIGNAL_MODEL_KEY;
      const events: unknown[] = Array.isArray(row.events)
        ? row.events.slice(0, HIGHLIGHT_OBSERVATION_MAX_EVENTS)
        : [];
      return events.flatMap((item) => {
        // The numbers first: the schema scans the event's text, and a long video has thousands.
        if (!isNearRange(item, range)) return [];
        const parsed = highlightObservationEventSchema.safeParse(item);
        if (!parsed.success) return [];
        const { fromMs, toMs, tags, intensity, why } = parsed.data;
        const what = measured ? tags.join(', ') : `${tags.join(', ')}: ${why}`;
        const kind = measured ? 'measured' : 'seen';
        return [
          {
            fromMs,
            text: `[${second(fromMs)}-${second(toMs)}] ${kind} ${String(intensity)} ${promptLine(what)}`,
          },
        ];
      });
    })
    .sort((first, other) => first.fromMs - other.fromMs)
    .map((item) => item.text);
}

function candidateBlock(
  candidate: HighlightStoredCandidate,
  material: HighlightJudgeMaterial,
  maxChars: number,
  durationMs: number,
): string {
  const range = {
    startMs: Math.max(0, candidate.startMs - HIGHLIGHT_JUDGE_CONTEXT_MS),
    endMs: candidate.endMs + HIGHLIGHT_JUDGE_CONTEXT_MS,
  };
  const whole = isHighlightWholeSource(candidate, durationMs)
    ? HIGHLIGHT_JUDGE_WHOLE_VIDEO_MARK
    : '';
  const head = `${HIGHLIGHT_JUDGE_CANDIDATE_LINE} ${candidate.candidateKey}${whole}: clip is seconds ${second(candidate.startMs)} to ${second(candidate.endMs)}`;
  const room = Math.max(0, maxChars - head.length - 40);
  const speechRoom = Math.floor(room * HIGHLIGHT_JUDGE_SPEECH_SHARE);
  // The clip's own words first: what is around it only gets the room they leave.
  const speech = fitHighlightLines(speechLines(material, candidate), speechRoom);
  const aroundRoom = Math.floor(Math.max(0, speechRoom - speech.length) / 2);
  const around = (label: string, span: HighlightSpan): string[] => {
    const heard = fitHighlightLines(speechLines(material, span), aroundRoom);
    return heard === '' ? [] : [label, heard];
  };
  const spoken = [
    'SPEECH:',
    speech || '(no speech)',
    ...around(HIGHLIGHT_JUDGE_BEFORE_LINE, { startMs: range.startMs, endMs: candidate.startMs }),
    ...around(HIGHLIGHT_JUDGE_AFTER_LINE, { startMs: candidate.endMs, endMs: range.endMs }),
  ].join('\n');
  const seen = fitHighlightLines(
    highlightSeenLines(material, range),
    Math.max(0, room - spoken.length),
  );
  return [head, spoken, 'NOTES:', seen || '(none)'].join('\n');
}

/** The name a model is asked to write in. */
export function highlightLanguageName(language: Locale): string {
  return new Map(Object.entries(HIGHLIGHT_LANGUAGE_NAMES)).get(language) ?? language;
}

function definitionOf(category: HighlightCategory): string {
  return new Map(Object.entries(HIGHLIGHT_CATEGORY_DEFINITIONS)).get(category) ?? '';
}

/** What one image is, in numbers this service wrote: its candidate, its frames and the seconds they span. */
function imageLine(image: HighlightJudgeImage, index: number): string {
  const lead = `Image ${String(index + 1)} shows candidate ${image.candidateKey}:`;
  const seconds = `seconds ${second(image.startMs)} to ${second(image.endMs)}`;
  return image.kind === 'look'
    ? `${lead} a close look, a grid of ${String(image.frames)} frames read left to right, then top to bottom, spread evenly from the start to the end of the clip, ${seconds}.`
    : `${lead} a sweep sheet, a grid of ${String(image.frames)} frames read left to right, then top to bottom, evenly spaced in time, ${seconds}.`;
}

function header(
  allowed: readonly HighlightCategory[],
  language: Locale,
  images: readonly HighlightJudgeImage[],
): string {
  return [
    `${HIGHLIGHT_JUDGE_LANGUAGE_LINE} ${highlightLanguageName(language)}.`,
    HIGHLIGHT_JUDGE_CATEGORY_LINE,
    ...allowed.map((category) => `${category} = ${definitionOf(category)}`),
    ...images.map((image, index) => imageLine(image, index)),
  ].join('\n');
}

/** The most the system and user prompts may hold together, repair request included. */
export function highlightJudgeUserBudget(): number {
  return (
    HIGHLIGHT_JUDGE_MAX_PROMPT_CHARS -
    HIGHLIGHT_JUDGE_SYSTEM_PROMPT.length -
    HIGHLIGHT_MODEL_REPAIR_INSTRUCTION.length -
    HIGHLIGHT_JUDGE_PROMPT_SAFETY_CHARS
  );
}

export function buildHighlightJudgePrompt(request: {
  candidates: readonly HighlightStoredCandidate[];
  material: HighlightJudgeMaterial;
  allowed: readonly HighlightCategory[];
  language: Locale;
  brief: HighlightResearchBrief | null;
  userNote: string | null;
  images: readonly HighlightJudgeImage[];
  /** The source's length: a candidate that is all of it is marked WHOLE VIDEO. */
  durationMs: number;
}): string {
  const head = header(request.allowed, request.language, request.images);
  const note = cleanHighlightText(request.userNote ?? '', HIGHLIGHT_JUDGE_NOTE_MAX_CHARS);
  const topic = [
    'TOPIC_BRIEF:',
    renderHighlightJudgeBrief(request.brief),
    `USER_NOTE: ${note || '(none)'}`,
  ].join('\n');
  // The block's own delimiter lines and the joins are covered by the safety margin.
  const room = Math.max(0, highlightJudgeUserBudget() - head.length - topic.length - 100);
  const each = Math.floor(room / Math.max(1, request.candidates.length));
  const body = [
    topic,
    ...request.candidates.map((candidate) =>
      cutHighlightText(candidateBlock(candidate, request.material, each, request.durationMs), each),
    ),
  ].join('\n');
  return `${head}\n${streamDataBlock(body)}`;
}
