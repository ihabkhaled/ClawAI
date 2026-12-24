import {
  OPENAI_GPT_IMAGE_26_MODELS,
  OPENAI_GPT_IMAGE_LOW_QUALITY,
  OPENAI_GPT_IMAGE_MODEL_PREFIX,
  OPENAI_GPT_IMAGE_PRICED_QUALITY,
} from '../constants/image-payg.constants';

/**
 * The quality actually sent to OpenAI. `gpt-image*` is pinned to the tier its
 * per-image price was seeded at (`high`), with one exception: a 2.6 model asked for `low`
 * is sent `low`, because that tier has its own price row (`<model>@low`). Any other word
 * (`medium`, `hd`, `auto`) on the gpt-image family is `high`. Other OpenAI image models
 * (dall-e) keep the caller's choice, because their seeded price is the standard tier and
 * their API rejects the gpt-image quality vocabulary.
 */
export function resolveOpenAiImageQuality(
  model: string,
  requested: string | undefined,
): string | undefined {
  const id = model.toLowerCase();
  if (!id.startsWith(OPENAI_GPT_IMAGE_MODEL_PREFIX)) {
    return requested;
  }
  return OPENAI_GPT_IMAGE_26_MODELS.includes(id) &&
    requested?.toLowerCase() === OPENAI_GPT_IMAGE_LOW_QUALITY
    ? OPENAI_GPT_IMAGE_LOW_QUALITY
    : OPENAI_GPT_IMAGE_PRICED_QUALITY;
}
