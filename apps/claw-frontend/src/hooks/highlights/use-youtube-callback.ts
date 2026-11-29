import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';

import { HIGHLIGHT_YOUTUBE_CALLBACK_PATH } from '@/constants/highlight.constants';
import { HighlightOauthCallbackState } from '@/enums/highlight.enum';
import { useTranslation } from '@/lib/i18n';
import { highlightYoutubeRepository } from '@/repositories/highlights/highlight-youtube.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseYoutubeCallbackResult } from '@/types/highlight.types';
import { highlightRequestErrorMessage } from '@/utilities/highlight-format.utility';
import { readHighlightOauthCallback } from '@/utilities/highlight-oauth.utility';

/**
 * Google sends the browser here. The code and state are read once, removed from the address bar at
 * once, and posted once with the user's token. The exchange is a query, not a mutation: a query keyed
 * on the state is sent once even when React mounts the effect twice, and its result is not lost.
 */
export function useYoutubeCallback(): UseYoutubeCallbackResult {
  const { t } = useTranslation();
  const client = useQueryClient();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [callback] = useState(() => readHighlightOauthCallback(searchParams));

  useEffect(() => {
    router.replace(HIGHLIGHT_YOUTUBE_CALLBACK_PATH);
  }, [router]);

  const exchange = useQuery({
    queryKey: queryKeys.highlights.oauthCallback(callback.request?.state ?? ''),
    queryFn: async () => {
      const account = await highlightYoutubeRepository.completeOauth(
        callback.request ?? { code: '', state: '' },
      );
      void client.invalidateQueries({ queryKey: queryKeys.highlights.youtubeAccounts() });
      return account;
    },
    enabled: callback.request !== null,
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  let state = callback.state;
  if (exchange.isSuccess) {
    state = HighlightOauthCallbackState.CONNECTED;
  } else if (exchange.isError) {
    state = HighlightOauthCallbackState.FAILED;
  }

  return {
    t,
    state,
    channelTitle: exchange.data?.channelTitle ?? '',
    errorMessage: exchange.isError
      ? highlightRequestErrorMessage(exchange.error, t, 'highlights.youtube.connectError')
      : '',
  };
}
