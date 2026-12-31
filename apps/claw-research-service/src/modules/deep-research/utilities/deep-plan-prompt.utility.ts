import { dataBlock, promptLine } from '../../validation/utilities/claim-model-prompt.utility';
import type { ModelPrompt } from '../../validation/types/claim-model.types';
import {
  DEEP_GAP_SYSTEM,
  DEEP_PLAN_FOCUS_PROMPT_CHARS,
  DEEP_PLAN_SYSTEM,
  DEEP_PLAN_TOPIC_PROMPT_CHARS,
  deepLanguagesSystem,
} from '../constants/deep-planner.constants';
import type { ResearchJob } from '../../../generated/prisma';
import type { DeepOptionLanguageAsk } from '../types/deep-job-option.types';

/**
 * The planner reads the user's topic and focus and nothing else: no page text, no search result, no note. Both go
 * only between the nonce markers; the system text is fixed.
 */
export function planPrompt(job: Pick<ResearchJob, 'topic' | 'focus'>, nonce: string): ModelPrompt {
  return { system: DEEP_PLAN_SYSTEM, user: dataBlock(topicLinesOf(job), nonce) };
}

function topicLinesOf(job: Pick<ResearchJob, 'topic' | 'focus'>): string[] {
  return [
    `Topic: ${promptLine(job.topic.slice(0, DEEP_PLAN_TOPIC_PROMPT_CHARS))}`,
    ...(job.focus === null || job.focus.trim() === ''
      ? []
      : [`Focus: ${promptLine(job.focus.slice(0, DEEP_PLAN_FOCUS_PROMPT_CHARS))}`]),
  ];
}

/** The extra-language step reads what the planner reads, plus language tags. */
export function languagesPrompt(
  job: Pick<ResearchJob, 'topic' | 'focus'>,
  ask: DeepOptionLanguageAsk,
  nonce: string,
): ModelPrompt {
  return {
    system: deepLanguagesSystem(ask.languages, ask.queriesPerLanguage),
    user: dataBlock(
      [
        ...topicLinesOf(job),
        `Already searched: ${promptLine(ask.covered.join(', '))}`,
        ...(ask.wanted.length === 0
          ? []
          : [`Asked for by the owner: ${promptLine(ask.wanted.join(', '))}`]),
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
