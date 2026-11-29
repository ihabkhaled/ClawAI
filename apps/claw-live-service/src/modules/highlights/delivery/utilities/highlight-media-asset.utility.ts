import { HighlightMediaKind } from '@claw/shared-types';

import type { HighlightMediaRendition } from '../types/highlight-delivery.types';

/** The rendition's file of one kind, or null when it has none. */
export function highlightRenditionAssetId(
  rendition: HighlightMediaRendition,
  kind: HighlightMediaKind,
): string | null {
  if (kind === HighlightMediaKind.VIDEO) return rendition.videoAssetId;
  if (kind === HighlightMediaKind.THUMBNAIL) return rendition.thumbnailAssetId;
  return rendition.captionsAssetId;
}

/** The rendition one file belongs to, or undefined when no ready rendition holds it. */
export function highlightRenditionHolding(
  renditions: readonly HighlightMediaRendition[],
  assetId: string,
): HighlightMediaRendition | undefined {
  return renditions.find((rendition) =>
    Object.values(HighlightMediaKind).some(
      (kind) => highlightRenditionAssetId(rendition, kind) === assetId,
    ),
  );
}
