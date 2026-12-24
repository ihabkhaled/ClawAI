import {
  type BillingErrorCode,
  type FileProvenance,
  type VideoProcessingFailureReason,
} from '@claw/shared-types';
import { type TranscriptionCreditRefusalCode } from '../../../common/enums';
import { type FileIngestionStatus } from '../../../generated/prisma';

/** Why money left a recording without a transcript; the plan limit travels as the billing code itself. */
export type FileCreditRefusal =
  TranscriptionCreditRefusalCode | BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED;

export type CreateInternalFileBody = {
  userId: string;
  filename: string;
  mimeType: string;
  // base64-encoded content body
  contentBase64: string;
  sourceWorkspaceObjectId?: string;
  /** Where the bytes came from; the row and everything made from it keep it. */
  provenance?: FileProvenance;
};

/** The owner's stored file. `buffer` is null when it is larger than the caller accepts. */
export type OwnedFileBytes = {
  filename: string;
  mimeType: string;
  buffer: Buffer | null;
  /** Absent: an ordinary upload. */
  provenance?: FileProvenance;
};

/**
 * What another service is given when it asks for a file's content.
 *
 * `content` and `extractedText` are NOT interchangeable:
 *   - `content` is base64 of the ORIGINAL bytes. It is what a vision model needs
 *     for an image, and it is meaningless to a text model for a PDF.
 *   - `extractedText` is the readable text pulled out of those bytes. It is what
 *     a text model needs, and it is null until extraction finishes.
 *
 * Handing `content` to a text model is what produced the "I can't read the
 * attached file" replies. Callers choose by modality, and consult
 * `ingestionStatus` before concluding a file has no text.
 */
export type InternalFileContentResponse = {
  id: string;
  filename: string;
  mimeType: string;
  content: string | null;
  extractedText: string | null;
  ingestionStatus: FileIngestionStatus;
  extractionError: string | null;
  /**
   * Multimodal batch 8 — a processed video's probe facts, so chat-service can
   * sample frames inside the real duration and label the timestamped block.
   * Present only for a video whose job wrote `extractionMetadata.media`; the
   * key is absent for every other file, so the contract for text and images
   * is unchanged.
   */
  media?: InternalFileMediaSummary;
};

/** The slice of `extractionMetadata.media` another service may read. Never the thumbnail. */
export type InternalFileMediaSummary = {
  durationMs: number | null;
  width: number | null;
  height: number | null;
  hasAudio: boolean | null;
  failureReason: VideoProcessingFailureReason | null;
};

/** `getFileContent` options. `includeContent: false` leaves the base64 bytes out. */
export type FileContentOptions = {
  includeContent: boolean;
};

/**
 * The cheap readiness check. Carries the length of the extracted text rather
 * than the text itself so a poller never transfers megabytes to learn a boolean.
 */
export type FileIngestionState = {
  id: string;
  filename: string;
  mimeType: string;
  ingestionStatus: FileIngestionStatus;
  extractionError: string | null;
  extractedTextLength: number;
  /** Set only when the transcript is missing because the uploader's credit refused it (ADR-271). */
  creditRefusal?: FileCreditRefusal;
};
