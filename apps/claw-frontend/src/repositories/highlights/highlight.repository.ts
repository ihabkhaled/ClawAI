import type {
  HighlightAttestRightsRequest,
  HighlightClipEditRequest,
  HighlightClipListResponse,
  HighlightClipView,
  HighlightConfigResponse,
  HighlightCreateJobPublicationsRequest,
  HighlightCreateJobRequest,
  HighlightCreateUploadRequest,
  HighlightCreateUploadResponse,
  HighlightCreatePublicationRequest,
  HighlightEstimateRequest,
  HighlightEstimateResponse,
  HighlightJobDetail,
  HighlightJobListResponse,
  HighlightMaybeListResponse,
  HighlightMediaTokenRequest,
  HighlightMediaTokenResponse,
  HighlightModelAdmissionView,
  HighlightModelEligibilityResponse,
  HighlightModelRef,
  HighlightPickMaybeRequest,
  HighlightProbeRequest,
  HighlightProbeResponse,
  HighlightResumeJobRequest,
  HighlightRetryDraftResponse,
  HighlightRetryPublicationRequest,
  HighlightUpdateClipRequest,
  HighlightUploadView,
  HighlightVisibility,
} from '@claw/shared-types';

import { HIGHLIGHT_UPLOAD_CONTENT_TYPE } from '@/constants/highlight-upload.constants';
import {
  HIGHLIGHT_API,
  HIGHLIGHT_IDEMPOTENCY_HEADER,
  HIGHLIGHT_JOB_PAGE_SIZE,
  HIGHLIGHT_PROBE_REQUEST_TIMEOUT_MS,
} from '@/constants/highlight.constants';
import type { HighlightsPageTab } from '@/enums/highlights-page-tab.enum';
import { apiClient } from '@/services/shared/api-client';
import type { ApiClientRequestOptions } from '@/types';
import { chunkHighlightModelRefs } from '@/utilities/highlight-eligibility.utility';

/** Highlight Studio user API (`/api/v1/highlights`). One function per endpoint. */
export const highlightRepository = {
  async getConfig(): Promise<HighlightConfigResponse> {
    const response = await apiClient.get<HighlightConfigResponse>(HIGHLIGHT_API.CONFIG);
    return response.data;
  },

  async probeSource(input: HighlightProbeRequest): Promise<HighlightProbeResponse> {
    const response = await apiClient.post<HighlightProbeResponse>(HIGHLIGHT_API.PROBE, input, {
      timeout: HIGHLIGHT_PROBE_REQUEST_TIMEOUT_MS,
    });
    return response.data;
  },

  /** A video file as the source of a job (ADR-254): make room, send the parts, complete, read. */
  async createUpload(
    input: HighlightCreateUploadRequest,
    options?: ApiClientRequestOptions,
  ): Promise<HighlightCreateUploadResponse> {
    const response = await apiClient.post<HighlightCreateUploadResponse>(
      HIGHLIGHT_API.UPLOADS,
      input,
      options,
    );
    return response.data;
  },

  /** One part of the file, as raw bytes (never base64, never JSON). */
  async sendUploadChunk(
    uploadId: string,
    index: number,
    bytes: Blob,
    signal?: AbortSignal,
  ): Promise<HighlightUploadView> {
    const response = await apiClient.postRaw<HighlightUploadView>(
      HIGHLIGHT_API.UPLOAD_CHUNK(uploadId, index),
      bytes,
      { 'Content-Type': HIGHLIGHT_UPLOAD_CONTENT_TYPE },
      signal,
    );
    return response.data;
  },

  async completeUpload(uploadId: string, signal?: AbortSignal): Promise<HighlightUploadView> {
    const response = await apiClient.post<HighlightUploadView>(
      HIGHLIGHT_API.UPLOAD_COMPLETE(uploadId),
      {},
      { signal },
    );
    return response.data;
  },

  async getUpload(uploadId: string, signal?: AbortSignal): Promise<HighlightUploadView> {
    const response = await apiClient.get<HighlightUploadView>(
      HIGHLIGHT_API.UPLOAD(uploadId),
      undefined,
      { signal },
    );
    return response.data;
  },

  /** Idempotent: an upload that is gone is done. */
  async cancelUpload(uploadId: string): Promise<void> {
    await apiClient.delete<unknown>(HIGHLIGHT_API.UPLOAD(uploadId));
  },

  async estimate(
    input: HighlightEstimateRequest,
    options?: ApiClientRequestOptions,
  ): Promise<HighlightEstimateResponse> {
    const response = await apiClient.post<HighlightEstimateResponse>(
      HIGHLIGHT_API.ESTIMATES,
      input,
      options,
    );
    return response.data;
  },

  /** Which of these models the server accepts as judges for this user, in requests of 200. */
  async checkModelEligibility(
    models: readonly HighlightModelRef[],
  ): Promise<HighlightModelAdmissionView[]> {
    // One part that fails must not empty the list: it is asked once more, then left out.
    const ask = async (chunk: HighlightModelRef[]): Promise<HighlightModelAdmissionView[]> => {
      const send = async (): Promise<HighlightModelAdmissionView[]> => {
        const response = await apiClient.post<HighlightModelEligibilityResponse>(
          HIGHLIGHT_API.MODEL_ELIGIBILITY,
          { models: chunk },
        );
        return response.data.models;
      };
      return send().catch(send);
    };
    const parts = await Promise.allSettled(chunkHighlightModelRefs(models).map(ask));
    const answered = parts.flatMap((part) => (part.status === 'fulfilled' ? [part.value] : []));
    const failed = parts.find((part) => part.status === 'rejected');
    if (failed !== undefined && answered.length === 0) {
      throw failed.reason;
    }
    return answered.flat();
  },

  async createJob(
    input: HighlightCreateJobRequest,
    idempotencyKey: string,
  ): Promise<HighlightJobDetail> {
    const response = await apiClient.post<HighlightJobDetail>(HIGHLIGHT_API.JOBS, input, {
      headers: { [HIGHLIGHT_IDEMPOTENCY_HEADER]: idempotencyKey },
    });
    return response.data;
  },

  /**
   * `scope` narrows to only in-progress (`ACTIVE`) or only finished/failed/cancelled (`PREVIOUS`)
   * jobs; omitted keeps the old back-compat behaviour of every job. `search` matches title,
   * platform or status server-side.
   */
  async listJobs(
    cursor: string | null,
    scope?: HighlightsPageTab,
    search?: string,
    limit: number = HIGHLIGHT_JOB_PAGE_SIZE,
  ): Promise<HighlightJobListResponse> {
    const response = await apiClient.get<HighlightJobListResponse>(HIGHLIGHT_API.JOBS, {
      limit: String(limit),
      ...(cursor === null ? {} : { cursor }),
      ...(scope === undefined ? {} : { scope }),
      ...(search === undefined ? {} : { search }),
    });
    return response.data;
  },

  async getJob(jobId: string): Promise<HighlightJobDetail> {
    const response = await apiClient.get<HighlightJobDetail>(HIGHLIGHT_API.JOB(jobId));
    return response.data;
  },

  /** What the wizard is filled with to run an unsuccessful job again. Creates nothing. */
  async getRetryDraft(jobId: string): Promise<HighlightRetryDraftResponse> {
    const response = await apiClient.get<HighlightRetryDraftResponse>(
      HIGHLIGHT_API.JOB_RETRY_DRAFT(jobId),
    );
    return response.data;
  },

  async cancelJob(jobId: string): Promise<void> {
    await apiClient.post<unknown>(HIGHLIGHT_API.JOB_CANCEL(jobId), {});
  },

  /** Queues the same failed job again; the engine keeps what was finished. A 409 or 422 means: use the wizard. */
  async continueJob(jobId: string): Promise<HighlightJobDetail> {
    const response = await apiClient.post<HighlightJobDetail>(
      HIGHLIGHT_API.JOB_CONTINUE(jobId),
      {},
    );
    return response.data;
  },

  async resumeJob(jobId: string, input: HighlightResumeJobRequest): Promise<void> {
    await apiClient.post<unknown>(HIGHLIGHT_API.JOB_RESUME(jobId), input);
  },

  async attestRights(jobId: string, input: HighlightAttestRightsRequest): Promise<void> {
    await apiClient.post<unknown>(HIGHLIGHT_API.JOB_RIGHTS(jobId), input);
  },

  /** Accepted with 202; the job disappears when the server has removed it. */
  async deleteJob(jobId: string): Promise<void> {
    await apiClient.delete<unknown>(HIGHLIGHT_API.JOB(jobId));
  },

  async listClips(jobId: string): Promise<HighlightClipListResponse> {
    const response = await apiClient.get<HighlightClipListResponse>(HIGHLIGHT_API.JOB_CLIPS(jobId));
    return response.data;
  },

  /** The moments below the quality bar that could fill the places the job has left. */
  async listMaybes(jobId: string): Promise<HighlightMaybeListResponse> {
    const response = await apiClient.get<HighlightMaybeListResponse>(
      HIGHLIGHT_API.JOB_MAYBES(jobId),
    );
    return response.data;
  },

  /** Makes one maybe into a clip (202, idempotent); it is rendered and paid like any clip. */
  async pickMaybe(
    jobId: string,
    candidateId: string,
    input: HighlightPickMaybeRequest,
  ): Promise<HighlightClipView> {
    const response = await apiClient.post<HighlightClipView>(
      HIGHLIGHT_API.JOB_MAYBE_PICK(jobId, candidateId),
      input,
    );
    return response.data;
  },

  /** Asks for a new cut of a clip; it is rendered in the background (ADR-280). */
  async recutClip(clipId: string, input: HighlightClipEditRequest): Promise<HighlightClipView> {
    const response = await apiClient.post<HighlightClipView>(
      HIGHLIGHT_API.CLIP_EDITS(clipId),
      input,
    );
    return response.data;
  },

  async updateClip(clipId: string, input: HighlightUpdateClipRequest): Promise<HighlightClipView> {
    const response = await apiClient.patch<HighlightClipView>(HIGHLIGHT_API.CLIP(clipId), input);
    return response.data;
  },

  async deleteClip(clipId: string): Promise<void> {
    await apiClient.delete<unknown>(HIGHLIGHT_API.CLIP(clipId));
  },

  async createMediaToken(
    clipId: string,
    input: HighlightMediaTokenRequest,
  ): Promise<HighlightMediaTokenResponse> {
    const response = await apiClient.post<HighlightMediaTokenResponse>(
      HIGHLIGHT_API.CLIP_MEDIA_TOKENS(clipId),
      input,
    );
    return response.data;
  },

  async publishClip(
    clipId: string,
    input: HighlightCreatePublicationRequest,
    idempotencyKey: string,
  ): Promise<void> {
    await apiClient.post<unknown>(HIGHLIGHT_API.CLIP_PUBLICATIONS(clipId), input, {
      headers: { [HIGHLIGHT_IDEMPOTENCY_HEADER]: idempotencyKey },
    });
  },

  async publishJob(
    jobId: string,
    input: HighlightCreateJobPublicationsRequest,
    idempotencyKey: string,
  ): Promise<void> {
    await apiClient.post<unknown>(HIGHLIGHT_API.JOB_PUBLICATIONS(jobId), input, {
      headers: { [HIGHLIGHT_IDEMPOTENCY_HEADER]: idempotencyKey },
    });
  },

  async cancelPublication(publicationId: string): Promise<void> {
    await apiClient.post<unknown>(HIGHLIGHT_API.PUBLICATION_CANCEL(publicationId), {});
  },

  async retryPublication(
    publicationId: string,
    input: HighlightRetryPublicationRequest,
  ): Promise<void> {
    await apiClient.post<unknown>(HIGHLIGHT_API.PUBLICATION_RETRY(publicationId), input);
  },

  async setPublicationVisibility(
    publicationId: string,
    visibility: HighlightVisibility,
  ): Promise<void> {
    await apiClient.post<unknown>(HIGHLIGHT_API.PUBLICATION_VISIBILITY(publicationId), {
      visibility,
    });
  },
};
