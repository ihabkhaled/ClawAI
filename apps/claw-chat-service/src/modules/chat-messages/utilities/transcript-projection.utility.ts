import { type ChatMessage, MessageRole } from '../../../generated/prisma';

import { MAX_CLIENT_INTENT_LENGTH } from '../constants/transcript-projection.constants';

function toPlainObject(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Projects one stored chat message into the shape the transcript shows.
 *
 * Purely presentational: the stored row keeps what the model needs, while the
 * transcript replaces a run's composed prompt with the words the user typed and
 * hides tool rows. The input message is never mutated; unchanged messages are
 * returned as-is.
 */
export function projectTranscriptMessage(message: ChatMessage): ChatMessage {
  const metadata = toPlainObject(message.metadata);
  if (!metadata) {
    return message;
  }

  if (!toPlainObject(metadata.runtimeV2)) {
    return message;
  }

  if (message.role === MessageRole.TOOL) {
    return {
      ...message,
      metadata: { ...metadata, transcriptHidden: true },
    };
  }

  const clientIntent = metadata.clientIntent;
  return message.role === MessageRole.USER &&
    typeof clientIntent === 'string' &&
    clientIntent.length > 0 &&
    clientIntent.length < MAX_CLIENT_INTENT_LENGTH
    ? { ...message, content: clientIntent }
    : message;
}
