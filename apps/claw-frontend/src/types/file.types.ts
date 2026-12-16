import type { VideoProcessingFailureReason } from '@claw/shared-types';

import type { FileIngestionStatus } from '@/enums';
import type { FilePurpose } from '@/enums/file-purpose.enum';

import type { ArchiveExtractionSummary } from './archive.types';
import type { ConfirmDialogProps } from './component.types';
import type { TranslateFunction } from './i18n.types';

/**
 * The owner-facing slice of file-service's `extractionMetadata.media` for a
 * processed video (VideoMediaMetadata there). GET /files/:id returns the whole
 * row to its owner; only what the chat UI reads is typed here. The thumbnail
 * is ≤ 480 px / ≤ 96 KB, written once by the video pipeline.
 */
export type VideoMediaSummary = {
  durationMs?: number;
  thumbnailBase64?: string | null;
  thumbnailMimeType?: string | null;
  /** Why processing ended FAILED; `PROCESSING_CANCELLED` when the owner stopped it. */
  failureReason?: VideoProcessingFailureReason | null;
};

export type FileExtractionMetadata = ArchiveExtractionSummary & {
  media?: VideoMediaSummary | null;
};

export type UploadedFile = {
  id: string;
  userId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  storagePath: string;
  ingestionStatus: FileIngestionStatus;
  parentFileId?: string | null;
  isExtracted?: boolean;
  /** Path inside the parent archive, for a file extracted from one. */
  archivePath?: string | null;
  /** Files extracted from this one. Above 0 means it is an expanded archive. */
  childCount?: number;
  /** `CODE: reason` when extraction failed or skipped part of an archive. */
  extractionError?: string | null;
  extractionMetadata?: FileExtractionMetadata | null;
  createdAt: string;
  updatedAt: string;
  retentionExpiresAt?: string | null;
};

export type FileChunk = {
  id: string;
  fileId: string;
  chunkIndex: number;
  content: string;
  createdAt: string;
  /** Set on the last shown piece when the server cut a very large file's text. */
  truncated?: boolean;
};

export type UseFileChunksReturn = {
  t: TranslateFunction;
  chunks: FileChunk[];
  isLoading: boolean;
  isShortened: boolean;
  filename: string;
};

export type UploadFileRequest = {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  storagePath: string;
  content?: string;
  /** `ImageMask` keeps the file out of the library; it is scanned like any upload. */
  purpose?: FilePurpose;
} & SpeechUploadHints;

/** What the client knows about a recording's speech, so the server can transcribe it better. */
export type SpeechUploadHints = {
  /** BCP-47 tag, e.g. `ar-EG`. */
  sttLanguageHint?: string;
  /** Recent thread text, for names and topics. */
  sttContext?: string;
};

/** Response shape shared by every chunked-upload endpoint (init/chunk/status). */
export type ChunkedUploadStatus = {
  uploadId: string;
  totalChunks: number;
  receivedChunks: number[];
  complete: boolean;
};

/** `DELETE /files/upload/chunked/:uploadId` — `aborted: false` when nothing was left to drop. */
export type ChunkedUploadAbortResult = {
  uploadId: string;
  aborted: boolean;
};

export type InitChunkedUploadRequest = {
  filename: string;
  mimeType: string;
  sizeBytes: number;
  totalChunks: number;
};

/** `POST /files/:id/processing/cancel` answer (file-service, pack §72). */
export type FileProcessingCancelResult = {
  fileId: string;
  /** The owner-facing effective status after the call (FAILED once cancelled). */
  ingestionStatus: FileIngestionStatus;
  /** False when there was nothing to stop. */
  cancelled: boolean;
};

export type UseFileDeleteConfirmReturn = {
  requestDelete: (id: string) => void;
  confirmDialogProps: ConfirmDialogProps;
};
