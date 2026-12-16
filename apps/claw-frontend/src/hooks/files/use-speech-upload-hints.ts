import { type InfiniteData, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'next/navigation';
import { useCallback } from 'react';

import { useTranslation } from '@/lib/i18n';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { ChatThread, MessagesListResponse, SpeechUploadHints } from '@/types';
import { isLocalOnlyRoutingMode } from '@/utilities/local-model-scope.utility';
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
      const thread =
        threadId === undefined
          ? undefined
          : queryClient.getQueryData<ChatThread>(queryKeys.threads.detail(threadId));
      // The words of a local-only or privacy-first thread never go to a cloud model. An unknown mode counts as one.
      const cached =
        thread === undefined || isLocalOnlyRoutingMode(thread.routingMode)
          ? undefined
          : queryClient.getQueryData<InfiniteData<MessagesListResponse>>(
              queryKeys.threads.messagesInfinite(thread.id),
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
