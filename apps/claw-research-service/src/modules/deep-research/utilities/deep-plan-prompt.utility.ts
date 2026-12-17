import { dataBlock, promptLine } from '../../validation/utilities/claim-model-prompt.utility';
import type { ModelPrompt } from '../../validation/types/claim-model.types';
import {
  DEEP_GAP_SYSTEM,
  DEEP_PLAN_FOCUS_PROMPT_CHARS,
  DEEP_PLAN_SYSTEM,
  DEEP_PLAN_TOPIC_PROMPT_CHARS,
} from '../constants/deep-planner.constants';
import type { ResearchJob } from '../../../generated/prisma';

/**
 * The planner reads the user's topic and focus and nothing else: no page text, no search result, no note. Both go
 * only between the nonce markers; the system text is fixed.
 */
export function planPrompt(job: Pick<ResearchJob, 'topic' | 'focus'>, nonce: string): ModelPrompt {
  return {
    system: DEEP_PLAN_SYSTEM,
    user: dataBlock(
      [
        `Topic: ${promptLine(job.topic.slice(0, DEEP_PLAN_TOPIC_PROMPT_CHARS))}`,
        ...(job.focus === null || job.focus.trim() === ''
          ? []
          : [`Focus: ${promptLine(job.focus.slice(0, DEEP_PLAN_FOCUS_PROMPT_CHARS))}`]),
      ],
      nonce,
    ),
  };
}

/** The gap step sees only the weak sub-questions (words that came from the user's own topic), never a note or a page. */
export function gapPrompt(weak: readonly string[], nonce: string): ModelPrompt {
  return {
    system: DEEP_GAP_SYSTEM,
    user: dataBlock(
      weak.map((question, index) => `Sub-question ${String(index + 1)}: ${promptLine(question)}`),
      nonce,
    ),
  };
}
