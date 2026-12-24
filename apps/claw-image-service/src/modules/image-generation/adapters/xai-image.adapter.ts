import { Logger } from '@nestjs/common';
import { declaredHost } from '@claw/shared-utilities';
import { httpPost } from '@common/utilities';

import { ImageFailureCode } from '../../../common/enums';
import { trimTrailingSlashes } from '../../../common/utilities/trailing-slash.utility';
import { grokImageSizeFor, grokQualityFor } from '../adapter.utilities/image-size.utility';
import {
  extractProviderErrorMessage,
  imageFailure,
  toImageProviderException,
} from '../adapter.utilities/provider-error.utility';
import { readXaiImage } from '../adapter.utilities/xai-image-response.utility';
import { XAI_EDIT_MAX_SOURCE_IMAGES } from '../constants/image-size.constants';
import { XAI_EDIT_PATH, XAI_IMAGE_TIMEOUT_MS } from '../constants/xai-image.constants';
import type { ImageProviderResponse } from '../types/image-generation.types';
import type { XaiImageEditInput, XaiImageOptions } from '../types/image-size.types';
import type {
  XaiImageEditRequest,
  XaiImageRequest,
  XaiImageResponse,
} from '../types/xai-image.types';

const logger = new Logger('XaiImageAdapter');

/**
 * One Grok Imagine image through xAI's dedicated image endpoint.
 *
 * Grok image models are NOT reachable through `/chat/completions` — xAI answers
 * that route with `invalid-argument: "The model grok-imagine-image is an image
 * model and is therefore not available on this endpoint"`, which is exactly the
 * error every Grok image request in chat used to show the user raw.
 *
 * `response_format: 'b64_json'` keeps the bytes in the response, so no second
 * download from an xAI blob host is needed and the only outbound host is the
 * connector's own base URL, declared to the SSRF guard below.
 *
 * `options` adds the size (`aspect_ratio`, `resolution`) and, on the one model
 * that has it, `quality`; without it the request is the plain text one.
 */
export const generateWithXai = async (
  baseUrl: string,
  apiKey: string,
  prompt: string,
  model: string,
  options: XaiImageOptions = {},
): Promise<ImageProviderResponse> => {
  const cleanBaseUrl = trimTrailingSlashes(baseUrl);
  const quality = grokQualityFor(model, options.quality);
  const body: XaiImageRequest = {
    model,
    prompt,
    n: 1,
    response_format: 'b64_json',
    ...grokImageSizeFor(options),
    ...(quality === undefined ? {} : { quality }),
  };
  logger.log(
    `generateWithXai: starting — model=${model} promptLen=${String(prompt.length)} aspect=${body.aspect_ratio ?? 'default'} resolution=${body.resolution ?? 'default'} quality=${quality ?? 'default'}`,
  );

  let response: XaiImageResponse;
  try {
    response = await httpPost<XaiImageResponse>(
      `${cleanBaseUrl}/images/generations`,
      body,
      { headers: { Authorization: `Bearer ${apiKey}` }, timeout: XAI_IMAGE_TIMEOUT_MS },
      declaredHost(cleanBaseUrl),
    );
  } catch (error: unknown) {
    logger.error(
      `generateWithXai: xAI refused model=${model} — ${extractProviderErrorMessage(error)}`,
    );
    throw toImageProviderException(error, 'xAI');
  }
  return readXaiImage(response, model);
};

/**
 * One Grok image EDIT: `POST /v1/images/edits`, JSON, one source picture as a
 * base64 data URI. The vendor page shows the request only with a public link, so
 * the data-URI body is not verified live. More than one picture is refused until
 * the multi-image field name is confirmed.
 */
export const editWithXai = async (input: XaiImageEditInput): Promise<ImageProviderResponse> => {
  if (input.references.length === 0 || input.references.length > XAI_EDIT_MAX_SOURCE_IMAGES) {
    throw imageFailure(ImageFailureCode.EDIT_UNAVAILABLE, 'xAI edit takes exactly one picture');
  }
  const [source] = input.references;
  const cleanBaseUrl = trimTrailingSlashes(input.baseUrl);
  const { aspect_ratio: aspectRatio } = grokImageSizeFor(input);
  const body: XaiImageEditRequest = {
    model: input.model,
    prompt: input.prompt,
    image: {
      type: 'image_url',
      url: `data:${source?.mimeType ?? ''};base64,${source?.base64 ?? ''}`,
    },
    ...(aspectRatio === undefined ? {} : { aspect_ratio: aspectRatio }),
  };
  logger.log(
    `editWithXai: starting — model=${input.model} promptLen=${String(input.prompt.length)}`,
  );
  let response: XaiImageResponse;
  try {
    response = await httpPost<XaiImageResponse>(
      `${cleanBaseUrl}${XAI_EDIT_PATH}`,
      body,
      { headers: { Authorization: `Bearer ${input.apiKey}` }, timeout: XAI_IMAGE_TIMEOUT_MS },
      declaredHost(cleanBaseUrl),
    );
  } catch (error: unknown) {
    logger.error(
      `editWithXai: xAI refused model=${input.model} — ${extractProviderErrorMessage(error)}`,
    );
    throw toImageProviderException(error, 'xAI');
  }
  return readXaiImage(response, input.model);
};
