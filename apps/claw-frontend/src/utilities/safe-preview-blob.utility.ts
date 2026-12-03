const KEPT_TYPES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/bmp',
  'application/pdf',
]);
// Players need the real type. No `+` suffix passes: a browser renders any `…+xml` type as a document.
const KEPT_MEDIA_TYPE = /^(?:audio|video)\/[\w.-]+$/u;
const PLAIN_TEXT_TYPES: ReadonlySet<string> = new Set(['application/json', 'application/x-ndjson']);
// The charset is stated: without it a tab guesses windows-1252 and garbles non-Latin text.
const PLAIN_TEXT_TYPE = 'text/plain;charset=utf-8';
const OPAQUE_TYPE = 'application/octet-stream';

/**
 * A blob: URL belongs to OUR origin, so a blob typed `image/svg+xml` or `text/html` that is opened in a tab is a
 * document of the app: its script can read the session, and even under a CSP that blocks the script the page is
 * drawn and may redirect. So EVERY object URL made from bytes the app did not compose goes through here first:
 * a raster image, a PDF, audio and video keep their type (the browser's own viewers and players), text-like types
 * become `text/plain`, and everything else, an SVG above all, becomes an opaque download. The bytes are never
 * touched. `lib/security/__tests__/blob-url-sinks.test.tsx` fails on a `createObjectURL` that skips it.
 */
export function toSafePreviewBlob(blob: Blob): Blob {
  const type = blob.type.split(';')[0]?.trim().toLowerCase() ?? '';
  let safeType = OPAQUE_TYPE;
  if (KEPT_TYPES.has(type) || KEPT_MEDIA_TYPE.test(type)) {
    safeType = type;
  } else if (type.startsWith('text/') || PLAIN_TEXT_TYPES.has(type)) {
    safeType = PLAIN_TEXT_TYPE;
  }
  return safeType === blob.type ? blob : new Blob([blob], { type: safeType });
}
