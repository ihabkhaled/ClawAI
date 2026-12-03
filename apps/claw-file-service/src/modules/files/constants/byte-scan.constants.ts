// ADR-262 — every byte anyone can hand file-service is scanned (the whole `FileSecurityManager`
// pipeline) before a parser, ffprobe/ffmpeg, a provider or storage touches it. Declaration ownership: rules/12.
//
// Routes that STORE NOTHING scan under a fixed, neutral name: their own name is never stored or served,
// can be a path (`docs/spec.pdf`) or come from a link, and must not be logged. The extension (already
// vetted by the route) and the mime type are what the magic-byte check needs.

/** Mime type each `extract-text` extension is scanned as: the signature check of that type applies. */
export const EXTRACT_TEXT_SCAN_MIME_BY_EXTENSION: ReadonlyMap<string, string> = new Map([
  ['.pdf', 'application/pdf'],
  ['.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ['.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ['.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
  ['.rtf', 'application/rtf'],
]);

/** Scan name of a document `extract-text` reads (plus its extension). */
export const EXTRACT_TEXT_SCAN_NAME = 'document';

/** Scan name of audio or video read as text (plus its extension). */
export const TRANSCRIBE_SCAN_NAME = 'recording';

/** Scan name of a live audio chunk. */
export const TRANSCRIBE_CHUNK_SCAN_NAME = 'chunk.audio';

/** Scan name of a hosted text artifact. */
export const ARTIFACT_SCAN_NAME = 'artifact.txt';

/**
 * `POST /internal/files/scan` takes at most 15 MB decoded (the same ceiling as `extract-text` and
 * `transcribe-text`), which is at most this many base64 characters. Bigger files go through the upload
 * routes (chunked) or are scanned where they are stored.
 */
export const SCAN_ONLY_MAX_DECODED_BYTES = 15_000_000;
export const SCAN_ONLY_MAX_BASE64_LENGTH = Math.ceil(SCAN_ONLY_MAX_DECODED_BYTES / 3) * 4;

/**
 * Mime type a video the read routes accept is scanned as, from its extension (the same trusted signal
 * `classifyReadMedia` uses). Audio is scanned as the type `classifyReadMedia` already resolved.
 */
export const TRANSCRIBE_SCAN_VIDEO_MIME_BY_EXTENSION: ReadonlyMap<string, string> = new Map([
  ['mp4', 'video/mp4'],
  ['mov', 'video/quicktime'],
  ['webm', 'video/webm'],
  ['mkv', 'video/x-matroska'],
]);
