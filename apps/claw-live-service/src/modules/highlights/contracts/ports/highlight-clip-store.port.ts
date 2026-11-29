import type {
  HighlightByteRange,
  HighlightFileStream,
  HighlightStoredFile,
  HighlightStorePutRequest,
} from '../types/highlight-clip-store.types';

/** The clip volume behind one interface (single host). Provided by delivery under HIGHLIGHT_CLIP_STORE_PORT. */
export type ClipStorePort = {
  put(request: HighlightStorePutRequest): Promise<HighlightStoredFile>;
  /** A stream of the file or one range of it. Throws HighlightError(HIGHLIGHT_ASSET_MISSING). */
  openRange(relativePath: string, range: HighlightByteRange | null): Promise<HighlightFileStream>;
  delete(relativePath: string): Promise<void>;
};
