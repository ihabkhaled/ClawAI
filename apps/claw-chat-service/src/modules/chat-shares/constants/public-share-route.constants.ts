// The public route a share resolves to. Kept in one place so the backend URL
// builder, the frontend route and the sitemap can never drift apart.
export const PUBLIC_SHARE_PATH_PREFIX = '/share/chat';

// Page size for the sitemap feed. Bounded so one request cannot ask the
// database for every public share at once.
export const SITEMAP_FEED_PAGE_SIZE = 500;
export const SITEMAP_FEED_MAX_PAGE_SIZE = 5000;

// What the anonymous asset route may send as an image (G4, 2026-12-03). The route is unauthenticated and on the
// app's own origin, so a stored type is never echoed: only these raster types are shown inline, exactly as written.
// Anything else (an SVG, HTML, an unknown type, a row from before file-service's own allow-list) is sent as an
// opaque download.
export const PUBLIC_SHARE_ASSET_CONTENT_TYPES: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
]);
export const PUBLIC_SHARE_ASSET_FALLBACK_CONTENT_TYPE = 'application/octet-stream';
// No script, no frame, no fetch, and a sandbox with no allowances: the bytes cannot act even if a browser renders them.
export const PUBLIC_SHARE_ASSET_CSP = "default-src 'none'; sandbox";
