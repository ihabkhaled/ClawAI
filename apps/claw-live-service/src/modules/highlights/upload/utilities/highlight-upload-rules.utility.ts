// The rules of the video-file source that need no disk and no database (ADR-254).

import {
  HighlightErrorCode,
  type HighlightPlanPolicy,
  type HighlightPolicyAddedSettings,
} from '@claw/shared-types';

import {
  HIGHLIGHT_DEFAULT_PARTIAL_UPLOAD_RETENTION_HOURS,
  HIGHLIGHT_DEFAULT_UPLOADS_PER_DAY_FLOOR,
} from '../../contracts/constants/highlight-policy.constants';
import type { HighlightMediaFileInfo } from '../../contracts/types/highlight-media.types';
import type { HighlightPartialUploadPolicyFacts } from '../../contracts/types/highlight-upload.types';
import {
  HIGHLIGHT_UPLOAD_CHUNK_BYTES,
  HIGHLIGHT_UPLOAD_EXTENSIONS,
  HIGHLIGHT_UPLOAD_MATROSKA_FORMATS,
  HIGHLIGHT_UPLOAD_MAX_CHUNKS,
  HIGHLIGHT_UPLOAD_MIN_BYTES_PER_SECOND,
  HIGHLIGHT_UPLOAD_MOV_FORMATS,
  HIGHLIGHT_UPLOADS_PER_JOB_FACTOR,
} from '../constants/highlight-upload.constants';
import type { HighlightUploadVerdict } from '../types/highlight-upload.types';

/** Hours a partly received upload waits for the rest; an unreadable policy means the default. */
export function highlightPartialUploadHours(
  config: HighlightPartialUploadPolicyFacts | null,
): number {
  return config?.partialUploadRetentionHours ?? HIGHLIGHT_DEFAULT_PARTIAL_UPLOAD_RETENTION_HOURS;
}

/** Uploads one user may start in a UTC day: three per job of the plan, never below the floor. */
export function highlightUploadDailyCap(
  plan: Pick<HighlightPlanPolicy, 'jobsPerDay'>,
  config: Pick<HighlightPolicyAddedSettings, 'uploadsPerDayFloor'> = {},
): number {
  return Math.max(
    config.uploadsPerDayFloor ?? HIGHLIGHT_DEFAULT_UPLOADS_PER_DAY_FLOOR,
    plan.jobsPerDay * HIGHLIGHT_UPLOADS_PER_JOB_FACTOR,
  );
}

/** `mp4`, `.MP4` and ` mov ` are accepted; anything else (a name, a path, a long string) is not. */
export function highlightUploadExtension(value: string): string | null {
  const normal = value.trim().toLowerCase().replace(/^\./u, '');
  return HIGHLIGHT_UPLOAD_EXTENSIONS.includes(normal) ? normal : null;
}

export function highlightUploadChunkCount(sizeBytes: number): number {
  return Math.ceil(sizeBytes / HIGHLIGHT_UPLOAD_CHUNK_BYTES);
}

/** The bytes chunk `index` must carry; null for an index outside the file. */
export function highlightUploadChunkLength(
  index: number,
  sizeBytes: bigint,
  chunkBytes: number,
  totalChunks: number,
): number | null {
  if (!Number.isSafeInteger(index) || index < 0 || index >= totalChunks) return null;
  if (index < totalChunks - 1) return chunkBytes;
  return Number(sizeBytes - BigInt(chunkBytes) * BigInt(totalChunks - 1));
}

export function highlightUploadChunkOffset(index: number, chunkBytes: number): number {
  return index * chunkBytes;
}

/** True for a size the policy allows and a chunk count the service can hold. */
export function highlightUploadSizeFits(sizeBytes: number, maxBytes: number): boolean {
  return (
    Number.isSafeInteger(sizeBytes) &&
    sizeBytes > 0 &&
    sizeBytes <= maxBytes &&
    highlightUploadChunkCount(sizeBytes) <= HIGHLIGHT_UPLOAD_MAX_CHUNKS
  );
}

export function highlightUploadEmptyBitmap(totalChunks: number): Uint8Array<ArrayBuffer> {
  return new Uint8Array(Math.ceil(totalChunks / 8));
}

/** `set_bit` order: bit n is the (n mod 8)-th least significant bit of byte n div 8. */
export function highlightUploadHasChunk(bitmap: Uint8Array, index: number): boolean {
  const byte = bitmap[index >> 3];
  return byte !== undefined && ((byte >> (index & 7)) & 1) === 1;
}

export function highlightUploadReceived(bitmap: Uint8Array, totalChunks: number): number[] {
  const indexes: number[] = [];
  for (let index = 0; index < totalChunks; index += 1) {
    if (highlightUploadHasChunk(bitmap, index)) indexes.push(index);
  }
  return indexes;
}

export function highlightUploadIsComplete(bitmap: Uint8Array, totalChunks: number): boolean {
  return highlightUploadReceived(bitmap, totalChunks).length === totalChunks;
}

/**
 * Whether the container is an MP4/MOV or a Matroska/WebM file. A transport stream, a flash video, a
 * WAV, a playlist or an image is refused even with a video's extension: the content decides.
 */
export function highlightUploadContainerOk(formatName: string | null | undefined): boolean {
  const names = (formatName ?? '').split(',').map((part) => part.trim());
  return [...HIGHLIGHT_UPLOAD_MOV_FORMATS, ...HIGHLIGHT_UPLOAD_MATROSKA_FORMATS].some((known) =>
    names.includes(known),
  );
}

/** A claim of more seconds than the bytes could hold, checked before any decode. */
export function highlightUploadClaimIsPlausible(bytes: bigint, durationMs: number): boolean {
  const needed =
    BigInt(Math.ceil(durationMs / 1000)) * BigInt(HIGHLIGHT_UPLOAD_MIN_BYTES_PER_SECOND);
  return bytes >= needed;
}

/**
 * The container and plausibility rules of a probed file. The length, height and decoder-bomb rules
 * are `highlightSourceFileError`, run by the caller with the plan's limits.
 */
export function highlightUploadContentError(info: HighlightMediaFileInfo): HighlightUploadVerdict {
  if (!highlightUploadContainerOk(info.formatName)) {
    return HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED;
  }
  if (!info.hasVideo) return HighlightErrorCode.HIGHLIGHT_SOURCE_NO_VIDEO;
  if (!highlightUploadClaimIsPlausible(info.bytes, info.durationMs)) {
    return HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE;
  }
  return null;
}

/** `00:00:00` of the UTC day that contains `now`. */
export function highlightUploadDayStart(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}
