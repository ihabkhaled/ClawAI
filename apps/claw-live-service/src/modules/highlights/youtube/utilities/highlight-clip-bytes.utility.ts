import type { ClipStorePort } from '../../contracts/ports/highlight-clip-store.port';
import type { HighlightUploadFile } from '../types/highlight-upload.types';

/**
 * One inclusive byte range of a clip file, whole. Null when the store cannot give exactly those
 * bytes of a file of the expected size: nothing short or changed is ever sent.
 */
export async function highlightReadRange(
  store: ClipStorePort,
  file: HighlightUploadFile,
  range: { start: number; end: number },
): Promise<Uint8Array<ArrayBuffer> | null> {
  const bytes = new Uint8Array(range.end - range.start + 1);
  let filled = 0;
  try {
    const opened = await store.openRange(file.relativePath, range);
    if (opened.totalBytes !== file.totalBytes) {
      opened.stream.destroy();
      return null;
    }
    for await (const part of opened.stream) {
      const chunk = part as Buffer;
      if (filled + chunk.length > bytes.length) {
        opened.stream.destroy();
        return null;
      }
      bytes.set(chunk, filled);
      filled += chunk.length;
    }
  } catch {
    return null;
  }
  return filled === bytes.length ? bytes : null;
}
