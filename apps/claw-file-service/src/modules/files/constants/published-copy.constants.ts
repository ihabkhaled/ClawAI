/**
 * Only raster images become share-owned copies.
 *
 * A PDF or a spreadsheet on a public, ad-serving, indexable page is a different
 * content-rights question, and it must not get answered by accident because a
 * message happened to carry one. An SVG is refused too (G4, 2026-12-03): it is
 * a document that can carry script, and the share page is anonymous and on the
 * app's origin. The allow-list is the share route's own (chat-service); an image
 * type the share page cannot show is not copied.
 */
export const PUBLISHABLE_COPY_MIME_TYPES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]);

/**
 * The image types a download may show inline. Every other type, an SVG above all, is an attachment:
 * a browser that navigates to an inline SVG runs its script on our origin.
 */
export const INLINE_IMAGE_MIME_TYPES: ReadonlySet<string> = new Set([
  ...PUBLISHABLE_COPY_MIME_TYPES,
  'image/avif',
  'image/bmp',
]);

/**
 * The largest file a share will copy.
 *
 * Each copy is permanent by design — the sweeper never reaps it — so this is a
 * storage bound, not just a request bound.
 */
export const MAX_PUBLISHED_COPY_BYTES = 12 * 1024 * 1024;
