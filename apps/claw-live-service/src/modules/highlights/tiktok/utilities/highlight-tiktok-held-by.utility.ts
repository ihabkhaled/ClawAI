import { HighlightTiktokPostStatus } from '../../../../generated/prisma';
import type { HighlightTiktokFence, HighlightTiktokHeldBy } from '../types/highlight-tiktok.types';

/** The row is still the holder's: nobody cancelled, recovered or claimed it since. */
export function highlightTiktokHeldBy(fence: HighlightTiktokFence): HighlightTiktokHeldBy {
  return {
    id: fence.id,
    generation: fence.generation,
    leaseOwner: fence.owner,
    status: HighlightTiktokPostStatus.POSTING,
  };
}
