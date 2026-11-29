import type { Readable } from 'node:stream';

import type { HighlightAssetKind } from '../../../../generated/prisma';

export type HighlightStorePutRequest = {
  jobId: string;
  kind: HighlightAssetKind;
  /** A fixed server-built name (no user text). */
  fileName: string;
  /** A finished local file; the store moves or copies it atomically. */
  sourcePath: string;
  signal: AbortSignal;
};

export type HighlightStoredFile = {
  /** Relative to HIGHLIGHT_DATA_ROOT. */
  relativePath: string;
  bytes: bigint;
  sha256: string;
};

/** An inclusive byte range of one HTTP Range request. */
export type HighlightByteRange = {
  start: number;
  /** Null = to the end. */
  end: number | null;
};

export type HighlightFileStream = {
  stream: Readable;
  totalBytes: number;
  start: number;
  end: number;
};
