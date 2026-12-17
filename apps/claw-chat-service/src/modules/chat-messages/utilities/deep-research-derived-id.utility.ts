import { createHash } from 'node:crypto';

import type { DeepResearchIdPart } from '../enums/deep-research-start-kind.enum';

/** A stable UUID-shaped id for one send, so a network retry lands on the same rows. */
export function derivedId(
  userId: string,
  clientRequestId: string,
  part: DeepResearchIdPart,
): string {
  const hex = createHash('sha256').update(`${userId}:${clientRequestId}:${part}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
