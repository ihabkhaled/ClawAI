// `POST /api/v1/internal/files/store-generated-video-stream`: a clip image-service made, sent as raw bytes and
// never as base64 (rule 73, ADR-262 addendum). Declaration ownership: rules/12.

/** The route path; its raw body bypasses the JSON parser and the whole-body memory budget like the scan stream. */
export const STORE_GENERATED_VIDEO_STREAM_ROUTE_PATH =
  '/api/v1/internal/files/store-generated-video-stream';

/** The one name the staged clip has inside its private temp folder. */
export const STORE_GENERATED_VIDEO_STAGED_NAME = 'clip.mp4';

/** Error codes of the route (the refusals of the scan are the upload's own codes). */
export const STORE_GENERATED_VIDEO_TOO_LARGE_ERROR_CODE = 'FILE_TOO_LARGE';

/**
 * A row of this type may keep no base64 copy (a generated clip is stored as a file only); the content read
 * answers it from the stored file all the same.
 */
export const DISK_ONLY_CONTENT_MIME_PREFIX = 'video/';
