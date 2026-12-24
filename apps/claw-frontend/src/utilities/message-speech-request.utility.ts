import { MediaGenerationKind } from '@/enums/media-generation-kind.enum';
import type { MediaGenerationView } from '@/types/media-generation.types';

/**
 * Whether this reply answers a request to hear it (`metadata.turnIntent.kind`, written by chat-service).
 * A reply that already carries an audio card has its own player.
 */
export function asksForSpokenReply(
  metadata: Record<string, unknown> | null,
  items: readonly MediaGenerationView[],
): boolean {
  const intent = metadata?.['turnIntent'];
  return (
    typeof intent === 'object' &&
    intent !== null &&
    Reflect.get(intent, 'kind') === 'AUDIO_SPEECH' &&
    !items.some((item) => item.kind === MediaGenerationKind.AUDIO)
  );
}
