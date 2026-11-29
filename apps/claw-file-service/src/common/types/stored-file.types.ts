import { type Readable } from 'node:stream';

/** A stored file opened for sending: its size on disk and a stream of its bytes. */
export type StoredFileStream = { stream: Readable; sizeBytes: number };
