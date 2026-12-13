// The per-clip research call's user message: the clip's category, the topic, the clip's own words
// and the numbered web sources, all cleaned and inside the data block. No address is part of the
// material, and the whole message stays inside HIGHLIGHT_CLIP_RESEARCH_PROMPT_CHARS.

import { streamDataBlock } from '../../../processing/utilities/stream-prompt.utility';
import { HIGHLIGHT_MODEL_REPAIR_INSTRUCTION } from '../../contracts/constants/highlight-model-call.constants';
import type { HighlightBriefSource } from '../../research/types/highlight-research-stage.types';
import { cleanHighlightText } from '../../research/utilities/highlight-untrusted-text.utility';
import { fitHighlightLines } from '../../selection/utilities/highlight-judge-prompt.utility';
import {
  HIGHLIGHT_CLIP_RESEARCH_PROMPT_CHARS,
  HIGHLIGHT_CLIP_RESEARCH_SAFETY_CHARS,
  HIGHLIGHT_CLIP_RESEARCH_SPEECH_CHARS,
  HIGHLIGHT_CLIP_RESEARCH_TOPIC_CHARS,
} from '../constants/highlight-clip-research.constants';
import { HIGHLIGHT_CLIP_RESEARCH_SYSTEM_PROMPT } from '../constants/highlight-clip-research-prompt.constants';

/** The most the user prompt may hold: the system prompt and a repair request still fit. */
export function highlightClipResearchUserBudget(): number {
  return (
    HIGHLIGHT_CLIP_RESEARCH_PROMPT_CHARS -
    HIGHLIGHT_CLIP_RESEARCH_SYSTEM_PROMPT.length -
    HIGHLIGHT_MODEL_REPAIR_INSTRUCTION.length -
    HIGHLIGHT_CLIP_RESEARCH_SAFETY_CHARS
  );
}

/** The first lines that can fit, cleaned: the rest of a long clip is never read. */
function cleanedLines(lines: readonly string[], maxChars: number): string[] {
  const kept: string[] = [];
  let used = 0;
  for (const line of lines) {
    if (used >= maxChars) break;
    const clean = cleanHighlightText(line, maxChars);
    if (clean === '') continue;
    kept.push(clean);
    used += clean.length + 1;
  }
  return kept;
}

export function buildHighlightClipResearchPrompt(input: {
  category: string;
  topic: string | null;
  spoken: readonly string[];
  sources: readonly HighlightBriefSource[];
}): string {
  const head = `Clip category: ${cleanHighlightText(input.category, 40)}`;
  const topic = cleanHighlightText(input.topic ?? '', HIGHLIGHT_CLIP_RESEARCH_TOPIC_CHARS);
  const speech = fitHighlightLines(
    cleanedLines(input.spoken, HIGHLIGHT_CLIP_RESEARCH_SPEECH_CHARS),
    HIGHLIGHT_CLIP_RESEARCH_SPEECH_CHARS,
  );
  const lines = [`TOPIC: ${topic || '(none)'}`, `CLIP_SPEECH: ${speech || '(no speech)'}`];
  // The block's delimiters and labels are covered by the safety margin.
  const room = Math.max(
    0,
    highlightClipResearchUserBudget() - head.length - lines.join('\n').length - 100,
  );
  const sources = fitHighlightLines(
    input.sources.map(
      (source) =>
        `[${source.ref}] ${cleanHighlightText(source.text, HIGHLIGHT_CLIP_RESEARCH_PROMPT_CHARS)}`,
    ),
    room,
  );
  return `${head}\n${streamDataBlock([...lines, sources].join('\n'))}`;
}
