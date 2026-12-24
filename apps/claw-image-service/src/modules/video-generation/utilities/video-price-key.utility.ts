import {
  SEEDED_VIDEO_PRICE_KEYS,
  VEO_WORST_CASE_PRICE_KEY,
} from '../constants/video-generation.constants';
import {
  VIDEO_FLAT_PRICE_KEYS,
  VIDEO_PRICE_HEIGHT_SUFFIX,
  VIDEO_PRICE_SIZE_SEPARATOR,
  VIDEO_SIZED_PRICE_FAMILIES,
} from '../constants/video-price-size.constants';
import { type VideoSizedPriceFamily } from '../types/video-price-size.types';

/**
 * The model id the routing seed prices video by: the bare id, without Gemini's
 * `models/` catalog prefix (routing strips the same prefix when it discovers
 * models, so both spellings must meter identically).
 *
 * With a height it is the SIZED price key, `model@720p`, the row routing seeds per size.
 */
export function videoPriceKey(model: string, height?: number): string {
  const key = model.trim().replace(/^models\//u, '');
  return height === undefined
    ? key
    : `${key}${VIDEO_PRICE_SIZE_SEPARATOR}${String(height)}${VIDEO_PRICE_HEIGHT_SUFFIX}`;
}

function sizedFamilyOf(lower: string): VideoSizedPriceFamily | undefined {
  return VIDEO_SIZED_PRICE_FAMILIES.find(
    (family) => lower === family.id || lower.startsWith(family.matchesPrefix),
  );
}

function dearestSizedKey(family: VideoSizedPriceFamily): string {
  const dearest = family.heights.at(-1) ?? 0;
  return videoPriceKey(family.id, dearest);
}

/**
 * The row of a size-priced family a call is metered on. A seeded id with a seeded height meters
 * on that size. A seeded id whose caller did not name a height meters on its bare row when that row
 * is the size the adapter sends (Grok), else on the dearest size. A height with no row, or an id
 * of the family that has no row of its own, meters on the dearest size: never guessed, never free.
 */
function sizedMeteredKey(
  family: VideoSizedPriceFamily,
  lower: string,
  height: number | undefined,
): string {
  if (lower !== family.id) {
    return dearestSizedKey(family);
  }
  if (height !== undefined && family.heights.includes(height)) {
    return videoPriceKey(family.id, height);
  }
  if (height === undefined && family.bareRowIsAdapterSize) {
    return family.id;
  }
  return dearestSizedKey(family);
}

/**
 * The row a video call is METERED against. A seeded id meters on itself; a family priced by size
 * (Omni 1.2, Grok) meters on `<id>@<height>p`, and on its dearest size when the size is unknown.
 * An id of a known family without a row (`veo-3.1-generate`, `veo-4`, `grok-imagine-video-2`)
 * meters on that family's dearest row, so it is neither refused as unpriced nor under-billed.
 * Anything outside every family is returned unchanged and is refused by the wallet
 * (PAYG_MODEL_UNPRICED) — never guessed.
 */
export function meteredVideoModelKey(model: string, height?: number): string {
  const key = videoPriceKey(model);
  const lower = key.toLowerCase();
  if (VIDEO_FLAT_PRICE_KEYS.includes(lower)) {
    return lower;
  }
  const family = sizedFamilyOf(lower);
  if (family !== undefined) {
    return sizedMeteredKey(family, lower, height);
  }
  if (SEEDED_VIDEO_PRICE_KEYS.includes(lower)) {
    return lower;
  }
  return lower.startsWith('veo-') ? VEO_WORST_CASE_PRICE_KEY : key;
}
