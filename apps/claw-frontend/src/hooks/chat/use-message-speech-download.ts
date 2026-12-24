import { useMutation } from '@tanstack/react-query';

import { useLatestMessageSpeech } from '@/hooks/chat/use-latest-message-speech';
import { useMessageSpeechState } from '@/hooks/chat/use-message-speech-state';
import { useTranslation } from '@/lib/i18n';
import { messageSpeechRepository } from '@/repositories/chat/message-speech.repository';
import type { UseMessageSpeechDownloadReturn } from '@/types/message-speech.types';
import { logger } from '@/utilities';
import { saveSpeechSegment } from '@/utilities/message-speech-download.utility';

/**
 * Download for one reply's reading. The state is read once (free; it starts nothing); each stored part
 * is a file of its own and is saved in order.
 */
export function useMessageSpeechDownload(messageId: string): UseMessageSpeechDownloadReturn {
  const { t } = useTranslation();
  // Not while a start is in flight: an early read could overwrite what the start answers.
  const latest = useLatestMessageSpeech(messageId);
  const { state } = useMessageSpeechState(messageId, {
    enabled: !latest.isPending && !latest.isError,
    poll: false,
  });
  const segments = state?.segments ?? [];
  const { mutate, isPending, isError } = useMutation({
    mutationFn: async (): Promise<void> => {
      for (const segment of segments) {
        const blob = await messageSpeechRepository.getSegmentAudio(segment.fileId);
        saveSpeechSegment(blob, segment, segments.length);
      }
    },
    onError: (error: unknown) => {
      logger.warn({
        component: 'chat',
        action: 'speech-download-error',
        message: error instanceof Error ? error.message : 'download failed',
      });
    },
  });
  return {
    t,
    canDownload: segments.length > 0,
    isDownloading: isPending,
    hasFailed: isError,
    download: () => mutate(),
  };
}
