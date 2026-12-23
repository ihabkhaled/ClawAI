import type { FileSourceHandle } from './file-intent.types';

/** One file or link a turn can act on. Made by the server; a model only ever names the handle. */
export type FileManifestEntry = {
  handle: FileSourceHandle;
  /** File name, or a link's host and path (never its query string). */
  name: string;
  mimeType?: string;
  sizeBytes?: number;
  pages?: number;
  durationSec?: number;
};

/** `fileManifest` on `message.created`, newest first. Its presence switches file understanding on. */
export type FileManifestPayload = {
  items: FileManifestEntry[];
  /** The question the assistant is still waiting on, if any. */
  pendingQuestion?: string;
};
