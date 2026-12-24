import { HIGHLIGHT_YOUTUBE_CALLBACK_PATH } from '@/constants/highlight.constants';
import { useHighlightOauthExchange } from '@/hooks/highlights/use-highlight-oauth-exchange';
import { useTranslation } from '@/lib/i18n';
import { highlightYoutubeRepository } from '@/repositories/highlights/highlight-youtube.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseYoutubeCallbackResult } from '@/types/highlight.types';
import { highlightRequestErrorMessage } from '@/utilities/highlight-format.utility';

/** Google sends the browser here. */
export function useYoutubeCallback(): UseYoutubeCallbackResult {
  const { t } = useTranslation();
  const exchange = useHighlightOauthExchange({
    path: HIGHLIGHT_YOUTUBE_CALLBACK_PATH,
    queryKey: queryKeys.highlights.oauthCallback,
    accountsKey: queryKeys.highlights.youtubeAccounts(),
    exchange: (request) => highlightYoutubeRepository.completeOauth(request),
  });

  return {
    t,
    state: exchange.state,
    channelTitle: exchange.data?.channelTitle ?? '',
    errorMessage:
      exchange.error === null
        ? ''
        : highlightRequestErrorMessage(exchange.error, t, 'highlights.youtube.connectError'),
  };
}
