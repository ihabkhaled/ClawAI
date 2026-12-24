import { Logger } from '@nestjs/common';
import { declaredHost } from '@claw/shared-utilities';
import { httpGet } from '@common/utilities';

import { VideoFailureCode } from '../../../common/enums';
import { OMNI_JOB_PREFIX, OMNI_PENDING_STATUSES } from '../constants/omni-video.constants';
import { VIDEO_DOWNLOAD_TIMEOUT_MS } from '../constants/video-generation.constants';
import type {
  OmniInteractionResponse,
  VideoPollResult,
  VideoProviderConfig,
  VideoStartRequest,
} from '../types/video-generation.types';
import { videoFailure } from '../utilities/video-provider-error.utility';
import { OmniClipStore } from '../utilities/omni-clip-store.utility';
import {
  createInteraction,
  heldClipResult,
  holdClip,
  omniJobResult,
  omniReadFailure,
  videoPart,
} from '../utilities/omni-interaction.utility';
import {
  omniGenerationConfig,
  omniInput,
  omniResponseFormat,
  veoAuthHeaders,
  veoBareModel,
  veoBase,
} from '../utilities/video-provider-wire.utility';
import { downloadVeo } from './gemini-veo.adapter';

const logger = new Logger('GeminiOmniAdapter');

/**
 * Gemini Omni video through the Interactions API (`POST /interactions`), which replaced
 * Veo 3.1 (shut down 2026-10-22). `start` asks for a background job: Google answers at once
 * with an interaction id, the caller stores `omni-job:<id>` before waiting, and a restarted
 * service reads the same job again, so one film is bought once. Google does not document
 * background mode for Omni (read 2026-12-24): a 400 falls back to the blocking call, and a
 * reply that already carries the clip is kept as before (`omni:<uuid>`, a local file that a
 * restart loses). The asked length and size go in `response_format.duration` and
 * `.resolution`; the reply reports no length, so the clip's own MP4 header is measured.
 */
export const startOmni = async (
  config: VideoProviderConfig,
  request: VideoStartRequest,
): Promise<string> => {
  const model = veoBareModel(request.model);
  const responseFormat = omniResponseFormat(request);
  const generationConfig = omniGenerationConfig(request);
  logger.log(`start: model=${model} seconds=${String(request.durationSeconds)}`);
  const response = await createInteraction(config, {
    model,
    input: omniInput(request),
    response_format: responseFormat,
    ...(generationConfig === undefined ? {} : { generation_config: generationConfig }),
  });
  const data = videoPart(response)?.data;
  if (data !== undefined && data.length > 0) {
    return holdClip(Buffer.from(data, 'base64'));
  }
  if (response.id !== undefined && OMNI_PENDING_STATUSES.includes(response.status ?? '')) {
    return `${OMNI_JOB_PREFIX}${response.id}`;
  }
  throw videoFailure(VideoFailureCode.NO_VIDEO_RETURNED, 'Gemini returned no video');
};

/** Reads a background job. Its finished clip is written to the local store for the store step. */
export const pollOmniJob = async (
  config: VideoProviderConfig,
  operationId: string,
): Promise<VideoPollResult> => {
  const base = veoBase(config);
  const id = encodeURIComponent(operationId.slice(OMNI_JOB_PREFIX.length));
  try {
    const job = await httpGet<OmniInteractionResponse>(
      `${base}/interactions/${id}`,
      // The finished reply carries the whole clip, so it gets the download's time.
      { headers: veoAuthHeaders(config), timeout: VIDEO_DOWNLOAD_TIMEOUT_MS },
      declaredHost(base),
    );
    return await omniJobResult((uri) => downloadVeo(config, uri), job);
  } catch (error: unknown) {
    return omniReadFailure(error);
  }
};

export const pollOmni = (operationId: string): VideoPollResult => heldClipResult(operationId);

export const downloadOmni = (operationId: string): Buffer => {
  const bytes = OmniClipStore.take(operationId);
  if (bytes === undefined) {
    throw videoFailure(VideoFailureCode.NO_VIDEO_RETURNED, 'The finished clip is gone');
  }
  return bytes;
};
