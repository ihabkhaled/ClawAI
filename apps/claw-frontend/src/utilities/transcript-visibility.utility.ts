import type { ChatMessage } from '@/types';

/** False only for a row chat-service marked as internal to a coding-agent run. */
export function isVisibleTranscriptMessage(message: ChatMessage): boolean {
  return message.metadata?.['transcriptHidden'] !== true;
}
