/**
 * The codes image-service refuses a picture request with that the user can fix or
 * wait out: the two 422 mask codes (pack §81), the 422 "too many reference pictures"
 * and the 503 "pictures are switched off". The values are the wire codes; the
 * frontend maps each to its own translated sentence, so they must stay in step with
 * image-service's `ImageFailureCode`.
 */
export enum ImageMaskRefusalCode {
  MASK_INVALID = 'IMAGE_MASK_INVALID',
  MASK_NOT_SUPPORTED = 'IMAGE_MASK_NOT_SUPPORTED',
  TOO_MANY_REFERENCES = 'IMAGE_TOO_MANY_REFERENCES',
  PICTURES_DISABLED = 'IMAGE_GENERATION_DISABLED',
  /** The content check refused the request (422): sexual content of real people, or of or involving minors. */
  CONTENT_NOT_ALLOWED = 'CONTENT_NOT_ALLOWED',
  /** The content check could not answer for a video (503): nothing was started or charged. */
  CONTENT_CHECK_UNAVAILABLE = 'CONTENT_CHECK_UNAVAILABLE',
}
