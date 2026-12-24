import { type Readable } from 'node:stream';

import { Logger } from '@nestjs/common';
import { declaredHost } from '@claw/shared-utilities';
import { httpGet, httpPost } from '@common/utilities';

import { VideoFailureCode } from '../../../common/enums';
import { downloadProviderMedia } from '../../image-generation/utilities/provider-media-download.utility';
import { openProviderClip } from '../utilities/video-clip-download.utility';
import { VIDEO_CONTENT_POLICY_MARKERS } from '../constants/video-failure.constants';
import { VIDEO_HEIGHT_PIXELS_DEFAULT } from '../constants/video-generation.constants';
import {
  OPENROUTER_VIDEO_DEAD_STATUSES,
  OPENROUTER_VIDEO_FALLBACK_LIMITS,
  OPENROUTER_VIDEO_LABEL,
  OPENROUTER_VIDEO_STATUS_COMPLETED,
} from '../constants/openrouter-video.constants';
import type {
  OpenrouterVideoLimits,
  OpenrouterVideoPollResponse,
  OpenrouterVideoStartResponse,
} from '../types/openrouter-video.types';
import type {
  VideoPollResult,
  VideoProviderClient,
  VideoProviderConfig,
  VideoStartRequest,
} from '../types/video-generation.types';
import {
  isPassingReadFailure,
  toVideoProviderException,
  videoFailure,
} from '../utilities/video-provider-error.utility';
import {
  isOpenrouterBudgetRefusal,
  isOpenrouterContentUrl,
  openrouterVideoAuthHeaders,
  openrouterVideoBase,
  openrouterVideoStartBody,
} from '../utilities/openrouter-video-wire.utility';

const logger = new Logger('OpenrouterVideoAdapter');

/**
 * OpenRouter video (`POST /videos`, poll, `GET /videos/{id}/content`), reached through the
 * OpenRouter chat connector's key. Not wired into the provider table: nothing calls
 * this client until the media settings switch `media.openrouterVideo.enabled` is read
 * by the caller that registers it. OpenRouter retries on no other provider and offers no zero
 * data retention for video, so the caller decides who may use it.
 *
 * The clip link comes from the job's `unsigned_urls`, fetched with the key; it is refused
 * unless it is the job's own content path on the connector's host.
 */
export const startOpenrouterVideo = async (
  config: VideoProviderConfig,
  request: VideoStartRequest,
  limits: OpenrouterVideoLimits = OPENROUTER_VIDEO_FALLBACK_LIMITS,
): Promise<string> => {
  logger.log(`start: model=${request.model} seconds=${String(request.durationSeconds)}`);
  const base = openrouterVideoBase(config);
  try {
    const response = await httpPost<OpenrouterVideoStartResponse>(
      `${base}/videos`,
      openrouterVideoStartBody(
        request,
        `${String(request.heightPixels ?? VIDEO_HEIGHT_PIXELS_DEFAULT)}p`,
      ),
      { headers: openrouterVideoAuthHeaders(config), timeout: limits.startTimeoutMs },
      declaredHost(base),
    );
    if (response.id === undefined || response.id.length === 0) {
      throw videoFailure(VideoFailureCode.NO_VIDEO_RETURNED, 'OpenRouter returned no job id');
    }
    return response.id;
  } catch (error: unknown) {
    if (isOpenrouterBudgetRefusal(error)) {
      throw videoFailure(
        VideoFailureCode.PROVIDER_QUOTA_EXCEEDED,
        'OpenRouter in-flight budget is full',
      );
    }
    throw toVideoProviderException(error, OPENROUTER_VIDEO_LABEL);
  }
};

export const pollOpenrouterVideo = async (
  config: VideoProviderConfig,
  jobId: string,
  limits: OpenrouterVideoLimits = OPENROUTER_VIDEO_FALLBACK_LIMITS,
): Promise<VideoPollResult> => {
  const base = openrouterVideoBase(config);
  let response: OpenrouterVideoPollResponse;
  try {
    response = await httpGet<OpenrouterVideoPollResponse>(
      `${base}/videos/${encodeURIComponent(jobId)}`,
      { headers: openrouterVideoAuthHeaders(config), timeout: limits.pollTimeoutMs },
      declaredHost(base),
    );
  } catch (error: unknown) {
    if (isPassingReadFailure(error)) {
      return { state: 'PENDING' };
    }
    throw toVideoProviderException(error, OPENROUTER_VIDEO_LABEL);
  }
  const status = (response.status ?? 'pending').toLowerCase();
  if (status === OPENROUTER_VIDEO_STATUS_COMPLETED) {
    const url = response.unsigned_urls?.[0];
    if (url === undefined || !isOpenrouterContentUrl(url, base)) {
      return {
        state: 'FAILED',
        code: VideoFailureCode.NO_VIDEO_RETURNED,
        detail: 'OpenRouter finished without a usable video link',
      };
    }
    return { state: 'DONE', downloadUrl: url };
  }
  if (OPENROUTER_VIDEO_DEAD_STATUSES.includes(status)) {
    const detail =
      typeof response.error === 'string'
        ? response.error
        : (response.error?.message ?? `OpenRouter reported the job as ${status}`);
    const blocked = VIDEO_CONTENT_POLICY_MARKERS.some((marker) =>
      detail.toLowerCase().includes(marker),
    );
    return {
      state: 'FAILED',
      code: blocked ? VideoFailureCode.CONTENT_REJECTED : VideoFailureCode.PROVIDER_FAILURE,
      detail,
    };
  }
  return { state: 'PENDING' };
};

export const downloadOpenrouterVideo = async (
  config: VideoProviderConfig,
  downloadUrl: string,
  limits: OpenrouterVideoLimits = OPENROUTER_VIDEO_FALLBACK_LIMITS,
): Promise<Buffer> => {
  const base = openrouterVideoBase(config);
  if (!isOpenrouterContentUrl(downloadUrl, base)) {
    throw videoFailure(VideoFailureCode.NO_VIDEO_RETURNED, 'OpenRouter clip link refused');
  }
  try {
    return await downloadProviderMedia(downloadUrl, {
      allowedHosts: declaredHost(base),
      allowPrivate: false,
      timeoutMs: limits.downloadTimeoutMs,
      maxBytes: limits.maxBytes,
      headers: openrouterVideoAuthHeaders(config),
    });
  } catch (error: unknown) {
    throw toVideoProviderException(error, OPENROUTER_VIDEO_LABEL);
  }
};

/** The same download as a stream, for the store step: written to a file as it arrives, never held whole. */
export const openOpenrouterVideo = async (
  config: VideoProviderConfig,
  downloadUrl: string,
  limits: OpenrouterVideoLimits = OPENROUTER_VIDEO_FALLBACK_LIMITS,
): Promise<Readable> => {
  const base = openrouterVideoBase(config);
  if (!isOpenrouterContentUrl(downloadUrl, base)) {
    throw videoFailure(VideoFailureCode.NO_VIDEO_RETURNED, 'OpenRouter clip link refused');
  }
  try {
    return await openProviderClip(downloadUrl, {
      allowedHosts: declaredHost(base),
      allowPrivate: false,
      timeoutMs: limits.downloadTimeoutMs,
      headers: openrouterVideoAuthHeaders(config),
    });
  } catch (error: unknown) {
    throw toVideoProviderException(error, OPENROUTER_VIDEO_LABEL);
  }
};

/** A client with the admin's limits bound in; the caller reads them from the media settings. */
export const createOpenrouterVideoClient = (
  limits: OpenrouterVideoLimits,
): VideoProviderClient => ({
  start: (config, request) => startOpenrouterVideo(config, request, limits),
  poll: (config, jobId) => pollOpenrouterVideo(config, jobId, limits),
  download: (config, url) => downloadOpenrouterVideo(config, url, limits),
  openDownload: (config, url) => openOpenrouterVideo(config, url, limits),
});
