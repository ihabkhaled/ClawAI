import {
  LYRIA_INSTRUMENTAL_INSTRUCTION,
  LYRIA_PROMPT_PART_SEPARATOR,
  LYRIA_STYLE_PREFIX,
} from '../constants/lyria-music.constants';
import type { LyriaMusicOptions } from '../types/lyria-music.types';

/** Style and the instrumental choice travel as plain words in the prompt; Lyria has no field for either. */
export function buildLyriaPrompt(prompt: string, options: LyriaMusicOptions): string {
  const style = options.style?.replaceAll(/\s+/gu, ' ').trim() ?? '';
  const parts = [prompt.trim()];
  if (style.length > 0) {
    parts.push(`${LYRIA_STYLE_PREFIX}${style}`);
  }
  if (options.instrumental === true) {
    parts.push(LYRIA_INSTRUMENTAL_INSTRUCTION);
  }
  return parts.join(LYRIA_PROMPT_PART_SEPARATOR);
}
