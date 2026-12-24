'use client';

import { Play } from 'lucide-react';

import { MessageSpeechDownload } from '@/components/chat/message-speech-download';
import { Button } from '@/components/ui/button';
import { useMessageSpeech } from '@/hooks/chat/use-message-speech';
import type { MessageSpeechPlayerProps } from '@/types/message-speech.types';

/**
 * The player of a reply the user asked to hear, before it is played: Play, and Download when the audio
 * was already made. Play starts the same reading the speaker icon starts (a stored one replays free).
 */
export function MessageSpeechRequest({ messageId }: MessageSpeechPlayerProps): React.ReactElement {
  const { t, isUnavailable, label, toggle } = useMessageSpeech(messageId);
  return (
    <section
      aria-label={t('chat.speech.playerLabel')}
      className="bg-card text-card-foreground flex w-full max-w-full min-w-0 flex-wrap items-center gap-2 rounded-lg border p-2"
      data-testid="message-speech-request"
    >
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={toggle}
        disabled={isUnavailable}
        className="touch:min-h-11 h-8 gap-1 px-2 text-xs"
        data-testid="message-speech-request-play"
      >
        <Play className="h-3.5 w-3.5" aria-hidden="true" />
        {t('chat.speech.play')}
      </Button>
      <MessageSpeechDownload messageId={messageId} />
      <p className="text-muted-foreground min-w-0 text-xs break-words">
        {isUnavailable ? label : t('chat.speech.playerLabel')}
      </p>
    </section>
  );
}
