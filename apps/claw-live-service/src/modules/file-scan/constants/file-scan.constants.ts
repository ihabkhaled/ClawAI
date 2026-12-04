// The scan of bytes a user or a third party handed Live (owner order 2026-12-03): browser audio chunks, HLS
// segments and downloaded recordings. The scan is file-service's `POST /api/v1/internal/files/scan` (the whole
// FileSecurityManager pipeline, ClamAV included, nothing stored). Code constants on purpose: they are properties of
// that endpoint's contract, not product settings.

import type { LiveMediaContainer } from '../types/file-scan.types';

export const FILE_SCAN_PATH = '/api/v1/internal/files/scan';
/**
 * The endpoint's body limit: 15,000,000 bytes DECODED (file-service SCAN_ONLY_MAX_DECODED_BYTES: the three callers'
 * copies must equal it, tools/__tests__/upload-scan-cap-agree.test.mjs). A larger input cannot be scanned and is
 * refused, never skipped.
 */
export const FILE_SCAN_MAX_BYTES = 15_000_000;
/**
 * The streaming scan of a recording (file-service `POST /api/v1/internal/files/scan-stream`, ADR-262 addendum): the
 * file is piped to ClamAV as it is sent, so a recording above the 15 MB of the base64 route still gets a verdict.
 * `FILE_SCAN_STREAM_MAX_BYTES` equals file-service's SCAN_STREAM_MAX_BYTES and yt-dlp's `--max-filesize` stays at or
 * below it (tools/__tests__/upload-scan-cap-agree.test.mjs). A file between the two caps goes to the stream.
 */
export const FILE_SCAN_STREAM_PATH = '/api/v1/internal/files/scan-stream';
export const FILE_SCAN_STREAM_MAX_BYTES = 1_600_000_000;
export const FILE_SCAN_STREAM_SIZE_HEADER = 'x-scan-size';
export const FILE_SCAN_STREAM_CLASS_HEADER = 'x-scan-media-class';
export const FILE_SCAN_STREAM_CONTENT_TYPE = 'application/octet-stream';
/** The whole exchange; and, while the file is being sent only, the longest the connection may sit with no byte moving. */
export const FILE_SCAN_STREAM_DEADLINE_MS = 10 * 60_000;
export const FILE_SCAN_STREAM_IDLE_MS = 60_000;
/** Only the start of an answer is read (a verdict is a few bytes). */
export const FILE_SCAN_STREAM_ANSWER_MAX_BYTES = 4096;
/**
 * Stream scans in flight in one live-service process. file-service takes two per process in all, and each holds a
 * connection to ClamAV for minutes: one here, so two recordings never starve a third caller. A second one is "no
 * verdict" at once and is asked again on its next poll.
 */
export const FILE_SCAN_STREAM_MAX_CONCURRENT = 1;
/** file-service says 'Retry-After: 15' when it is busy; a recording is not sent again sooner than this. */
export const FILE_SCAN_STREAM_RETRY_MS = 15_000;
/** Enough of the start of a file for the signature sniff. */
export const FILE_SCAN_HEAD_BYTES = 1024;

/**
 * One try. A chunk is at most 400 KB and a segment a few MB, so a healthy scan answers well inside this; a scanner
 * that does not answer in time is "unavailable" (fail closed), and file-service's own retries of a restarting
 * ClamAV (up to 90 s) are not waited for on a live path.
 */
export const FILE_SCAN_TIMEOUT_MS = 15_000;
export const FILE_SCAN_UNAVAILABLE_STATUS = 503;
export const FILE_SCAN_REJECTED_STATUS = 422;
export const FILE_SCAN_OK_STATUS = 200;
/** A 400 of the stream route (a size mismatch, a bad header) is a bug of ours, never retried. */
export const FILE_SCAN_BAD_REQUEST_STATUS = 400;
/** file-service's answer to a body over its cap: permanent for those bytes, so a refusal, not 'no verdict'. */
export const FILE_SCAN_TOO_LARGE_STATUS = 413;
/** At most one warning this often: a scanner outage must not write a line per chunk of every session. */
export const FILE_SCAN_WARN_INTERVAL_MS = 30_000;

/**
 * What is declared to file-service. Never a user's file name or a link: a fixed generic name, and a type its
 * content check knows (`audio/wav` has a container check there; media of any family is `application/octet-stream`,
 * which it only scans, because Live's own signature sniff already decided the family).
 */
export const FILE_SCAN_WAV = { filename: 'capture.wav', mimeType: 'audio/wav' } as const;
export const FILE_SCAN_MEDIA = {
  filename: 'media.bin',
  mimeType: 'application/octet-stream',
} as const;

// The bytes that must open each family (audio chunks are checked by `isRiffWave`).
/** Families that carry sound only: a recording of one of these is declared audio to the stream scan. */
export const AUDIO_ONLY_CONTAINERS: readonly LiveMediaContainer[] = [
  'ID3',
  'MPEG_AUDIO',
  'AC3',
  'OGG',
  'FLAC',
  'WAV',
];
export const FILE_SCAN_BOX_OFFSET = 4;
export const FILE_SCAN_BOX_TYPES: readonly string[] = [
  'ftyp',
  'styp',
  'moof',
  'moov',
  'sidx',
  // An older QuickTime or MP4 file may open with one of these instead of ftyp (ffmpeg's own MOV probe takes them).
  'mdat',
  'free',
  'skip',
  'wide',
  'pnot',
  'junk',
];
export const FILE_SCAN_EBML = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);
export const FILE_SCAN_FLV = Buffer.from([0x46, 0x4c, 0x56, 0x01]);
export const FILE_SCAN_OGG = Buffer.from('OggS', 'latin1');
export const FILE_SCAN_FLAC = Buffer.from('fLaC', 'latin1');
export const FILE_SCAN_ID3 = Buffer.from('ID3', 'latin1');
export const FILE_SCAN_AC3 = Buffer.from([0x0b, 0x77]);
export const FILE_SCAN_TS_SYNC = 0x47;
export const FILE_SCAN_TS_PACKET_BYTES = 188;
export const FILE_SCAN_TS_PACKETS = 3;
export const FILE_SCAN_RIFF_BYTES = 12;

/** A caption file of a linked video: text, so file-service has no signature to check. */
export const FILE_SCAN_CAPTIONS = { filename: 'captions.txt', mimeType: 'text/plain' } as const;

/** The first bytes of a picture, read as latin1. */
export const LIVE_PNG_SIGNATURE = '\u0089PNG\r\n\u001a\n';
export const LIVE_JPEG_SIGNATURE = '\u00ff\u00d8\u00ff';
