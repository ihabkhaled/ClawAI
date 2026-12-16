import { type InfiniteData, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useCallback } from 'react';

import { useTranslation } from '@/lib/i18n';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { MessagesListResponse, SpeechUploadHints } from '@/types';
import { buildSttContext, resolveSttLanguageHint } from '@/utilities/speech-hints.utility';

/**
 * Language and background for a voice or video upload, read at the moment of upload from what the screen already
 * holds. A surface with no thread (Compare, the labs) sends the language only.
 */
export function useSpeechUploadHints(): (mimeType: string) => SpeechUploadHints | undefined {
  const { locale } = useTranslation();
  const queryClient = useQueryClient();
  const threadId = useParams<{ threadId?: string }>()?.threadId;

  return useCallback(
    (mimeType: string): SpeechUploadHints | undefined => {
      if (!mimeType.startsWith('audio/') && !mimeType.startsWith('video/')) {
        return undefined;
      }
      const cached =
        threadId === undefined
          ? undefined
          : queryClient.getQueryData<InfiniteData<MessagesListResponse>>(
              queryKeys.threads.messagesInfinite(threadId),
            );
      const sttLanguageHint = resolveSttLanguageHint(
        locale,
        typeof navigator === 'undefined' ? [] : navigator.languages,
      );
      const sttContext = buildSttContext(cached?.pages[0]?.data ?? []);
      if (sttLanguageHint === undefined && sttContext === undefined) {
        return undefined;
      }
      return {
        ...(sttLanguageHint === undefined ? {} : { sttLanguageHint }),
        ...(sttContext === undefined ? {} : { sttContext }),
      };
    },
    [locale, queryClient, threadId],
  );
}
