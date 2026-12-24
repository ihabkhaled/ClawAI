import { IMAGE_MASK_REFUSAL_METADATA_TYPE } from '@/constants/image-mask-editor.constants';
import { ImageMaskRefusalCode } from '@/enums/image-mask-refusal-code.enum';

const KNOWN_CODES: ReadonlySet<string> = new Set(Object.values(ImageMaskRefusalCode));

function isImageMaskRefusalCode(value: unknown): value is ImageMaskRefusalCode {
  return typeof value === 'string' && KNOWN_CODES.has(value);
}

/**
 * The refusal code a refused picture request carries (mask, too many pictures, pictures
 * switched off), or null. chat-service stores
 * `{ type: 'image_mask_refusal', maskRefusalCode }` on the assistant message
 * instead of a generic failure. An unknown code reads as null, so a newer
 * backend never renders a blank notice.
 */
export function readImageMaskRefusal(
  metadata: Record<string, unknown> | null,
): ImageMaskRefusalCode | null {
  if (metadata?.['type'] !== IMAGE_MASK_REFUSAL_METADATA_TYPE) {
    return null;
  }
  const code = metadata['maskRefusalCode'];
  return isImageMaskRefusalCode(code) ? code : null;
}

/** The most pictures the model takes, when the refusal is "too many pictures"; else null. */
export function readImageRefusalMax(metadata: Record<string, unknown> | null): number | null {
  if (metadata?.['type'] !== IMAGE_MASK_REFUSAL_METADATA_TYPE) {
    return null;
  }
  const max = metadata['refusalMax'];
  return typeof max === 'number' && Number.isInteger(max) && max >= 0 ? max : null;
}

/** The translation key (and its values) that explains a refusal in the notice. */
export function imageRefusalTextFor(
  code: ImageMaskRefusalCode,
  max: number | null,
): { key: string; params?: Record<string, number> } {
  switch (code) {
    case ImageMaskRefusalCode.MaskInvalid:
      return { key: 'chat.maskEdit.refusal.invalid' };
    case ImageMaskRefusalCode.TooManyPictures:
      return max === null
        ? { key: 'chat.maskEdit.refusal.tooManyNoMax' }
        : { key: 'chat.maskEdit.refusal.tooMany', params: { max } };
    case ImageMaskRefusalCode.PicturesOff:
      return { key: 'chat.maskEdit.refusal.picturesOff' };
    case ImageMaskRefusalCode.ContentNotAllowed:
      return { key: 'chat.maskEdit.refusal.contentNotAllowed' };
    case ImageMaskRefusalCode.ContentCheckUnavailable:
      return { key: 'chat.maskEdit.refusal.contentCheckUnavailable' };
    case ImageMaskRefusalCode.MaskNotSupported:
      return { key: 'chat.maskEdit.refusal.notSupported' };
  }
}
