'use client';

import { MessageSpeechPlayback } from '@/components/chat/message-speech-playback';
import { MessageSpeechRequest } from '@/components/chat/message-speech-request';
import { useMessageSpeechOpenFlag } from '@/hooks/chat/use-message-speech-open-flag';
import type { MessageSpeechPlayerProps } from '@/types/message-speech.types';

/**
 * Where the read-aloud player goes under an assistant reply. The playback
 * itself mounts only while the player is open, so closing it (the button's
 * stop, or the player's own) unmounts it: polling stops, audio blobs are
 * revoked and playback ends — nothing keeps running for a closed player.
 *
 * When the user asked for a voice, the player is there before any press, waiting on Play: nothing is
 * made, played or charged until then.
 */
export function MessageSpeechPlayer({
  messageId,
  isRequested = false,
}: MessageSpeechPlayerProps): React.ReactElement | null {
  const { isOpen } = useMessageSpeechOpenFlag(messageId);
  if (isOpen) {
    return <MessageSpeechPlayback messageId={messageId} />;
  }
  return isRequested ? <MessageSpeechRequest messageId={messageId} /> : null;
}
