import type { HighlightAsset } from '../../../../generated/prisma';
import type { HighlightAssetRef } from '../../contracts/types/highlight-media.types';

export function toHighlightAssetRef(row: HighlightAsset): HighlightAssetRef {
  return {
    id: row.id,
    jobId: row.jobId,
    kind: row.kind,
    relativePath: row.relativePath,
    bytes: row.bytes,
    sha256: row.sha256,
    producerStage: row.producerStage,
    expiresAt: row.expiresAt,
  };
}
