import {
  GEMINI_2K_MAX_SIDE,
  GEMINI_ASPECT_RATIOS,
  GEMINI_IMAGE_SIZE_2K,
  GEMINI_IMAGE_SIZE_4K,
  GROK_ASPECT_RATIOS,
  GROK_QUALITY_BY_WORD,
  GROK_QUALITY_MODELS,
  GROK_RESOLUTION_2K,
  IMAGE_DEFAULT_MAX_SIDE,
  OPENAI_IMAGE_SIZE_LANDSCAPE,
  OPENAI_IMAGE_SIZE_PORTRAIT,
  OPENAI_IMAGE_SIZE_SQUARE,
} from '../constants/image-size.constants';
import type {
  GeminiImageConfig,
  GrokImageSizeOptions,
  ImageSizeInput,
} from '../types/image-size.types';

function ratioValue(label: string): number {
  const [w, h] = label.split(':').map(Number);
  return (w ?? 1) / (h ?? 1);
}

/** The listed ratio closest to width:height on a log scale, so 2:1 and 1:2 are equally far from 1:1. */
export function nearestAspectRatio(
  width: number,
  height: number,
  candidates: readonly string[],
): string {
  const target = Math.log(width / height);
  let best = candidates[0] ?? '1:1';
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const label of candidates) {
    const distance = Math.abs(Math.log(ratioValue(label)) - target);
    if (distance < bestDistance) {
      best = label;
      bestDistance = distance;
    }
  }
  return best;
}

function hasSize(input: ImageSizeInput): input is { width: number; height: number } {
  return (
    input.width !== undefined && input.height !== undefined && input.width > 0 && input.height > 0
  );
}

/**
 * A square picture up to 1K is what both vendors draw when nothing is sent (and,
 * with a reference, they follow the reference's shape), so it adds no field.
 */
function isVendorDefault(width: number, height: number, ratio: string): boolean {
  return ratio === '1:1' && Math.max(width, height) <= IMAGE_DEFAULT_MAX_SIDE;
}

/** `generationConfig.imageConfig` for a Gemini call, or undefined when the vendor default is wanted. */
export function geminiImageConfigFor(input: ImageSizeInput): GeminiImageConfig | undefined {
  if (!hasSize(input)) {
    return undefined;
  }
  const { width, height } = input;
  const side = Math.max(width, height);
  const ratio = nearestAspectRatio(width, height, GEMINI_ASPECT_RATIOS);
  const config: GeminiImageConfig = {};
  if (!isVendorDefault(width, height, ratio)) {
    config.aspectRatio = ratio;
  }
  if (side > GEMINI_2K_MAX_SIDE) {
    config.imageSize = GEMINI_IMAGE_SIZE_4K;
  } else if (side > IMAGE_DEFAULT_MAX_SIDE) {
    config.imageSize = GEMINI_IMAGE_SIZE_2K;
  }
  return config.aspectRatio === undefined && config.imageSize === undefined ? undefined : config;
}

/** `aspect_ratio` and `resolution` for an xAI call; empty when the vendor default is wanted. */
export function grokImageSizeFor(input: ImageSizeInput): GrokImageSizeOptions {
  if (!hasSize(input)) {
    return {};
  }
  const { width, height } = input;
  const ratio = nearestAspectRatio(width, height, GROK_ASPECT_RATIOS);
  return {
    ...(isVendorDefault(width, height, ratio) ? {} : { aspect_ratio: ratio }),
    ...(Math.max(width, height) > IMAGE_DEFAULT_MAX_SIDE ? { resolution: GROK_RESOLUTION_2K } : {}),
  };
}

/** The `quality` xAI takes, only for the model that has the field; undefined means send none. */
export function grokQualityFor(model: string, requested: string | undefined): string | undefined {
  return requested !== undefined && GROK_QUALITY_MODELS.includes(model.toLowerCase())
    ? GROK_QUALITY_BY_WORD.get(requested.toLowerCase())
    : undefined;
}

/**
 * The same shape with the longest side no longer than `maxSide` (both sides scaled by one
 * factor and rounded, never below 1). Unchanged when it already fits, and a size that is not a
 * pair of positive numbers comes back as it was.
 */
export function fitToLongestSide(input: ImageSizeInput, maxSide: number): ImageSizeInput {
  if (!hasSize(input) || maxSide < 1) {
    return input;
  }
  const longest = Math.max(input.width, input.height);
  if (longest <= maxSide) {
    return input;
  }
  const scale = maxSide / longest;
  return {
    width: Math.max(1, Math.round(input.width * scale)),
    height: Math.max(1, Math.round(input.height * scale)),
  };
}

/**
 * One of the three sizes the gpt-image family is metered for, nearest in shape. No size, or a
 * size that is not a pair of positive numbers, is the square one.
 */
export function openAiImageSizeFor(input: ImageSizeInput): { width: number; height: number } {
  if (!hasSize(input)) {
    return OPENAI_IMAGE_SIZE_SQUARE;
  }
  const ratio = nearestAspectRatio(input.width, input.height, ['1:1', '3:2', '2:3']);
  if (ratio === '3:2') {
    return OPENAI_IMAGE_SIZE_LANDSCAPE;
  }
  return ratio === '2:3' ? OPENAI_IMAGE_SIZE_PORTRAIT : OPENAI_IMAGE_SIZE_SQUARE;
}
