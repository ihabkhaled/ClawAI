import type { LinkFileFormat, LinkFileResultCode } from '../enums/link-file.enum';

/** chat-service asks file-service for the real bytes behind a link or an owned file (ADR-315). */
export type DeliverFileRequest = {
  userId: string;
  format: LinkFileFormat;
  /** Exactly one of `url` and `fileId`. */
  url?: string;
  fileId?: string;
  /** Images only: a smaller copy, or one that fits inside the given box. */
  resize?: DeliverResize;
  /**
   * The daily slot of this file; file-service takes it itself. Null: the file is only an input of a step that is
   * counted later. Absent: counted under a one-time key, so a repeat is a new file.
   */
  reservation?: FileSlotKey | null;
};

/** One slot per asked file, the same for every repeat of the request (`fileReservationKey`). */
export type FileSlotKey = {
  userMessageId: string;
  operationIndex: number;
  regenerateCounter: number;
};

/** The numbers of a refused daily slot. `window: 'HOUR'` means too many failed files, not the day's count. */
export type FileSlotLimit = {
  used?: number;
  limit?: number | null;
  window?: string | null;
  reason?: string;
};

export type DeliverResize = {
  smaller?: boolean;
  width?: number;
  height?: number;
};

export type DeliveredFileOutput = {
  fileId: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  /** Set when the image was resized. */
  width?: number;
  height?: number;
};

/** Text read from the source's own bytes, for a format only the renderer can write. */
export type DeliverRenderContent = {
  title: string;
  markdown: string;
  truncated: boolean;
};

export type DeliverFileResponse = {
  code: LinkFileResultCode;
  /** The file or page name the source calls itself; empty when nothing was read. */
  sourceName: string;
  /** The MIME type the bytes really are, when they were read. */
  sourceMimeType?: string;
  output?: DeliveredFileOutput;
  render?: DeliverRenderContent;
  /** The plan allows no more files now; read it before `code`. */
  planLimit?: FileSlotLimit;
  httpStatus?: number;
};
