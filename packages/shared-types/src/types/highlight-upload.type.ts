import type { HighlightErrorCode } from '../enums/highlight-error-code.enum';
import type { HighlightUploadStatus } from '../enums/highlight-upload-status.enum';
import type { HighlightProbeResponse } from './highlight-job.type';

/** `POST /highlights/uploads`: what the browser knows about the file. The file name is never sent. */
export type HighlightCreateUploadRequest = {
  /** The exact size in bytes. */
  sizeBytes: number;
  /** Lower-case extension without the dot: mp4, mov, webm or mkv. Checked again against the content. */
  extension: string;
};

/** The same upload as every route answers it. */
export type HighlightUploadView = {
  id: string;
  status: HighlightUploadStatus;
  sizeBytes: number;
  /** Every chunk but the last is exactly this long. */
  chunkBytes: number;
  totalChunks: number;
  /** Zero-based indexes of the chunks the server holds, so a retry sends only the rest. */
  receivedChunks: number[];
  /** Set when `status` is REJECTED. */
  errorCode: HighlightErrorCode | null;
  /**
   * Set when `status` is READY: the same answer a link check gives (`platform` is `UPLOAD`,
   * `watchUrl` is empty, `title` is null), so the estimate, the rights and the job work unchanged.
   */
  source: HighlightProbeResponse | null;
  /** When the server drops the upload if nothing happens. */
  expiresAt: string;
};

/** `POST /highlights/uploads` answers this, with the limits the plan applies. */
export type HighlightCreateUploadResponse = HighlightUploadView & {
  /** The longest video the caller's plan accepts, in seconds. */
  maxSourceSeconds: number;
  /** The largest file accepted, in bytes. */
  maxUploadBytes: number;
};

/** `POST /highlights/uploads/:id/complete` and `GET /highlights/uploads/:id` answer a view. */
export type HighlightCompleteUploadResponse = HighlightUploadView;
