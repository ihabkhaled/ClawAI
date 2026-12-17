import { ResearchSourceType } from '../../../generated/prisma';
import { FreeSourceId } from '../../free-discovery/enums/free-source-id.enum';

/** What a free source's results are when the address alone does not say (news index: news; small web: blogs). */
export const DEEP_FREE_SOURCE_TYPES: ReadonlyMap<FreeSourceId, ResearchSourceType> = new Map([
  [FreeSourceId.GDELT, ResearchSourceType.NEWS],
  [FreeSourceId.MARGINALIA, ResearchSourceType.BLOG],
]);
