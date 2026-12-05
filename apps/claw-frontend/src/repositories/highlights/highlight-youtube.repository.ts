import type {
  HighlightYoutubeAccountsResponse,
  HighlightYoutubeAccountView,
  HighlightYoutubeOauthCompleteRequest,
  HighlightYoutubeOauthStartRequest,
  HighlightYoutubeOauthStartResponse,
  HighlightYoutubeVideosResponse,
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

  /** One page of the channel's own uploads; the server reads them from YouTube and keeps nothing. */
  async listVideos(
    accountId: string,
    cursor: string | null,
  ): Promise<HighlightYoutubeVideosResponse> {
    const response = await apiClient.get<HighlightYoutubeVideosResponse>(
      HIGHLIGHT_API.YOUTUBE_VIDEOS,
      { accountId, ...(cursor === null ? {} : { cursor }) },
    );
    return response.data;
  },

  /** One page of the channel's finished live streams, under the same rules. */
  async listLiveStreams(
    accountId: string,
    cursor: string | null,
  ): Promise<HighlightYoutubeVideosResponse> {
    const response = await apiClient.get<HighlightYoutubeVideosResponse>(
      HIGHLIGHT_API.YOUTUBE_LIVE_STREAMS,
      { accountId, ...(cursor === null ? {} : { cursor }) },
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
