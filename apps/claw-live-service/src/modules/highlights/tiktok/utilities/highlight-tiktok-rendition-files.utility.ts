import type { HighlightTiktokRenditionFileIds } from '../types/highlight-tiktok.types';

/** The files a rendition points at. */
export function highlightTiktokRenditionFileIds(row: HighlightTiktokRenditionFileIds): string[] {
  return [row.videoAssetId, row.thumbnailAssetId, row.captionsAssetId].filter(
    (id): id is string => typeof id === 'string',
  );
}
