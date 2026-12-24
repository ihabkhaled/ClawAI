import { z } from 'zod';

import {
  CREDIT_IMAGE_UNITS_MAX,
  CREDIT_MODEL_MAX_LENGTH,
  CREDIT_PROVIDER_MAX_LENGTH,
  CREDIT_TTS_CHARACTERS_MAX,
  CREDIT_VIDEO_SECONDS_MAX,
} from '../constants/credit.constants';
import { CREDIT_MEDIA_QUOTE_MAX_ITEMS } from '../constants/credit-media-quote.constants';

const item = z.strictObject({
  provider: z.string().min(1).max(CREDIT_PROVIDER_MAX_LENGTH),
  /** The price key, with its size when the model is priced by size (for example `grok-imagine-video-1.5-lite@720p`). */
  model: z.string().min(1).max(CREDIT_MODEL_MAX_LENGTH),
  imageUnits: z.number().int().min(0).max(CREDIT_IMAGE_UNITS_MAX).default(0),
  videoSeconds: z.number().int().min(0).max(CREDIT_VIDEO_SECONDS_MAX).default(0),
  ttsCharacters: z.number().int().min(0).max(CREDIT_TTS_CHARACTERS_MAX).default(0),
});

export const creditMediaQuoteSchema = z.strictObject({
  items: z.array(item).min(1).max(CREDIT_MEDIA_QUOTE_MAX_ITEMS),
});
export type CreditMediaQuoteDto = z.infer<typeof creditMediaQuoteSchema>;
