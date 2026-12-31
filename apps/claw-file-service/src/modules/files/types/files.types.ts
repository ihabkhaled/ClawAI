import { type FileProvenance } from '@claw/shared-types';
import {
  type File,
  type FileChunk,
  type FileIngestionStatus,
  type FilePurpose,
} from '../../../generated/prisma';

export interface CreateFileData {
  /** Omitted: a new id. Given by a store that may be sent twice, so the second meets the first one's row. */
  id?: string;
  userId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  storagePath: string;
  content?: string | null;
  // Slice C foundation 3 — file retention sweeper.
  // When non-null, the retention sweeper will delete this file's row + on-disk
  // contents once the configured retention window elapses. null/undefined = keep forever.
  retentionExpiresAt?: Date | null;
  // A file another service GENERATED (a "Read aloud" reply) arrives with its
  // text already known, so it is stored COMPLETED and never enters the
  // extraction / transcription pipeline — transcribing our own speech would
  // charge the user for text they already have.
  ingestionStatus?: FileIngestionStatus;
  extractedText?: string | null;
  /** Omitted: LIBRARY. Anything else is left out of the owner's file list. */
  purpose?: FilePurpose;
  /** Omitted: an ordinary upload. */
  provenance?: FileProvenance;
}

/** A file made from the user's own, in a private staging folder, to be scanned and kept as it is. */
export type DerivedFile = Pick<CreateFileData, 'userId' | 'filename' | 'mimeType' | 'sizeBytes'> & {
  stagedPath: string;
  provenance: FileProvenance | null;
};

/** Who a file made by a sibling service belongs to and what it is. */
export type SiblingStoredFile = Pick<CreateFileData, 'userId' | 'filename' | 'mimeType'>;

/** What differs between the sibling-service store routes. */
export type SiblingStoredExtra = Partial<
  Pick<
    CreateFileData,
    'id' | 'ingestionStatus' | 'extractedText' | 'provenance' | 'retentionExpiresAt' | 'purpose'
  >
>;

export interface FileFilters {
  userId: string;
  /** Matched against the OWNER-FACING effective status, not the stored column. */
  ingestionStatus?: FileIngestionStatus;
  /** Clock for the effective-status ceiling (epoch ms); defaults to now. */
  now?: number;
  search?: string;
  /** List this archive's children. Omitted or null lists top-level files only. */
  parentFileId?: string | null;
}

export interface ChunkData {
  fileId: string;
  chunkIndex: number;
  content: string;
}

/** A row with its text but without the stored base64 bytes. */
export type FileRow = Omit<File, 'content'>;

export type FileWithChunks = File & {
  chunks: FileChunk[];
};

export const VIDEO_MIME_TYPES = [
  'video/mp4',
  'video/quicktime',
  'video/mov',
  'video/webm',
  'video/x-msvideo',
  'video/avi',
  'video/mpeg',
  // Matroska, 3GPP, iTunes-style MP4 and raw HEVC (.hevc / .h265).
  'video/x-matroska',
  'video/3gpp',
  'video/3gpp2',
  'video/x-m4v',
  'video/hevc',
  'video/h265',
] as const;

// Stills that are converted to JPEG at upload (see image-normalization.utility.ts):
// iPhone HEIC/HEIF, AVIF, TIFF and BMP. No vision provider reads them as uploaded.
export const CONVERTED_IMAGE_MIME_TYPES = [
  'image/heic',
  'image/heif',
  'image/heic-sequence',
  'image/heif-sequence',
  'image/avif',
  'image/tiff',
  'image/bmp',
  'image/x-ms-bmp',
] as const;

// B6a — audio uploads. The bytes are stored and marked as audio; transcription
// arrives in a later batch. Covers what browsers actually record (MediaRecorder
// emits audio/webm on Chrome and audio/mp4 on Safari) plus what people upload.
export const AUDIO_MIME_TYPES = [
  'audio/webm',
  'audio/ogg',
  'audio/opus',
  'audio/mpeg',
  'audio/mp4',
  'audio/x-m4a',
  'audio/wav',
  'audio/x-wav',
  'audio/flac',
  'audio/aac',
] as const;

export const ALLOWED_MIME_TYPES = [
  // Text & documents
  'text/plain',
  'text/csv',
  'text/markdown',
  'text/html',
  'text/xml',
  'text/css',
  'text/javascript',
  'text/x-python',
  'text/x-java-source',
  'text/x-c',
  'text/x-c++',
  'text/x-go',
  'text/x-rust',
  'text/x-ruby',
  'text/x-shellscript',
  'text/x-yaml',
  'text/x-toml',
  'text/x-sql',
  'text/x-diff',
  'text/x-log',
  'text/rtf',
  'text/tab-separated-values',
  'text/calendar',
  'text/vcard',
  'text/vtt',
  'application/x-subrip',
  // Structured data
  'application/json',
  'application/xml',
  'application/javascript',
  'application/typescript',
  'application/x-yaml',
  'application/yaml',
  'application/toml',
  'application/sql',
  'application/graphql',
  'application/ld+json',
  'application/x-ndjson',
  'application/x-ipynb+json',
  // Documents (binary, need text extraction)
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/rtf',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
  'application/vnd.oasis.opendocument.presentation',
  'application/epub+zip',
  'application/vnd.apache.parquet',
  // A 3D model
  'model/stl',
  // Code & config (often sent as octet-stream)
  'application/octet-stream',
  'application/x-sh',
  'application/x-python',
  'application/x-httpd-php',
  'application/x-ruby',
  'application/x-perl',
  'application/x-latex',
  'application/x-tex',
  // Images
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/svg+xml',
  ...CONVERTED_IMAGE_MIME_TYPES,
  ...VIDEO_MIME_TYPES,
  ...AUDIO_MIME_TYPES,
  // Archives (expanded server-side via ZipExpansionManager — Slice C backend 2;
  // every format beyond ZIP since batch A2). The canonical list, with the formats
  // each label may really be, is ARCHIVE_MIME_ACCEPTED_FORMATS; a spec keeps the
  // two in step.
  'application/zip',
  'application/x-zip-compressed',
  'application/x-7z-compressed',
  'application/vnd.rar',
  'application/x-rar-compressed',
  'application/x-rar',
  'application/x-tar',
  'application/x-gtar',
  'application/gzip',
  'application/x-gzip',
  'application/x-compressed-tar',
  'application/x-compressed',
  'application/x-bzip2',
  'application/x-bzip',
  'application/x-bzip-compressed-tar',
  'application/x-bzip2-compressed-tar',
  'application/x-xz',
  'application/x-xz-compressed-tar',
] as const;

export const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB

/** What a stateless extraction returns. The bytes it read are not kept. */
export type ExtractedTextResult = {
  text: string;
  /** The pages that were parsed, with their own 1-based numbers. */
  pages: { number: number; text: string }[];
  /** Pages in the document, whether or not they were parsed. */
  totalPages: number;
  /**
   * The text layer was too short to be real content.
   *
   * A scanned page carries no text however many times it is parsed, so a
   * caller that treats an empty result as "this page is blank" would be wrong
   * about the one case that most needs saying out loud.
   */
  isScanned: boolean;
};

/** Answer of `POST /internal/files/scan` (ADR-262): only ever `clean: true`; a refusal is an error. */
export type ScanFileResult = { clean: true };
