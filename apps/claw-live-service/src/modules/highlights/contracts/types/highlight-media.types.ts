import type {
  HighlightAssetKind,
  HighlightStage,
  LivePlatform,
} from '../../../../generated/prisma';
import type { HighlightSignalSecond } from './highlight-signal.types';

export type HighlightProbeInput = {
  /** The URL the user pasted. Hostile input; never logged whole. */
  url: string;
  userId: string;
  maxSeconds: number;
  signal?: AbortSignal;
};

/** A policy-free recorded-video probe. Live or upcoming sources are refused. */
export type HighlightSourceProbe = {
  platform: LivePlatform;
  watchUrl: string;
  sourceIdentity: string;
  durationMs: number;
  title: string | null;
  width: number | null;
  height: number | null;
  /** HMAC-signed, bound to the user, HIGHLIGHT_PROBE_TOKEN_TTL_MS. */
  probeToken: string;
  expiresAt: Date;
};

/** What a valid probe token proves. Creation re-probes the source anyway. */
export type HighlightProbeClaims = {
  userId: string;
  /** PRIVATE: the pasted URL. */
  sourceUrl: string;
  platform: LivePlatform;
  watchUrl: string;
  sourceIdentity: string;
  durationMs: number;
  title: string | null;
  expiresAt: Date;
  /** Set only for a video file the user uploaded (ADR-254); `sourceUrl` and `watchUrl` are then `upload:<id>`. */
  upload?: { uploadId: string; sizeBytes: number };
};

export type HighlightNewAsset = {
  jobId: string;
  kind: HighlightAssetKind;
  /** Relative to HIGHLIGHT_DATA_ROOT. Unique. */
  relativePath: string;
  bytes: bigint;
  sha256: string;
  producerStage: HighlightStage | null;
  expiresAt: Date | null;
};

export type HighlightAssetRef = HighlightNewAsset & {
  id: string;
};

export type HighlightFileDigest = {
  bytes: bigint;
  sha256: string;
};

export type HighlightDiskUsage = {
  /** Bytes of live highlight assets plus outstanding reservations. */
  usedBytes: bigint;
  /** Null when the filesystem could not be measured. */
  freeBytes: bigint | null;
};

/** Facts ffprobe measured on a local file. */
export type HighlightMediaFileInfo = {
  durationMs: number;
  width: number | null;
  height: number | null;
  /** ffprobe's `format_name`, e.g. `mov,mp4,m4a,3gp,3g2,mj2` or `matroska,webm`. Null when absent. */
  formatName?: string | null;
  framesPerSecond: number | null;
  videoCodec: string | null;
  audioCodec: string | null;
  hasVideo: boolean;
  hasAudio: boolean;
  bytes: bigint;
  /**
   * How long the picture and the sound each run, when the container states it (MP4 track, Matroska
   * `DURATION` tag). The file's own length is the longest stream: a picture that stops early hides
   * behind a whole sound track. Null or absent when not stated (MPEG-TS, FLV).
   */
  videoDurationMs?: number | null;
  audioDurationMs?: number | null;
};

/**
 * Every request that writes a file carries the lease generation of the unit that asks. The tool
 * writes `<final name>.part-<generation>` and renames it to the final name atomically on success
 * (HIGHLIGHT_PARTIAL_FILE_MARKER), so a stale worker cannot leave a half file under the final name.
 */
export type HighlightGenerationBound = {
  generation: number;
};

export type HighlightDownloadRequest = HighlightGenerationBound & {
  /** Only the canonical watch URL this service built. */
  watchUrl: string;
  /** A job work directory from MediaWorkspacePort. */
  targetDirectory: string;
  maxBytes: bigint;
  maxHeight: number;
  /** The video's length: with it the download picks a rendition that fits `maxBytes`. */
  durationMs?: number;
  timeoutMs: number;
};

export type HighlightDownloadedFile = {
  path: string;
  info: HighlightMediaFileInfo;
};

export type HighlightAudioRequest = HighlightGenerationBound & {
  sourcePath: string;
  outputPath: string;
  /** Absent with `endMs` = the whole track. Output is 16 kHz mono PCM WAV. */
  startMs?: number;
  endMs?: number;
};

export type HighlightFrameRequest = HighlightGenerationBound & {
  sourcePath: string;
  outputDirectory: string;
  timestampsMs: readonly number[];
  /** Output width in pixels; the height keeps the ratio. */
  width: number;
};

export type HighlightFrame = {
  atMs: number;
  /** A JPEG in the output directory. */
  path: string;
};

/**
 * How a contact sheet is laid out: `columns` x `rows` frames, one every 1 / `fps` seconds, each
 * cell `cellWidth` x `cellHeight` pixels (letterboxed, ratio kept), one JPEG per full grid. The
 * Highlight defaults: the sweep sheet is 1 fps, 4x4, 320x180 cells; the dense pass uses about 3 fps
 * motion sheets and 2x2 detail sheets with 640x360 cells (03-vision.md).
 */
export type HighlightSheetLayout = {
  fps: number;
  columns: number;
  rows: number;
  cellWidth: number;
  cellHeight: number;
};

/** Asks `scan` to write the sweep sheets from the same single decode that measures the signals. */
export type HighlightScanSheetOutput = HighlightSheetLayout & {
  /** A job work directory from MediaWorkspacePort; the tool writes `sheet-<index>.jpg` there. */
  directory: string;
};

export type HighlightScanRequest = HighlightGenerationBound & {
  sourcePath: string;
  startMs: number;
  endMs: number;
  /** Absent: signals only. Present: the sheets come from the same decode, so a 6 h source is decoded once. */
  sheets?: HighlightScanSheetOutput;
};

/** One contact sheet file. `startMs..endMs` is the source range its cells cover, cell by cell in reading order. */
export type HighlightSheetFile = {
  index: number;
  startMs: number;
  endMs: number;
  /** A JPEG. The caller records it as an asset of kind FRAMES (MediaWorkspacePort.registerAsset). */
  path: string;
};

export type HighlightScanResult = {
  /** One entry per second of the range. */
  signals: HighlightSignalSecond[];
  /** Empty unless the request asked for sheets. */
  sheets: HighlightSheetFile[];
};

/** The dense pass: sheets of one candidate window, cut with `-ss`/`-t` before `-i`. */
export type HighlightSheetRequest = HighlightGenerationBound &
  HighlightSheetLayout & {
    sourcePath: string;
    startMs: number;
    endMs: number;
    outputDirectory: string;
  };
