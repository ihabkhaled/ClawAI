/** file-service route that takes a clip as raw bytes (rule 73: scanned there before it is stored). */
export const FILE_SERVICE_STORE_VIDEO_STREAM_PATH =
  '/api/v1/internal/files/store-generated-video-stream';

export const FILE_SERVICE_CONTENT_TYPE = 'application/octet-stream';
export const FILE_SERVICE_SIZE_HEADER = 'x-scan-size';
export const FILE_SERVICE_MEDIA_CLASS_HEADER = 'x-scan-media-class';
export const FILE_SERVICE_MEDIA_CLASS_VIDEO = 'video';
export const FILE_SERVICE_CREATED_STATUS = 201;

/**
 * The most of file-service's answer that is read. The answer is `{ fileId }` or a short refusal,
 * so a larger one is not ours.
 */
// invariant(security): a small id answer is expected, a longer one is not read
export const FILE_SERVICE_ANSWER_MAX_BYTES = 8_192;

/** Folder name prefix of the finished Omni clips, created once per process in the system temp folder. */
export const OMNI_CLIP_DIRECTORY_PREFIX = 'claw-omni-clips-';
