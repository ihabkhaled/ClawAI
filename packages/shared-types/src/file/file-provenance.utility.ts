import { FileOrigin } from './file-origin.enum';
import type { FileProvenance } from './file-provenance.types';

const STRICTEST_FIRST: readonly FileOrigin[] = [
  FileOrigin.PLATFORM,
  FileOrigin.LINK,
  FileOrigin.UPLOAD,
  FileOrigin.GENERATED,
];

/** What a file made from these sources carries: the strictest origin among them, so none is laundered. */
export function inheritProvenance(sources: readonly FileProvenance[]): FileProvenance | null {
  for (const origin of STRICTEST_FIRST) {
    const found = sources.find((source) => source.origin === origin);
    if (found !== undefined) {
      return found;
    }
  }
  return null;
}
