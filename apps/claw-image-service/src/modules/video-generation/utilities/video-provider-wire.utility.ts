import { trimTrailingSlashes } from '../../../common/utilities/trailing-slash.utility';
import { VideoFailureCode } from '../../../common/enums';
import {
  MP4_BOX_HEADER_BYTES,
  MP4_MAX_PLAUSIBLE_SECONDS,
  OMNI_MAX_REFERENCE_IMAGES,
  OMNI_MAX_SECONDS,
  OMNI_MIN_SECONDS,
  OMNI_RESOLUTION_STEPS,
} from '../constants/omni-video.constants';
import { VIDEO_RESOLUTION } from '../constants/video-generation.constants';
import type {
  OmniInputPart,
  VeoInstance,
  VideoProviderConfig,
  VideoSourceImage,
  VideoStartRequest,
} from '../types/video-generation.types';
import { videoFailure } from './video-provider-error.utility';

/**
 * The Gemini API base: the connector may store the OpenAI-compat address
 * (`.../v1beta/openai`), which is not where Veo lives.
 */
export function veoBase(config: VideoProviderConfig): string {
  return trimTrailingSlashes(config.baseUrl).replace(/\/openai$/u, '');
}

export function veoBareModel(model: string): string {
  return model.replace(/^models\//u, '');
}

export function veoAuthHeaders(config: VideoProviderConfig): Record<string, string> {
  return { 'x-goog-api-key': config.apiKey };
}

export function xaiBase(config: VideoProviderConfig): string {
  return trimTrailingSlashes(config.baseUrl);
}

export function xaiAuthHeaders(config: VideoProviderConfig): Record<string, string> {
  return { Authorization: `Bearer ${config.apiKey}` };
}

/**
 * One Veo instance: the prompt, plus the source image as
 * `image.{bytesBase64Encoded, mimeType}` when given. `predictLongRunning`
 * rejects `inlineData` ("isn't supported by this model"): that is the
 * generateContent shape, not the Veo one.
 */
export function veoInstance(request: VideoStartRequest): VeoInstance {
  return request.sourceImage === undefined
    ? { prompt: request.prompt }
    : {
        prompt: request.prompt,
        image: {
          bytesBase64Encoded: request.sourceImage.base64,
          mimeType: request.sourceImage.mimeType,
        },
      };
}

/** The pictures sent with an Omni call: the source image first, then the references. */
export function omniImages(request: VideoStartRequest): VideoSourceImage[] {
  return [
    ...(request.sourceImage === undefined ? [] : [request.sourceImage]),
    ...(request.referenceImages ?? []),
  ];
}

/** `"3s"` to `"15s"`: the field Omni reads. A length outside its range is refused, never clamped. */
export function omniDurationField(seconds: number): string {
  const whole = Math.round(seconds);
  if (!Number.isFinite(seconds) || whole < OMNI_MIN_SECONDS || whole > OMNI_MAX_SECONDS) {
    throw videoFailure(
      VideoFailureCode.PROVIDER_REJECTED,
      `Omni makes ${String(OMNI_MIN_SECONDS)} to ${String(OMNI_MAX_SECONDS)} seconds per clip, not ${String(seconds)}`,
    );
  }
  return `${String(whole)}s`;
}

/** The Omni size name for a height in pixels; no height means the service default. */
export function omniResolution(heightPixels: number | undefined): string {
  return heightPixels === undefined
    ? VIDEO_RESOLUTION
    : (OMNI_RESOLUTION_STEPS.find((step) => heightPixels <= step.upTo)?.value ?? VIDEO_RESOLUTION);
}

export function omniResponseFormat(request: VideoStartRequest): {
  type: 'video';
  aspect_ratio: string;
  resolution: string;
  duration: string;
} {
  return {
    type: 'video',
    aspect_ratio: request.aspectRatio,
    resolution: omniResolution(request.heightPixels),
    duration: omniDurationField(request.durationSeconds),
  };
}

/**
 * Two or more pictures read as a first and last frame unless the task says they are
 * references, so several pictures always carry `reference_to_video`.
 */
export function omniGenerationConfig(
  request: VideoStartRequest,
): { video_config: { task: string } } | undefined {
  return omniImages(request).length > 1
    ? { video_config: { task: 'reference_to_video' } }
    : undefined;
}

/**
 * The Gemini Omni `input`: the prompt as text, or the pictures then the text. The length
 * rides in `response_format.duration`, not in the prompt.
 */
export function omniInput(request: VideoStartRequest): string | OmniInputPart[] {
  const images = omniImages(request);
  if (images.length > OMNI_MAX_REFERENCE_IMAGES) {
    throw videoFailure(
      VideoFailureCode.SOURCE_IMAGE_INVALID,
      `Omni takes at most ${String(OMNI_MAX_REFERENCE_IMAGES)} pictures`,
    );
  }
  return images.length === 0
    ? request.prompt
    : [
        ...images.map((image) => ({
          type: 'image',
          data: image.base64,
          mime_type: image.mimeType,
        })),
        { type: 'text', text: request.prompt },
      ];
}

function mp4Box(
  bytes: Buffer,
  start: number,
  end: number,
): { type: string; bodyStart: number; end: number } | undefined {
  if (start + MP4_BOX_HEADER_BYTES > end) return undefined;
  let size = bytes.readUInt32BE(start);
  let bodyStart = start + MP4_BOX_HEADER_BYTES;
  if (size === 1) {
    if (start + 16 > end) return undefined;
    size = Number(bytes.readBigUInt64BE(start + MP4_BOX_HEADER_BYTES));
    bodyStart = start + 16;
  } else if (size === 0) {
    size = end - start;
  }
  const boxEnd = start + size;
  return size < bodyStart - start || boxEnd > end
    ? undefined
    : { type: bytes.toString('latin1', start + 4, start + 8), bodyStart, end: boxEnd };
}

function findBox(
  bytes: Buffer,
  from: number,
  to: number,
  type: string,
): { bodyStart: number; end: number } | undefined {
  let at = from;
  while (at < to) {
    const box = mp4Box(bytes, at, to);
    if (box === undefined) return undefined;
    if (box.type === type) return box;
    at = box.end;
  }
  return undefined;
}

/**
 * The real length of an MP4 in whole seconds, read from its `moov/mvhd` header; undefined
 * when the header is missing, fragmented (zero length) or implausible. The vendor reply
 * carries no length, so the file itself is the only honest measure of what was made.
 */
export function mp4DurationSeconds(bytes: Buffer): number | undefined {
  const moov = findBox(bytes, 0, bytes.length, 'moov');
  const mvhd = moov === undefined ? undefined : findBox(bytes, moov.bodyStart, moov.end, 'mvhd');
  if (mvhd === undefined || mvhd.bodyStart + 4 > mvhd.end) return undefined;
  const version = bytes.readUInt8(mvhd.bodyStart);
  const timescaleAt = mvhd.bodyStart + (version === 1 ? 20 : 12);
  const durationAt = timescaleAt + 4;
  const lastByte = durationAt + (version === 1 ? 8 : 4);
  if (lastByte > mvhd.end) return undefined;
  const timescale = bytes.readUInt32BE(timescaleAt);
  const units =
    version === 1 ? Number(bytes.readBigUInt64BE(durationAt)) : bytes.readUInt32BE(durationAt);
  const seconds = timescale === 0 ? 0 : units / timescale;
  return seconds > 0 && seconds <= MP4_MAX_PLAUSIBLE_SECONDS
    ? Math.max(1, Math.round(seconds))
    : undefined;
}

/** xAI takes the source image as `image: {url}`; a base64 data URI is accepted there. */
export function xaiImageField(request: VideoStartRequest): { image?: { url: string } } {
  return request.sourceImage === undefined
    ? {}
    : {
        image: {
          url: `data:${request.sourceImage.mimeType};base64,${request.sourceImage.base64}`,
        },
      };
}
