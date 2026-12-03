import type { HighlightErrorCode } from '@claw/shared-types';

import type { HighlightUpload } from '../../../../generated/prisma';

export type HighlightUploadRow = HighlightUpload;

/** What a new upload row is made of: the size is checked, the bitmap starts empty. */
export type HighlightNewUpload = {
  userId: string;
  extension: string;
  sizeBytes: bigint;
  chunkBytes: number;
  totalChunks: number;
};

/** An upload with no chunk, with the empty bitmap it was seen with. */
export type HighlightUntouchedUpload = Pick<HighlightUpload, 'id' | 'received'>;

/** What `complete` stores with the queued check, taken from the caller's plan and the active policy. */
export type HighlightUploadLimits = {
  maxSeconds: number;
  maxHeight: number;
  maxBytes: bigint;
};

/** The job that reads an upload, as the sweeper needs it. */
export type HighlightUploadJob = {
  /** True once the job reached a terminal status. */
  isEnded: boolean;
  /** True once the worker copied the file into the job's work folder. */
  hasSourceAsset: boolean;
};

/** `null` = the check passed. */
export type HighlightUploadVerdict = HighlightErrorCode | null;
