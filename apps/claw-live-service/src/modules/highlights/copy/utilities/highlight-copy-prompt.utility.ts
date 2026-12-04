// One copy call's user message: the clip's own speech and notes, the judges' reason, the source
// title and the research brief, all cleaned and inside the data block. A fact newer than the video
// (afterUpload or BREAKING) never reaches a title. No address is part of the material.

import { HIGHLIGHT_SPEECH_LINE_MAX_CHARS } from '../../contracts/constants/highlight-speech.constants';
import { highlightSpeechWithin } from '../../contracts/utilities/highlight-speech-window.utility';
import { streamDataBlock } from '../../../processing/utilities/stream-prompt.utility';
import type { HighlightResearchBrief } from '../../contracts/schemas/highlight-research-brief.schema';
import {
  cleanHighlightStyle,
  cleanHighlightText,
} from '../../research/utilities/highlight-untrusted-text.utility';
import {
  fitHighlightLines,
  highlightLanguageName,
  highlightSeenLines,
} from '../../selection/utilities/highlight-judge-prompt.utility';
import {
  HIGHLIGHT_COPY_BRIEF_ENTITIES,
  HIGHLIGHT_COPY_BRIEF_FACTS,
  HIGHLIGHT_COPY_BRIEF_MAX_CHARS,
  HIGHLIGHT_COPY_BRIEF_TERMS,
  HIGHLIGHT_COPY_MAX_PROMPT_CHARS,
  HIGHLIGHT_COPY_NOTE_PROMPT_MAX_CHARS,
  HIGHLIGHT_COPY_PROMPT_SAFETY_CHARS,
  HIGHLIGHT_COPY_REASON_PROMPT_MAX_CHARS,
  HIGHLIGHT_COPY_REQUEST_LINE_MAX_CHARS,
  HIGHLIGHT_COPY_SPEECH_SHARE,
  HIGHLIGHT_COPY_TITLE_PROMPT_MAX_CHARS,
} from '../constants/highlight-copy.constants';
import {
  HIGHLIGHT_COPY_LANGUAGE_LINE,
  HIGHLIGHT_COPY_STYLE_LINE,
  HIGHLIGHT_COPY_SYSTEM_PROMPT,
} from '../constants/highlight-copy-prompt.constants';
import type { HighlightCopyPromptInput } from '../types/highlight-copy.types';
import { HIGHLIGHT_MODEL_REPAIR_INSTRUCTION } from '../../contracts/constants/highlight-model-call.constants';

function renderBrief(brief: HighlightResearchBrief | null): string {
  if (brief === null) return '(none)';
  const facts = brief.facts.filter((fact) => !fact.afterUpload && fact.volatility !== 'BREAKING');
  const lines = [
    `${brief.category}: ${brief.topic}`,
    ...brief.entities
      .slice(0, HIGHLIGHT_COPY_BRIEF_ENTITIES)
      .map((entry) => `name ${entry.name} (${entry.kind}): ${entry.note}`),
    ...brief.glossary
      .slice(0, HIGHLIGHT_COPY_BRIEF_TERMS)
      .map((entry) => `term ${entry.term}: ${entry.meaning}`),
    ...facts.slice(0, HIGHLIGHT_COPY_BRIEF_FACTS).map((fact) => `fact: ${fact.claim}`),
  ];
  return fitHighlightLines(
    lines.map((item) => cleanHighlightText(item, HIGHLIGHT_COPY_REQUEST_LINE_MAX_CHARS)),
    HIGHLIGHT_COPY_BRIEF_MAX_CHARS,
  );
}

function clean(text: string | null, maxChars: number): string {
  return cleanHighlightText(text ?? '', maxChars) || '(none)';
}

/** The most the system and user prompts may hold together, repair request included. */
export function highlightCopyUserBudget(): number {
  return (
    HIGHLIGHT_COPY_MAX_PROMPT_CHARS -
    HIGHLIGHT_COPY_SYSTEM_PROMPT.length -
    HIGHLIGHT_MODEL_REPAIR_INSTRUCTION.length -
    HIGHLIGHT_COPY_PROMPT_SAFETY_CHARS
  );
}

export function buildHighlightCopyPrompt(input: HighlightCopyPromptInput): string {
  // Above the data block: it is the user's own request, limited to wording by the system prompt.
  const style = cleanHighlightStyle(input.styleInstructions);
  const head = [
    `${HIGHLIGHT_COPY_LANGUAGE_LINE} ${highlightLanguageName(input.language)}.`,
    ...(style === '' ? [] : [`${HIGHLIGHT_COPY_STYLE_LINE} ${style}`]),
    `Clip category: ${input.category}`,
    `Clip length: ${String(Math.round((input.endMs - input.startMs) / 1_000))} seconds`,
  ].join('\n');
  const facts = [
    `SOURCE_TITLE: ${clean(input.sourceTitle, HIGHLIGHT_COPY_TITLE_PROMPT_MAX_CHARS)}`,
    `USER_NOTE: ${clean(input.userNote, HIGHLIGHT_COPY_NOTE_PROMPT_MAX_CHARS)}`,
    `WHY_THIS_CLIP: ${clean(input.reason, HIGHLIGHT_COPY_REASON_PROMPT_MAX_CHARS)}`,
    'TOPIC_BRIEF:',
    renderBrief(input.brief),
  ].join('\n');
  // The block's delimiters and labels are covered by the safety margin.
  const room = Math.max(0, highlightCopyUserBudget() - head.length - facts.length - 100);
  const range = { startMs: input.startMs, endMs: input.endMs };
  const speech = fitHighlightLines(
    // Only what the clip itself says: the title and description must not describe anything else.
    input.material.speech.flatMap((line) => {
      // Overlap first: cleaning every line of a six-hour video is too slow.
      if (line.startMs >= range.endMs || line.endMs <= range.startMs) return [];
      const spoken = highlightSpeechWithin(
        {
          startMs: line.startMs,
          endMs: line.endMs,
          text: cleanHighlightText(line.text, HIGHLIGHT_SPEECH_LINE_MAX_CHARS),
        },
        range.startMs,
        range.endMs,
      );
      return spoken === null ? [] : [spoken.text];
    }),
    Math.floor(room * HIGHLIGHT_COPY_SPEECH_SHARE),
  );
  const notes = fitHighlightLines(
    highlightSeenLines(input.material, range),
    Math.max(0, room - speech.length),
  );
  const body = [facts, 'SPEECH:', speech || '(no speech)', 'NOTES:', notes || '(none)'].join('\n');
  return `${head}\n${streamDataBlock(body)}`;
}
