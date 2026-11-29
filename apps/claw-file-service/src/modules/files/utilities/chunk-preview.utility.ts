import { type FileChunk } from '../../../generated/prisma';
import { CHUNK_PREVIEW_MAX_CHARS } from '../constants/chunk-preview.constants';
import { type ChunkPreview } from '../types/owner-file-view.types';

/** The first `CHUNK_PREVIEW_MAX_CHARS` characters of a file's chunks, in order. */
export function toChunkPreview(chunks: readonly FileChunk[]): ChunkPreview[] {
  const shown: ChunkPreview[] = [];
  let left = CHUNK_PREVIEW_MAX_CHARS;
  for (const chunk of chunks) {
    if (left <= 0) {
      break;
    }
    const cut = chunk.content.length > left;
    shown.push(cut ? { ...chunk, content: chunk.content.slice(0, left), truncated: true } : chunk);
    left -= chunk.content.length;
  }
  const last = shown.at(-1);
  if (last !== undefined && shown.length < chunks.length) {
    shown[shown.length - 1] = { ...last, truncated: true };
  }
  return shown;
}
