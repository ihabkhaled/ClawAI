import { type File, type FileChunk } from '../../../generated/prisma';

/** A file as its owner's browser receives it: metadata only, never the bytes or the text. */
export type OwnerFileView = Omit<File, 'content' | 'extractedText'>;

/** What a lifecycle event needs to know about a file. */
export type FileOwnerRef = Pick<File, 'id' | 'userId'>;

/** `findById` option: neither the stored bytes nor the text chunks, which are megabytes per file. */
export type FindFileOptions = { metadataOnly: true };

/** One piece of a file's text as the owner's viewer shows it; `truncated` on the cut piece. */
export type ChunkPreview = FileChunk & { truncated?: boolean };
