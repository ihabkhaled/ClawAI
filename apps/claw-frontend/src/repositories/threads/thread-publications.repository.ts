import type { ThreadGenerationProgress, ThreadGenerationRetryRequest } from '@claw/shared-types';

import { THREAD_COMMENTS_PAGE_SIZE } from '@/constants/thread-community.constants';
import type { ThreadPublicationReaction } from '@/enums/thread-publication-reaction.enum';
import { apiClient } from '@/services/shared/api-client';
import type {
  ThreadCommentNode,
  ThreadCommentLocation,
  ThreadCommentPage,
  ThreadReactionCounts,
  ThreadReplyPage,
} from '@/types/thread-community.types';
import type { ThreadServerExportFormat } from '@/types/thread-export.types';
import type { ThreadRetryResponse } from '@/types/thread-generation-progress.types';
import type { ThreadListPage, ThreadListQuery } from '@/types/thread-list.types';
import type {
  OwnedThreadPublication,
  ThreadPublicationExport,
  ThreadRevisionRequestResult,
  ThreadRevisionReviewState,
  ThreadSafetyResolutionRequest,
  ThreadSafetyResolutionResult,
  ThreadGenerationState,
  ThreadPublicationChangeRequest,
  ThreadPublicationChangeRequestResolution,
  ResolveThreadPublicationChangeRequest,
  PublicThreadPublication,
  ThreadChangeRequester,
  ThreadMyChangeRequest,
  ThreadReactionSummary,
  ThreadReportReason,
  ThreadViewerOwnership,
} from '@/types/thread-publication.types';
import type { ThreadGenerationRequest } from '@/utilities/thread-generation-request.utility';
import type { ThreadRevisionRequest } from '@/utilities/thread-revision-request.utility';

type StartGenerationResponse = { publicationId: string; jobId: string; status: string };
type CancelGenerationResponse = { publicationId: string; status: 'CANCEL_REQUESTED' };
type PublicReportRequest = {
  commentId?: string;
  reason: ThreadReportReason;
  details?: string;
};

export const threadPublicationsRepository = {
  async getPublic(slug: string, lang: string | null = null): Promise<PublicThreadPublication> {
    const response = await apiClient.get<PublicThreadPublication>(
      `/thread-publications/public/${encodeURIComponent(slug)}`,
      lang === null ? undefined : { lang },
    );
    return response.data;
  },
  /** Counts one human view. Signed-in readers use the authenticated route. */
  async recordPublicView(
    slug: string,
    isAuthenticated: boolean,
  ): Promise<Pick<PublicThreadPublication, 'viewCount' | 'readerCount'>> {
    const route = isAuthenticated ? 'reader-view' : 'view';
    const response = await apiClient.post<
      Pick<PublicThreadPublication, 'viewCount' | 'readerCount'>
    >(`/thread-publications/public/${encodeURIComponent(slug)}/${route}`);
    return response.data;
  },
  async listPublicComments(slug: string, page: number): Promise<ThreadCommentPage> {
    const response = await apiClient.get<ThreadCommentPage>(
      `/thread-publications/public/${encodeURIComponent(slug)}/comments`,
      { page: String(page), pageSize: String(THREAD_COMMENTS_PAGE_SIZE) },
    );
    return response.data;
  },
  async locatePublicComment(slug: string, commentId: string): Promise<ThreadCommentLocation> {
    const response = await apiClient.get<ThreadCommentLocation>(
      `/thread-publications/public/${encodeURIComponent(slug)}/comments/by-id/${encodeURIComponent(commentId)}`,
    );
    return response.data;
  },
  async listPublicReplies(
    slug: string,
    rootId: string,
    cursor: string | null,
  ): Promise<ThreadReplyPage> {
    const response = await apiClient.get<ThreadReplyPage>(
      `/thread-publications/public/${encodeURIComponent(slug)}/comments/${encodeURIComponent(rootId)}/replies`,
      { limit: String(THREAD_COMMENTS_PAGE_SIZE), ...(cursor ? { cursor } : {}) },
    );
    return response.data;
  },
  async setCommentReaction(
    slug: string,
    commentId: string,
    value: ThreadPublicationReaction,
  ): Promise<ThreadReactionCounts> {
    const response = await apiClient.put<ThreadReactionCounts>(
      `/thread-publications/public/${encodeURIComponent(slug)}/comments/${encodeURIComponent(commentId)}/reaction`,
      { value },
    );
    return response.data;
  },
  async removeCommentReaction(slug: string, commentId: string): Promise<ThreadReactionCounts> {
    const response = await apiClient.delete<ThreadReactionCounts>(
      `/thread-publications/public/${encodeURIComponent(slug)}/comments/${encodeURIComponent(commentId)}/reaction`,
    );
    return response.data;
  },
  async getPublicReactionSummary(slug: string): Promise<ThreadReactionSummary> {
    const response = await apiClient.get<ThreadReactionSummary>(
      `/thread-publications/public/${encodeURIComponent(slug)}/reactions`,
    );
    return response.data;
  },
  async addPublicComment(
    slug: string,
    request: { content: string; parentId?: string },
  ): Promise<ThreadCommentNode> {
    const response = await apiClient.post<ThreadCommentNode>(
      `/thread-publications/public/${encodeURIComponent(slug)}/comments`,
      request,
    );
    return response.data;
  },
  async setPublicReaction(
    slug: string,
    request: { value: ThreadPublicationReaction },
  ): Promise<ThreadReactionSummary> {
    const response = await apiClient.post<ThreadReactionSummary>(
      `/thread-publications/public/${encodeURIComponent(slug)}/reactions`,
      request,
    );
    return response.data;
  },
  async removePublicReaction(slug: string): Promise<ThreadReactionSummary> {
    const response = await apiClient.delete<ThreadReactionSummary>(
      `/thread-publications/public/${encodeURIComponent(slug)}/reactions`,
    );
    return response.data;
  },
  async requestPublicChange(slug: string, request: { suggestion: string }): Promise<void> {
    await apiClient.post(
      `/thread-publications/public/${encodeURIComponent(slug)}/change-requests`,
      {
        ...request,
      },
    );
  },
  async reportPublicPublication(slug: string, request: PublicReportRequest): Promise<void> {
    await apiClient.post(
      `/thread-publications/public/${encodeURIComponent(slug)}/reports`,
      request,
    );
  },
  async listMine(): Promise<OwnedThreadPublication[]> {
    const response = await apiClient.get<OwnedThreadPublication[]>('/thread-publications/mine');
    return response.data;
  },
  /** One page of the owner's Threads with search and status filter (the Threads list page). */
  async listMinePage(query: ThreadListQuery): Promise<ThreadListPage> {
    const response = await apiClient.get<ThreadListPage>('/thread-publications/mine/page', {
      page: String(query.page),
      pageSize: String(query.pageSize),
      status: query.status,
      ...(query.q === '' ? {} : { q: query.q }),
    });
    return response.data;
  },
  async startGeneration(request: ThreadGenerationRequest): Promise<StartGenerationResponse> {
    const response = await apiClient.post<StartGenerationResponse>(
      '/thread-publications/generations',
      request,
    );
    return response.data;
  },
  async getGenerationState(publicationId: string): Promise<ThreadGenerationState> {
    const response = await apiClient.get<ThreadGenerationState>(
      `/thread-publications/${encodeURIComponent(publicationId)}/generation-state`,
    );
    return response.data;
  },
  async cancelGeneration(publicationId: string): Promise<CancelGenerationResponse> {
    const response = await apiClient.post<CancelGenerationResponse>(
      `/thread-publications/${encodeURIComponent(publicationId)}/cancel-generation`,
      {},
    );
    return response.data;
  },
  /** Owner-only. Anyone else, and an unknown id, gets 404. */
  async getGenerationProgress(publicationId: string): Promise<ThreadGenerationProgress> {
    const response = await apiClient.get<ThreadGenerationProgress>(
      `/thread-publications/${encodeURIComponent(publicationId)}/generation-progress`,
    );
    return response.data;
  },
  async retryGeneration(
    publicationId: string,
    request: ThreadGenerationRetryRequest,
  ): Promise<ThreadRetryResponse> {
    const response = await apiClient.post<ThreadRetryResponse>(
      `/thread-publications/${encodeURIComponent(publicationId)}/retry-generation`,
      request,
    );
    return response.data;
  },
  async deletePublication(publicationId: string): Promise<void> {
    await apiClient.delete(`/thread-publications/${encodeURIComponent(publicationId)}`);
  },
  async publish(publicationId: string): Promise<void> {
    await apiClient.post(`/thread-publications/${encodeURIComponent(publicationId)}/publish`, {});
  },
  async editRevision(
    publicationId: string,
    request: ThreadRevisionRequest,
  ): Promise<ThreadRevisionRequestResult> {
    const response = await apiClient.post<ThreadRevisionRequestResult>(
      `/thread-publications/${encodeURIComponent(publicationId)}/revisions`,
      request,
    );
    return response.data;
  },
  async resolveSafety(
    publicationId: string,
    request: ThreadSafetyResolutionRequest,
  ): Promise<ThreadSafetyResolutionResult> {
    const response = await apiClient.post<ThreadSafetyResolutionResult>(
      `/thread-publications/${encodeURIComponent(publicationId)}/safety-resolution`,
      request,
    );
    return response.data;
  },
  async getRevisionReviewState(
    publicationId: string,
    revisionId: string,
  ): Promise<ThreadRevisionReviewState> {
    const response = await apiClient.get<ThreadRevisionReviewState>(
      `/thread-publications/${encodeURIComponent(publicationId)}/revisions/${encodeURIComponent(revisionId)}/revalidation-state`,
    );
    return response.data;
  },
  async listChangeRequests(publicationId: string): Promise<ThreadPublicationChangeRequest[]> {
    const response = await apiClient.get<ThreadPublicationChangeRequest[]>(
      `/thread-publications/${encodeURIComponent(publicationId)}/change-requests`,
    );
    return response.data;
  },
  /** Who the signed-in reader is to this public Thread. Only the owner learns more than `isOwner: false`. */
  async getPublicViewer(slug: string): Promise<ThreadViewerOwnership> {
    const response = await apiClient.get<ThreadViewerOwnership>(
      `/thread-publications/public/${encodeURIComponent(slug)}/viewer`,
    );
    return response.data;
  },
  /** The people whose suggestion was accepted or applied; never pending or declined ones. */
  async listPublicChangeCredits(slug: string): Promise<ThreadChangeRequester[]> {
    const response = await apiClient.get<ThreadChangeRequester[]>(
      `/thread-publications/public/${encodeURIComponent(slug)}/change-requests/credits`,
    );
    return response.data;
  },
  async listMyChangeRequests(): Promise<ThreadMyChangeRequest[]> {
    const response = await apiClient.get<ThreadMyChangeRequest[]>(
      '/thread-publications/change-requests/mine',
    );
    return response.data;
  },
  async resolveChangeRequest(
    publicationId: string,
    requestId: string,
    request: ResolveThreadPublicationChangeRequest,
  ): Promise<ThreadPublicationChangeRequestResolution> {
    const response = await apiClient.post<ThreadPublicationChangeRequestResolution>(
      `/thread-publications/${encodeURIComponent(publicationId)}/change-requests/${encodeURIComponent(requestId)}`,
      request,
    );
    return response.data;
  },
  async export(
    publicationId: string,
    format: ThreadServerExportFormat,
  ): Promise<ThreadPublicationExport> {
    const response = await apiClient.get<ThreadPublicationExport>(
      `/thread-publications/${encodeURIComponent(publicationId)}/export`,
      { format },
    );
    return response.data;
  },
  async unpublish(publicationId: string): Promise<void> {
    await apiClient.post(`/thread-publications/${encodeURIComponent(publicationId)}/unpublish`, {});
  },
};
