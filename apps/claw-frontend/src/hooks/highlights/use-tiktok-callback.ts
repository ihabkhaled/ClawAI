import { HIGHLIGHT_TIKTOK_CALLBACK_PATH } from '@/constants/highlight-tiktok.constants';
import { useHighlightOauthExchange } from '@/hooks/highlights/use-highlight-oauth-exchange';
import { useTranslation } from '@/lib/i18n';
import { highlightTiktokRepository } from '@/repositories/highlights/highlight-tiktok.repository';
import { queryKeys } from '@/repositories/shared/query-keys';
import type { UseTiktokCallbackResult } from '@/types/highlight-tiktok.types';
import { highlightRequestErrorMessage } from '@/utilities/highlight-format.utility';

/** TikTok sends the browser here. */
export function useTiktokCallback(): UseTiktokCallbackResult {
  const { t } = useTranslation();
  const exchange = useHighlightOauthExchange({
    path: HIGHLIGHT_TIKTOK_CALLBACK_PATH,
    queryKey: queryKeys.highlights.tiktokOauthCallback,
    accountsKey: queryKeys.highlights.tiktokAccounts(),
    exchange: (request) => highlightTiktokRepository.completeOauth(request),
  });

  return {
    t,
    state: exchange.state,
    nickname: exchange.data?.nickname ?? '',
    errorMessage:
      exchange.error === null
        ? ''
        : highlightRequestErrorMessage(exchange.error, t, 'highlights.tiktok.connectError'),
  };
}
