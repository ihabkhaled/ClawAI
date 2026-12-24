import { VideoFailureCode } from '../../../common/enums';
import {
  XAI_VIDEO_ASPECT_RATIOS,
  XAI_VIDEO_BASE_HEIGHTS,
  XAI_VIDEO_MAX_SECONDS,
  XAI_VIDEO_MIN_SECONDS,
  XAI_VIDEO_MODEL_HEIGHTS,
} from '../constants/xai-video.constants';
import type { VideoStartRequest } from '../types/video-generation.types';
import { videoFailure } from './video-provider-error.utility';

/** A request xAI would turn down is refused here, before any call is made. */
export function refuseUnsupportedXaiRequest(request: VideoStartRequest, height: number): void {
  const seconds = request.durationSeconds;
  if (
    !Number.isInteger(seconds) ||
    seconds < XAI_VIDEO_MIN_SECONDS ||
    seconds > XAI_VIDEO_MAX_SECONDS
  ) {
    throw videoFailure(
      VideoFailureCode.PROVIDER_REJECTED,
      `length must be ${String(XAI_VIDEO_MIN_SECONDS)} to ${String(XAI_VIDEO_MAX_SECONDS)} seconds`,
    );
  }
  if (!XAI_VIDEO_ASPECT_RATIOS.includes(request.aspectRatio)) {
    throw videoFailure(VideoFailureCode.PROVIDER_REJECTED, 'shape not supported');
  }
  const heights = XAI_VIDEO_MODEL_HEIGHTS.get(request.model) ?? XAI_VIDEO_BASE_HEIGHTS;
  if (!heights.includes(height)) {
    throw videoFailure(VideoFailureCode.PROVIDER_REJECTED, 'picture size not supported');
  }
}
