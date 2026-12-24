import { type VideoSizedPriceFamily } from '../types/video-price-size.types';

/** Joins a model id and its size into the sized price key: `gemini-omni-1.2-flash@720p`. */
export const VIDEO_PRICE_SIZE_SEPARATOR = '@';
export const VIDEO_PRICE_HEIGHT_SUFFIX = 'p';

/**
 * Video models with one seeded price row per output size (routing seed v22, sources on the rows).
 * Ordered so the more specific id is tried first: `grok-imagine-video-1.5-lite` before
 * `grok-imagine-video-1.5` before the classic `grok-imagine-video`.
 *
 * Omni 1.2 has no bare row that stands for one size: its bare row is the dearest size, so a size
 * nobody named is never under-billed. Grok classic and 1.5 keep their bare row at the 720p price,
 * the size `xai-video.adapter` sends.
 */
export const VIDEO_SIZED_PRICE_FAMILIES: readonly VideoSizedPriceFamily[] = [
  {
    id: 'grok-imagine-video-1.5-lite',
    heights: [480, 720, 1080],
    matchesPrefix: 'grok-imagine-video-1.5-lite',
    bareRowIsAdapterSize: true,
  },
  {
    id: 'grok-imagine-video-1.5',
    heights: [480, 720, 1080],
    matchesPrefix: 'grok-imagine-video-',
    bareRowIsAdapterSize: true,
  },
  {
    id: 'grok-imagine-video',
    heights: [480, 720],
    matchesPrefix: 'grok-imagine-video',
    bareRowIsAdapterSize: true,
  },
  {
    id: 'gemini-omni-1.2-flash',
    heights: [360, 720, 1080, 2160],
    matchesPrefix: 'gemini-omni',
    bareRowIsAdapterSize: false,
  },
];

/** Seeded and still flat: Omni 1.1 is one row, priced from before sizes existed. */
export const VIDEO_FLAT_PRICE_KEYS: readonly string[] = ['gemini-omni-1.1-flash'];
