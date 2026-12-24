import { imageEditCapabilityOf } from '@claw/shared-utilities';

import { ImageFailureCode } from '../../../common/enums';
import { fitToLongestSide, openAiImageSizeFor } from '../adapter.utilities/image-size.utility';
import { imageFailure } from '../adapter.utilities/provider-error.utility';
import {
  FALLBACK_REFERENCE_MIME,
  GROK_MAX_PRICED_SIDE,
  OPENAI_IMAGE_SIZE_SQUARE,
} from '../constants/image-size.constants';
import { OPENAI_GPT_IMAGE_MODEL_PREFIX } from '../constants/image-payg.constants';
import type { ImageReferenceInput, ImageSizeInput } from '../types/image-size.types';
import type { ExecuteImageInput } from '../types/image-generation.types';
import { IMAGE_PROVIDER_GROK, IMAGE_PROVIDER_OPENAI } from '../../../common/constants';
import { sniffReferenceImageMime } from './image-reference-mime.utility';

/**
 * Every picture one attempt carries: the main reference first, then the extra ones, each with a
 * type (the stated one, else the one its bytes show, else PNG). Empty for a plain generation.
 */
export function collectImageReferences(
  params: Pick<
    ExecuteImageInput,
    'referenceImageBase64' | 'referenceImageMimeType' | 'additionalReferences'
  >,
): ImageReferenceInput[] {
  const all = [
    ...(params.referenceImageBase64 === undefined
      ? []
      : [{ base64: params.referenceImageBase64, mimeType: params.referenceImageMimeType }]),
    ...(params.additionalReferences ?? []),
  ];
  return all.map((reference) => ({
    base64: reference.base64,
    mimeType:
      reference.mimeType ?? sniffReferenceImageMime(reference.base64) ?? FALLBACK_REFERENCE_MIME,
  }));
}

/**
 * Refuses more pictures than the provider's adapter carries or than the admin setting
 * `media.image.referenceMax` allows, BEFORE any hold or call. Never cuts the list in silence:
 * a dropped picture would change what the user asked for.
 */
export function assertReferenceCount(provider: string, count: number, referenceMax: number): void {
  const adapterMax = imageEditCapabilityOf(provider)?.maxReferences ?? 0;
  const allowed = Math.min(adapterMax, referenceMax);
  if (count > allowed) {
    throw imageFailure(
      ImageFailureCode.TOO_MANY_REFERENCES,
      `${String(count)} pictures attached, at most ${String(allowed)} for ${provider}`,
    );
  }
}

/**
 * The size one provider is called with, from the size the user asked for (already kept inside
 * the admin maximum side):
 * - xAI: never above 1K, because only the 1K price is on file (`GROK_MAX_PRICED_SIDE`);
 * - OpenAI gpt-image: the nearest of the three sizes its price row was written for;
 * - everything else: as asked. An unset size stays unset, so a vendor that follows the
 *   reference's shape (Gemini) is not forced to a square.
 */
export function sizeForProvider(
  provider: string,
  model: string,
  size: ImageSizeInput,
): ImageSizeInput {
  if (provider === IMAGE_PROVIDER_GROK) {
    return fitToLongestSide(size, GROK_MAX_PRICED_SIDE);
  }
  if (provider === IMAGE_PROVIDER_OPENAI) {
    return model.toLowerCase().startsWith(OPENAI_GPT_IMAGE_MODEL_PREFIX)
      ? openAiImageSizeFor(size)
      : {
          width: size.width ?? OPENAI_IMAGE_SIZE_SQUARE.width,
          height: size.height ?? OPENAI_IMAGE_SIZE_SQUARE.height,
        };
  }
  return size;
}
