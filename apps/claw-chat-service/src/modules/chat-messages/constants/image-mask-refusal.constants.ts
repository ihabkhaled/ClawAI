import { ImageMaskRefusalCode } from '../../../common/enums';

/** `metadata.type` of an assistant message that is a refused masked edit, not an answer. */
export const IMAGE_MASK_REFUSAL_METADATA_TYPE = 'image_mask_refusal';

/** The `metadata` key on a USER message carrying the file id of the drawn mask PNG. */
export const IMAGE_MASK_FILE_ID_METADATA_KEY = 'maskFileId';

/** Stored as the message text; the frontend shows a translated notice keyed on the code. */
export const IMAGE_MASK_REFUSAL_TEXT: Readonly<Record<ImageMaskRefusalCode, string>> = {
  [ImageMaskRefusalCode.MASK_INVALID]:
    'The mask could not be used: it must be a PNG with transparency, the same size as the image. Draw the area again and retry.',
  [ImageMaskRefusalCode.MASK_NOT_SUPPORTED]:
    'The selected image model cannot edit only part of an image. Pick a model that supports masks, or send the edit without a mask.',
  [ImageMaskRefusalCode.TOO_MANY_REFERENCES]:
    'You attached more pictures than this image model can use. Remove some and try again.',
  [ImageMaskRefusalCode.PICTURES_DISABLED]:
    'Picture generation is switched off right now. Try again later.',
  [ImageMaskRefusalCode.CONTENT_NOT_ALLOWED]:
    'This request asks for content we do not make: sexual content involving real people, or sexual, abusive or exploitative content involving minors.',
  [ImageMaskRefusalCode.CONTENT_CHECK_UNAVAILABLE]:
    'The safety check is not available right now, so nothing was started and nothing was charged. Try again shortly.',
};

/** The stored text when the content check stops a request AFTER some of it was already made and charged. */
export const MEDIA_REFUSAL_AFTER_RESULT_TEXT: ReadonlyMap<ImageMaskRefusalCode, string> = new Map([
  [
    ImageMaskRefusalCode.CONTENT_NOT_ALLOWED,
    'Only part of this request was made. The rest asks for content we do not make: sexual content involving real people, or sexual, abusive or exploitative content involving minors.',
  ],
  [
    ImageMaskRefusalCode.CONTENT_CHECK_UNAVAILABLE,
    'The safety check is not available right now, so the rest of this request was not started. What was already made is below. Try again shortly.',
  ],
]);

/** The stored text by code, for a lookup by a code that arrives as a plain string. */
export const IMAGE_MASK_REFUSAL_TEXT_BY_CODE: ReadonlyMap<string, string> = new Map(
  Object.entries(IMAGE_MASK_REFUSAL_TEXT),
);

/** The same refusal with the maximum named, for the codes that carry one. */
export const IMAGE_REFUSAL_TEXT_WITH_MAX: ReadonlyMap<string, (max: number) => string> = new Map([
  [
    ImageMaskRefusalCode.TOO_MANY_REFERENCES,
    (max: number) =>
      `You attached more pictures than this image model can use. The most you can attach is ${String(max)}. Remove some and try again.`,
  ],
]);

/** Every code a refusal can carry, as plain strings for matching an untyped 422 body. */
export const IMAGE_MASK_CODES: readonly string[] = Object.values(ImageMaskRefusalCode);
