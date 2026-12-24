import { Logger } from '@nestjs/common';

import { ImageFailureCode } from '../../../common/enums';
import { XAI_DEFAULT_IMAGE_MIME_TYPE } from '../constants/xai-image.constants';
import type { ImageProviderResponse } from '../types/image-generation.types';
import type { XaiImageResponse } from '../types/xai-image.types';
import { imageFailure } from './provider-error.utility';

const logger = new Logger('XaiImageAdapter');

/** The picture in an xAI answer, or a NO_IMAGE_RETURNED failure. */
export function readXaiImage(response: XaiImageResponse, model: string): ImageProviderResponse {
  const first = response.data?.[0];
  if (first?.b64_json === undefined && first?.url === undefined) {
    logger.error(`readXaiImage: model=${model} returned no image payload`);
    throw imageFailure(ImageFailureCode.NO_IMAGE_RETURNED, 'xAI returned no image payload');
  }
  const costTicks = response.usage?.cost_in_usd_ticks;
  logger.log(
    `readXaiImage: image returned — model=${model} hasBase64=${String(first.b64_json !== undefined)} costTicks=${String(costTicks ?? 'n/a')}`,
  );
  return {
    imageBase64: first.b64_json,
    imageUrl: first.url,
    revisedPrompt: first.revised_prompt,
    mimeType: first.mime_type ?? XAI_DEFAULT_IMAGE_MIME_TYPE,
    // Reconciliation only: the charge comes from the seeded per-image row.
    ...(costTicks === undefined ? {} : { providerCostTicks: costTicks }),
  };
}
