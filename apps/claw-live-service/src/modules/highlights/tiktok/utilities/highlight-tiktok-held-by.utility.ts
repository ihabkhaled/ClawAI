import { HighlightTiktokPostStatus, type Prisma } from '../../../../generated/prisma';
import type { HighlightTiktokFence } from '../types/highlight-tiktok.types';

/** The row is still the holder's: nobody cancelled, recovered or claimed it since. */
export function highlightTiktokHeldBy(
  fence: HighlightTiktokFence,
): Prisma.HighlightTiktokPostWhereInput {
  return {
    id: fence.id,
    generation: fence.generation,
    leaseOwner: fence.owner,
    status: HighlightTiktokPostStatus.POSTING,
  };
}
