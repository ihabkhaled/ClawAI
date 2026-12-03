const KEPT_TYPES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'application/pdf',
]);
const PLAIN_TEXT_TYPES: ReadonlySet<string> = new Set(['application/json', 'application/x-ndjson']);
const PLAIN_TEXT_TYPE = 'text/plain';
const OPAQUE_TYPE = 'application/octet-stream';

/**
 * A blob: URL belongs to OUR origin, so a blob typed `image/svg+xml` or `text/html` that is opened in a tab runs
 * its script as the app. Before a preview URL is made the type is rewritten: a raster image and a PDF keep theirs
 * (the browser's own viewers), text-like types become `text/plain`, and everything else, an SVG above all,
 * becomes an opaque download. The bytes are never touched.
 */
export function toSafePreviewBlob(blob: Blob): Blob {
  const type = blob.type.split(';')[0]?.trim().toLowerCase() ?? '';
  let safeType = OPAQUE_TYPE;
  if (KEPT_TYPES.has(type)) {
    safeType = type;
  } else if (type.startsWith('text/') || PLAIN_TEXT_TYPES.has(type)) {
    safeType = PLAIN_TEXT_TYPE;
  }
  return safeType === blob.type ? blob : new Blob([blob], { type: safeType });
}
