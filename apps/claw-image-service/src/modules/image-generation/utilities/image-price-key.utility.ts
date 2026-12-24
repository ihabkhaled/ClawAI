import { IMAGE_PROVIDER_GEMINI, IMAGE_PROVIDER_GROK } from '../../../common/constants';
import { DallE3Quality } from '../../../common/enums';
import {
  GEMINI_IMAGE_PRICED_MODELS,
  GEMINI_IMAGE_WORST_CASE_MODEL,
  GROK_IMAGE_EDIT_METER_MODEL,
  GROK_PER_IMAGE_PRICED_MODELS,
  OPENAI_GPT_IMAGE_26_MODELS,
  OPENAI_GPT_IMAGE_FAMILY_PREFIXES,
  OPENAI_GPT_IMAGE_FAMILY_WORST_CASE_KEY,
  OPENAI_GPT_IMAGE_LOW_QUALITY,
  OPENAI_GPT_IMAGE_PRICED_SIZES,
  OPENAI_GPT_IMAGE_WORST_CASE_SIZE,
  OPENAI_QUALITY_PRICED_IMAGE_MODEL,
  OPENAI_SIZE_PRICED_IMAGE_MODELS,
  SIZED_PRICE_KEY_SEPARATOR,
} from '../constants/image-payg.constants';
import { resolveOpenAiImageQuality } from './openai-image-quality.utility';

/**
 * The `dall-e-3` price row for the quality the call is sent at.
 *
 * - `standard` → the base `dall-e-3` row.
 * - `hd` → `dall-e-3@hd` (seed v9).
 * - Absent (undefined or empty) → the base row. `generateWithOpenAI` sends
 *   `quality` only when it is truthy, so an absent quality is OMITTED from the
 *   request, and OpenAI's default for dall-e-3 is `standard`.
 * - Any other value → `dall-e-3@hd`, the dearest row. Never under-charge a
 *   quality this service did not expect.
 */
function dallE3PriceKey(model: string, quality: string | undefined): string {
  if (!quality) {
    return model;
  }
  return quality.toLowerCase() === DallE3Quality.STANDARD
    ? model
    : `${model}${SIZED_PRICE_KEY_SEPARATOR}${DallE3Quality.HD}`;
}

/**
 * False for a Grok image model that has no price row: it is refused before any hold, because the
 * provider fallback would price it by grok-4's tokens and settle it at $0. Every other provider
 * keeps its family rules (a newer id falls to the family's dearest row).
 */
export function isImageModelPriced(provider: string, model: string): boolean {
  return (
    provider !== IMAGE_PROVIDER_GROK || GROK_PER_IMAGE_PRICED_MODELS.includes(model.toLowerCase())
  );
}

/**
 * The model key a paid image call is METERED against (the `model` sent to
 * `reserve`; auth-service settles the finalize on the same reservation, so on
 * the same row). The provider call itself always uses the real model id.
 *
 * - A size-priced model (`gpt-image-1`) → `gpt-image-1@<width>x<height>` for a
 *   priced size, else `gpt-image-1@<worst-case size>` (never under-charge).
 * - `dall-e-3` → by quality: `standard`/absent → `dall-e-3`, `hd` or an
 *   unknown value → `dall-e-3@hd` (seed v9).
 * - A Grok image model (`IMAGE_GROK`) → its own per-image row (`grok-imagine-image` $0.02,
 *   `-2.0` $0.04, `-quality` $0.05). A model with no row is refused before the hold
 *   (`isImageModelPriced`), never charged at a cheaper row. An EDIT (`isEdit`) is metered on
 *   `GROK_IMAGE_EDIT_METER_MODEL`: xAI prints no separate edit price and says an edit bills the
 *   input picture as well as the output one.
 * - A 2.6 gpt-image model (`gpt-image-2.6-flare`, `-sunburst`) → its own per-image row,
 *   `<model>` for `high` and `<model>@low` for `low` (seed v22), by the quality that is
 *   actually sent.
 * - A Gemini image model with a seeded row → unchanged; any other id → the dearest
 *   Gemini image row (`gemini-3-pro-image-preview`).
 * - An unseeded gpt-image-family id (`gpt-image-1.5`, `gpt-image-2`,
 *   `chatgpt-image-latest`) → `gpt-image-1@1536x1024`, the family's dearest row.
 * - Every other model → unchanged (dall-e-2 keeps its row).
 */
export function meteredImageModelKey(
  provider: string,
  model: string,
  width: number,
  height: number,
  quality?: string,
  isEdit = false,
): string {
  const normalized = model.toLowerCase();
  if (provider === IMAGE_PROVIDER_GROK) {
    return isEdit ? GROK_IMAGE_EDIT_METER_MODEL : normalized;
  }
  if (provider === IMAGE_PROVIDER_GEMINI) {
    return GEMINI_IMAGE_PRICED_MODELS.includes(normalized) ? model : GEMINI_IMAGE_WORST_CASE_MODEL;
  }
  if (normalized === OPENAI_QUALITY_PRICED_IMAGE_MODEL) {
    return dallE3PriceKey(normalized, quality);
  }
  if (OPENAI_GPT_IMAGE_26_MODELS.includes(normalized)) {
    return resolveOpenAiImageQuality(normalized, quality) === OPENAI_GPT_IMAGE_LOW_QUALITY
      ? `${normalized}${SIZED_PRICE_KEY_SEPARATOR}${OPENAI_GPT_IMAGE_LOW_QUALITY}`
      : normalized;
  }
  if (!OPENAI_SIZE_PRICED_IMAGE_MODELS.includes(normalized)) {
    return OPENAI_GPT_IMAGE_FAMILY_PREFIXES.some((prefix) => normalized.startsWith(prefix))
      ? OPENAI_GPT_IMAGE_FAMILY_WORST_CASE_KEY
      : model;
  }
  const size = `${String(width)}x${String(height)}`;
  const priced = OPENAI_GPT_IMAGE_PRICED_SIZES.includes(size)
    ? size
    : OPENAI_GPT_IMAGE_WORST_CASE_SIZE;
  return `${normalized}${SIZED_PRICE_KEY_SEPARATOR}${priced}`;
}
