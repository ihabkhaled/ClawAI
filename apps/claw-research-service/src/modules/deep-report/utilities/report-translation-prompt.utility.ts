import {
  DEEP_TRANSLATION_OUTPUT_OVERHEAD_TOKENS,
  DEEP_TRANSLATION_OUTPUT_TOKENS_PER_CHAR,
  DEEP_TRANSLATION_SYSTEM_PROMPT,
} from '../constants/deep-report.constants';
import type { ModelPrompt } from '../../validation/types/claim-model.types';

export function translationPromptOf(locale: string, part: string): ModelPrompt {
  return {
    system: DEEP_TRANSLATION_SYSTEM_PROMPT,
    user: `Translate into the language with this BCP 47 tag: ${locale}\n<report_part>\n${part}\n</report_part>`,
  };
}

export function translationMaxOutputOf(part: string): number {
  return (
    part.length * DEEP_TRANSLATION_OUTPUT_TOKENS_PER_CHAR + DEEP_TRANSLATION_OUTPUT_OVERHEAD_TOKENS
  );
}
