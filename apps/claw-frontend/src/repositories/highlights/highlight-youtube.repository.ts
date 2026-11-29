import type {
  HighlightYoutubeAccountsResponse,
  HighlightYoutubeAccountView,
  HighlightYoutubeOauthCompleteRequest,
  HighlightYoutubeOauthStartRequest,
  HighlightYoutubeOauthStartResponse,
} from '@claw/shared-types';

import { HIGHLIGHT_API } from '@/constants/highlight.constants';
import { apiClient } from '@/services/shared/api-client';

/** The user's linked YouTube channels. The browser never receives a Google token. */
export const highlightYoutubeRepository = {
  async listAccounts(): Promise<HighlightYoutubeAccountsResponse> {
    const response = await apiClient.get<HighlightYoutubeAccountsResponse>(
      HIGHLIGHT_API.YOUTUBE_ACCOUNTS,
    );
    return response.data;
  },

  async startOauth(
    input: HighlightYoutubeOauthStartRequest,
  ): Promise<HighlightYoutubeOauthStartResponse> {
    const response = await apiClient.post<HighlightYoutubeOauthStartResponse>(
      HIGHLIGHT_API.YOUTUBE_OAUTH_START,
      input,
    );
    return response.data;
  },

  async completeOauth(
    input: HighlightYoutubeOauthCompleteRequest,
  ): Promise<HighlightYoutubeAccountView> {
    const response = await apiClient.post<HighlightYoutubeAccountView>(
      HIGHLIGHT_API.YOUTUBE_OAUTH_COMPLETE,
      input,
    );
    return response.data;
  },

  async disconnect(accountId: string): Promise<void> {
    await apiClient.delete<unknown>(HIGHLIGHT_API.YOUTUBE_ACCOUNT(accountId));
  },
};
