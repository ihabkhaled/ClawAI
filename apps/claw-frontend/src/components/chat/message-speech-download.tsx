'use client';

import { Download } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useMessageSpeechDownload } from '@/hooks/chat/use-message-speech-download';
import type { MessageSpeechPlayerProps } from '@/types/message-speech.types';

/** Saves the reading to the device. Renders nothing until there is audio to save. */
export function MessageSpeechDownload({
  messageId,
}: MessageSpeechPlayerProps): React.ReactElement | null {
  const { t, canDownload, isDownloading, hasFailed, download } =
    useMessageSpeechDownload(messageId);
  if (!canDownload) {
    return null;
  }
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={download}
        disabled={isDownloading}
        className="touch:min-h-11 h-8 gap-1 px-2 text-xs"
        data-testid="message-speech-download"
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        {t('common.download')}
      </Button>
      {hasFailed ? (
        <span role="alert" className="text-destructive text-xs break-words">
          {t('chat.speech.errors.playback')}
        </span>
      ) : null}
    </>
  );
}
