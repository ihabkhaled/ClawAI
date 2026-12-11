// The painted area of an image edit, uploaded with `purpose: IMAGE_MASK`. The bounds match what
// image-service accepts as a mask, so hiding a file from the library is not open to any upload.

export const IMAGE_MASK_MIME_TYPE = 'image/png';
export const IMAGE_MASK_MAX_BYTES = 4 * 1024 * 1024;
export const IMAGE_MASK_REFUSAL_MESSAGE = 'An image mask is a PNG of at most 4 MB';
