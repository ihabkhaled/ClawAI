import {
  HIGHLIGHT_MODEL_MAX_IMAGE_BYTES,
  HIGHLIGHT_MODEL_MAX_IMAGES,
  HIGHLIGHT_MODEL_MAX_SYSTEM_CHARS,
  HIGHLIGHT_MODEL_MAX_TOTAL_IMAGE_BYTES,
  HIGHLIGHT_MODEL_MAX_USER_CHARS,
} from '../../contracts/constants/highlight-limits.constants';
import type {
  HighlightModelImage,
  HighlightModelRequest,
} from '../../contracts/types/highlight-model.types';
import {
  HIGHLIGHT_JPEG_BASE64_PREFIX,
  HIGHLIGHT_MODEL_MAX_OUTPUT_TOKENS,
} from '../constants/highlight-models.constants';
import { HIGHLIGHT_MODEL_REQUEST_ID_MAX_CHARS } from '../../contracts/constants/highlight-model-call.constants';

/** The decoded size of a base64 string, from its length: nothing is decoded. */
export function highlightBase64Bytes(base64: string): number {
  let padding = 0;
  if (base64.endsWith('==')) padding = 2;
  else if (base64.endsWith('=')) padding = 1;
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

function assertImages(images: readonly HighlightModelImage[]): void {
  if (images.length > HIGHLIGHT_MODEL_MAX_IMAGES) {
    throw new RangeError('too many images on one model call');
  }
  let total = 0;
  for (const image of images) {
    const bytes = highlightBase64Bytes(image.base64);
    if (bytes > HIGHLIGHT_MODEL_MAX_IMAGE_BYTES) throw new RangeError('an image is too large');
    if (!image.base64.startsWith(HIGHLIGHT_JPEG_BASE64_PREFIX)) {
      throw new RangeError('only JPEG images are sent to a model');
    }
    total += bytes;
  }
  if (total > HIGHLIGHT_MODEL_MAX_TOTAL_IMAGE_BYTES) {
    throw new RangeError('the images are too large together');
  }
}

/** A request chat-service would refuse is a pipeline bug: refused before any money is reserved. */
export function assertHighlightModelRequest<TReply>(request: HighlightModelRequest<TReply>): void {
  const { requestId, prompt, maxOutputTokens, images } = request;
  if (requestId.length === 0 || requestId.length > HIGHLIGHT_MODEL_REQUEST_ID_MAX_CHARS) {
    throw new RangeError('a model request id must be 1 to 120 characters');
  }
  if (prompt.system.length === 0 || prompt.system.length > HIGHLIGHT_MODEL_MAX_SYSTEM_CHARS) {
    throw new RangeError('the system prompt is empty or too long');
  }
  if (prompt.user.length === 0 || prompt.user.length > HIGHLIGHT_MODEL_MAX_USER_CHARS) {
    throw new RangeError('the user prompt is empty or too long');
  }
  if (
    !Number.isInteger(maxOutputTokens) ||
    maxOutputTokens < 1 ||
    maxOutputTokens > HIGHLIGHT_MODEL_MAX_OUTPUT_TOKENS
  ) {
    throw new RangeError('maxOutputTokens is out of range');
  }
  assertImages(images);
}
