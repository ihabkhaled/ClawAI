/**
 * The codes image-service refuses a picture request with that the user can fix or
 * wait out (the two 422 mask codes of pack §81, the 422 "too many pictures" and the
 * 503 "pictures are switched off"), as chat-service stores them on the refusal message. Keep the values in step with
 * `ImageFailureCode` in apps/claw-image-service.
 */
export enum ImageMaskRefusalCode {
  MaskInvalid = 'IMAGE_MASK_INVALID',
  MaskNotSupported = 'IMAGE_MASK_NOT_SUPPORTED',
  TooManyPictures = 'IMAGE_TOO_MANY_REFERENCES',
  PicturesOff = 'IMAGE_GENERATION_DISABLED',
  ContentNotAllowed = 'CONTENT_NOT_ALLOWED',
  ContentCheckUnavailable = 'CONTENT_CHECK_UNAVAILABLE',
}
