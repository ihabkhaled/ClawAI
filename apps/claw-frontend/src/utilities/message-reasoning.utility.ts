import { MS_PER_SECOND } from '@/constants/thread-generation-progress.constants';
import type { ChatMessage } from '@/types';

/**
 * The chain of thought stored with an assistant message, if any.
 *
 * Reasoning used to exist only in the live stream: visible while the answer was
 * generating, gone the moment the page was refreshed. It is now persisted onto
 * the message, so a thread reopened the next day still shows how the answer was
 * reached.
 *
 * Returns null rather than an empty string for "none", so a caller can branch on
 * presence without also having to think about whitespace.
 */
export function getStoredReasoning(message: ChatMessage): string | null {
  const stored = message.metadata?.['reasoning'];
  if (typeof stored !== 'string') {
    return null;
  }
  const trimmed = stored.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * The measured thinking time in whole seconds, or null when unknown. Under half a second reads as null:
 * the panel never says "0 seconds".
 */
export function getStoredReasoningSeconds(message: ChatMessage): number | null {
  const stored = message.metadata?.['reasoningDurationMs'];
  if (typeof stored !== 'number' || !Number.isFinite(stored)) {
    return null;
  }
  const seconds = Math.round(stored / MS_PER_SECOND);
  return seconds > 0 ? seconds : null;
}
