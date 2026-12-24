import type {
  HighlightCreateTiktokPostsRequest,
  HighlightTiktokAccountsResponse,
  HighlightTiktokAccountView,
  HighlightTiktokCreatorInfoResponse,
  HighlightTiktokOauthCompleteRequest,
  HighlightTiktokOauthStartResponse,
  HighlightTiktokPostListResponse,
  HighlightTiktokPostView,
} from '@claw/shared-types';

import { HIGHLIGHT_API, HIGHLIGHT_IDEMPOTENCY_HEADER } from '@/constants/highlight.constants';
import { apiClient } from '@/services/shared/api-client';

/** The user's TikTok accounts and posts (ADR-314). The browser never receives a TikTok token. */
export const highlightTiktokRepository = {
  async listAccounts(): Promise<HighlightTiktokAccountsResponse> {
    const response = await apiClient.get<HighlightTiktokAccountsResponse>(
      HIGHLIGHT_API.TIKTOK_ACCOUNTS,
    );
    return response.data;
  },

  /** What TikTok says this creator may post right now. Asked every time the form opens. */
  async getCreatorInfo(accountId: string): Promise<HighlightTiktokCreatorInfoResponse> {
    const response = await apiClient.get<HighlightTiktokCreatorInfoResponse>(
      HIGHLIGHT_API.TIKTOK_CREATOR_INFO(accountId),
    );
    return response.data;
  },

  async startOauth(): Promise<HighlightTiktokOauthStartResponse> {
    const response = await apiClient.post<HighlightTiktokOauthStartResponse>(
      HIGHLIGHT_API.TIKTOK_OAUTH_START,
      {},
    );
    return response.data;
  },

  async completeOauth(
    input: HighlightTiktokOauthCompleteRequest,
  ): Promise<HighlightTiktokAccountView> {
    const response = await apiClient.post<HighlightTiktokAccountView>(
      HIGHLIGHT_API.TIKTOK_OAUTH_COMPLETE,
      input,
    );
    return response.data;
  },

  async disconnect(accountId: string): Promise<void> {
    await apiClient.delete<unknown>(HIGHLIGHT_API.TIKTOK_ACCOUNT(accountId));
  },

  async createPosts(
    jobId: string,
    input: HighlightCreateTiktokPostsRequest,
    idempotencyKey: string,
  ): Promise<HighlightTiktokPostListResponse> {
    const response = await apiClient.post<HighlightTiktokPostListResponse>(
      HIGHLIGHT_API.JOB_TIKTOK_POSTS(jobId),
      input,
      { headers: { [HIGHLIGHT_IDEMPOTENCY_HEADER]: idempotencyKey } },
    );
    return response.data;
  },

  /** Latest first. No `jobId` lists every post of the caller. */
  async listPosts(jobId: string | null): Promise<HighlightTiktokPostListResponse> {
    const response = await apiClient.get<HighlightTiktokPostListResponse>(
      HIGHLIGHT_API.TIKTOK_POSTS,
      jobId === null ? {} : { jobId },
    );
    return response.data;
  },

  async cancelPost(postId: string): Promise<HighlightTiktokPostView> {
    const response = await apiClient.post<HighlightTiktokPostView>(
      HIGHLIGHT_API.TIKTOK_POST_CANCEL(postId),
      {},
    );
    return response.data;
  },
};
