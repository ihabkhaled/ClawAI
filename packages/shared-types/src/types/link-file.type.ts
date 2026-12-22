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
  httpStatus?: number;
};
