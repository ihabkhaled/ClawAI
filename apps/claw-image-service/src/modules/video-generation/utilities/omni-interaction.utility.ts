import { HttpStatus, Logger } from '@nestjs/common';
import { declaredHost } from '@claw/shared-utilities';
import { httpPost } from '@common/utilities';

import { VideoFailureCode } from '../../../common/enums';
import { readProviderHttpStatus } from '../../image-generation/adapter.utilities/provider-error.utility';
import { OMNI_PENDING_STATUSES } from '../constants/omni-video.constants';
import { VIDEO_OMNI_REQUEST_TIMEOUT_MS } from '../constants/video-generation.constants';
import type {
  OmniInteractionResponse,
  VideoPollResult,
  VideoProviderConfig,
} from '../types/video-generation.types';
import { OmniClipStore } from './omni-clip-store.utility';
import { isPassingReadFailure, toVideoProviderException } from './video-provider-error.utility';
import { mp4DurationSeconds, veoAuthHeaders, veoBase } from './video-provider-wire.utility';

const logger = new Logger('OmniInteraction');

/** Background first; a refused request (400, nothing billed) is asked again the blocking way. */
export async function createInteraction(
  config: VideoProviderConfig,
  body: Record<string, unknown>,
): Promise<OmniInteractionResponse> {
  const base = veoBase(config);
  const post = (payload: Record<string, unknown>): Promise<OmniInteractionResponse> =>
    httpPost<OmniInteractionResponse>(
      `${base}/interactions`,
      payload,
      { headers: veoAuthHeaders(config), timeout: VIDEO_OMNI_REQUEST_TIMEOUT_MS },
      declaredHost(base),
    );
  try {
    return await post({ ...body, background: true });
  } catch (error: unknown) {
    if (readProviderHttpStatus(error) !== Number(HttpStatus.BAD_REQUEST)) {
      throw toVideoProviderException(error, 'Gemini');
    }
    logger.warn('start: background refused, using the blocking call');
  }
  try {
    return await post(body);
  } catch (error: unknown) {
    throw toVideoProviderException(error, 'Gemini');
  }
}

export async function omniJobResult(
  download: (uri: string) => Promise<Buffer>,
  job: OmniInteractionResponse,
): Promise<VideoPollResult> {
  const status = job.status ?? '';
  if (OMNI_PENDING_STATUSES.includes(status)) {
    return { state: 'PENDING' };
  }
  if (status !== 'completed') {
    return {
      state: 'FAILED',
      code: VideoFailureCode.PROVIDER_FAILURE,
      detail: `Gemini job ended ${status}`,
    };
  }
  const part = videoPart(job);
  if (part?.data !== undefined && part.data.length > 0) {
    return heldClipResult(holdClip(Buffer.from(part.data, 'base64')));
  }
  if (part?.uri !== undefined) {
    return heldClipResult(holdClip(await download(part.uri)));
  }
  return {
    state: 'FAILED',
    code: VideoFailureCode.NO_VIDEO_RETURNED,
    detail: 'Gemini finished without a video',
  };
}

/**
 * A job Google will not give back (a 4xx other than a rate limit) is over. Anything else is a
 * bad moment: the film is paid, so ask again until the job's own deadline.
 */
export function omniReadFailure(error: unknown): VideoPollResult {
  const status = readProviderHttpStatus(error);
  if (isPassingReadFailure(error)) {
    logger.warn(`poll: could not read the job (status=${String(status)}), asking again`);
    return { state: 'PENDING' };
  }
  return {
    state: 'FAILED',
    code: VideoFailureCode.NO_VIDEO_RETURNED,
    detail: `The job can no longer be read (${String(status)})`,
  };
}

export function videoPart(
  response: OmniInteractionResponse,
): { data?: string; uri?: string } | undefined {
  return (response.steps ?? [])
    .filter((step) => step.type === 'model_output')
    .flatMap((step) => step.content ?? [])
    .find((part) => part.type === 'video');
}

export function holdClip(bytes: Buffer): string {
  return OmniClipStore.put(bytes, mp4DurationSeconds(bytes));
}

export function heldClipResult(operationId: string): VideoPollResult {
  if (!OmniClipStore.has(operationId)) {
    return {
      state: 'FAILED',
      code: VideoFailureCode.NO_VIDEO_RETURNED,
      detail: 'The finished clip is no longer held by this service',
    };
  }
  const durationSeconds = OmniClipStore.lengthOf(operationId);
  return durationSeconds === undefined
    ? { state: 'DONE', downloadUrl: operationId }
    : { state: 'DONE', downloadUrl: operationId, durationSeconds };
}
