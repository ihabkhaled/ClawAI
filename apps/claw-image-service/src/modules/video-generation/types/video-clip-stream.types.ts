import type { Readable } from 'node:stream';

/**
 * A finished clip as the store step sees it: how long it is, a way to read it from the start, and a way to let
 * go of it. It is read as a stream; nothing here is the whole clip as one value, except a provider whose
 * download still hands back bytes.
 */
export type VideoClipSource = {
  sizeBytes: number;
  open: () => Readable;
  dispose: () => Promise<void>;
};

/** One clip kept by the store: where it is, how big, when it arrived, and the length its file header gave. */
export type StoredClip = {
  path: string;
  sizeBytes: number;
  storedAt: number;
  measuredSeconds?: number;
};

/** A finished Omni clip on the service's own disk. */
export type OmniClipFile = {
  path: string;
  sizeBytes: number;
};

/** Who a stored clip belongs to and what it is called. */
export type VideoClipUploadTarget = {
  userId: string;
  filename: string;
  mimeType: string;
};
