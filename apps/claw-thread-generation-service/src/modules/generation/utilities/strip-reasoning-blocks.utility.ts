import type { ReasoningStripped } from '../types/reasoning-stripped.types';
import {
  firstOpeningTagAt,
  lastClosingTag,
  removeReasoningBlocks,
} from './reasoning-tag-scan.utility';

/**
 * Removes `<think>...</think>` style blocks so the answer after them can be read. A closing tag
 * with no opening one (some servers drop the opening tag) ends everything before it; an opening
 * tag that never closes means the model ran out of output while still thinking, so nothing after
 * it is an answer. Linear in the reply (see `removeReasoningBlocks`).
 */
export function stripReasoningBlocks(text: string): ReasoningStripped {
  let answer = removeReasoningBlocks(text);
  const closing = lastClosingTag(answer);
  if (closing) answer = answer.slice(closing.end);
  const openingAt = firstOpeningTagAt(answer);
  return {
    answer: (openingAt >= 0 ? answer.slice(0, openingAt) : answer).trim(),
    unfinished: openingAt >= 0,
  };
}
