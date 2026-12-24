import { HttpStatus } from '@nestjs/common';

import { type ImageMaskRefusalCode } from '../../../common/enums';
import {
  IMAGE_MASK_CODES,
  IMAGE_MASK_FILE_ID_METADATA_KEY,
  IMAGE_MASK_REFUSAL_METADATA_TYPE,
  IMAGE_MASK_REFUSAL_TEXT_BY_CODE,
  IMAGE_REFUSAL_TEXT_WITH_MAX,
} from '../constants/image-mask-refusal.constants';
import type { ImageMaskRefusalNotice, LlmResponse } from '../types/execution.types';

/** The mask file id stored on a USER message's metadata, or undefined. */
export function readMaskFileId(metadata: unknown): string | undefined {
  if (typeof metadata !== 'object' || metadata === null) return undefined;
  const value = new Map(Object.entries(metadata)).get(IMAGE_MASK_FILE_ID_METADATA_KEY);
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

/**
 * The refusal code in an image-service 422 (mask, too many pictures) or 503 (pictures
 * switched off) body, or undefined for any other response. image-service's exception
 * filter sends the machine code as `code`.
 */
export function readImageMaskRefusalCode(
  status: number,
  data: unknown,
): ImageMaskRefusalCode | undefined {
  if (
    status !== Number(HttpStatus.UNPROCESSABLE_ENTITY) &&
    status !== Number(HttpStatus.SERVICE_UNAVAILABLE)
  ) {
    return undefined;
  }
  if (typeof data !== 'object' || data === null || !('code' in data)) return undefined;
  const code = data.code;
  return typeof code === 'string' && IMAGE_MASK_CODES.includes(code)
    ? (code as ImageMaskRefusalCode)
    : undefined;
}

/** The `max` image-service sends with a refusal that has a limit, or undefined. */
export function readImageRefusalMax(data: unknown): number | undefined {
  if (typeof data !== 'object' || data === null || !('max' in data)) return undefined;
  const max = data.max;
  return typeof max === 'number' && Number.isInteger(max) && max >= 0 ? max : undefined;
}

/** The `metadata` a stored message carries so the chat shows the translated refusal instead of its text. */
export function imageMaskRefusalMetaPart(
  refusal: ImageMaskRefusalNotice | undefined,
): Record<string, unknown> {
  if (refusal === undefined) return {};
  const { code, max, afterResult } = refusal;
  return {
    type: IMAGE_MASK_REFUSAL_METADATA_TYPE,
    maskRefusalCode: code,
    ...(max === undefined ? {} : { refusalMax: max }),
    ...(afterResult === true ? { refusalAfterResult: true } : {}),
  };
}

/**
 * The reply a refused picture request gets when image-service refuses the mask: a finished
 * assistant message carrying the code, so the chat renders a translated notice
 * instead of a generic failure or a spinner.
 */
export function imageMaskRefusalResponse(
  code: ImageMaskRefusalCode,
  provider: string,
  model: string,
  startTime: number,
  usedFallback: boolean,
  max?: number,
): LlmResponse {
  const textWithMax = max === undefined ? undefined : IMAGE_REFUSAL_TEXT_WITH_MAX.get(code);
  return {
    content:
      max !== undefined && textWithMax
        ? textWithMax(max)
        : (IMAGE_MASK_REFUSAL_TEXT_BY_CODE.get(code) ?? ''),
    provider,
    model,
    latencyMs: Date.now() - startTime,
    finishReason: 'stop',
    usedFallback,
    imageMaskRefusal: max === undefined ? { code } : { code, max },
  };
}
