import { TokenUsageSource } from '@claw/shared-types';

import {
  INTERNAL_GENERATE_BASE64_PATTERN,
  INTERNAL_GENERATE_JPEG_BASE64_PREFIX,
  INTERNAL_GENERATE_MAX_IMAGE_BASE64_CHARS,
  INTERNAL_GENERATE_MAX_IMAGE_BYTES,
  INTERNAL_GENERATE_MAX_TOTAL_IMAGE_BYTES,
} from '../constants/internal-generate.constants';
import type { LlmResponse, OllamaChatMessage, OpenAiChatMessage } from '../types/execution.types';
import type {
  InternalGenerateImage,
  PreparedInternalGenerate,
} from '../types/internal-generate.types';

/** The decoded size of a base64 string, from its length: nothing is decoded. */
export function base64DecodedBytes(base64: string): number {
  let padding = 0;
  if (base64.endsWith('==')) {
    padding = 2;
  } else if (base64.endsWith('=')) {
    padding = 1;
  }
  return Math.max(0, Math.floor((base64.length * 3) / 4) - padding);
}

/**
 * Why these images are refused, or null. The length is checked before the pattern scan: zod runs a
 * refinement even after `.max()` failed, so this must stay cheap on any input.
 */
export function internalGenerateImagesViolation(
  images: readonly InternalGenerateImage[],
): string | null {
  let total = 0;
  for (const { base64 } of images) {
    if (base64.length > INTERNAL_GENERATE_MAX_IMAGE_BASE64_CHARS) {
      return 'An image is larger than 300 KB';
    }
    const bytes = base64DecodedBytes(base64);
    if (bytes > INTERNAL_GENERATE_MAX_IMAGE_BYTES) {
      return 'An image is larger than 300 KB';
    }
    if (
      base64.length % 4 !== 0 ||
      !base64.startsWith(INTERNAL_GENERATE_JPEG_BASE64_PREFIX) ||
      !INTERNAL_GENERATE_BASE64_PATTERN.test(base64)
    ) {
      return 'Every image must be a base64 JPEG';
    }
    total += bytes;
  }
  return total > INTERNAL_GENERATE_MAX_TOTAL_IMAGE_BYTES
    ? 'The images are larger than 3 MB together'
    : null;
}

/** Native Ollama: the images ride beside the user message as bare base64. */
export function buildInternalGenerateOllamaMessages(
  prepared: Pick<PreparedInternalGenerate, 'systemPrompt' | 'userPrompt' | 'images'>,
): OllamaChatMessage[] {
  const images = prepared.images.map((image) => image.base64);
  return [
    { role: 'system', content: prepared.systemPrompt },
    { role: 'user', content: prepared.userPrompt, ...(images.length > 0 ? { images } : {}) },
  ];
}

/** OpenAI-compatible: the images are `image_url` data parts after the text. */
export function buildInternalGenerateOpenAiMessages(
  prepared: Pick<PreparedInternalGenerate, 'systemPrompt' | 'userPrompt' | 'images'>,
): OpenAiChatMessage[] {
  const content: OpenAiChatMessage['content'] =
    prepared.images.length === 0
      ? prepared.userPrompt
      : [
          { type: 'text', text: prepared.userPrompt },
          ...prepared.images.map((image) => ({
            type: 'image_url' as const,
            image_url: { url: `data:image/jpeg;base64,${image.base64}` },
          })),
        ];
  return [
    { role: 'system', content: prepared.systemPrompt },
    { role: 'user', content },
  ];
}

/**
 * A provider that reported no usage leaves an estimate made from the text alone; the images are
 * added so the call does not settle as if it had none. Measured usage is left as it is.
 */
export function withEstimatedImageTokens(
  response: LlmResponse,
  imagePromptTokens: number,
): LlmResponse {
  return imagePromptTokens === 0 || response.tokenSource !== TokenUsageSource.ESTIMATED
    ? response
    : { ...response, inputTokens: (response.inputTokens ?? 0) + imagePromptTokens };
}
