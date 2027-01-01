import { type FileAllowanceFeature } from '../types/file-generation-queue.types';
import type { JsonObject } from '../../../common/types/database-json.types';

/** Names the token reservation of one attempt of a job, the same in every process. */
export function tokenHoldId(generationId: string, attempt: Date): string {
  return `file:${generationId}:${String(attempt.getTime())}`;
}

/** The event that puts a file reservation on a job's log; none when there is nothing to settle. */
export function reservationEvents(
  reservationId: string | undefined,
  feature: FileAllowanceFeature | undefined,
): JsonObject[] {
  return reservationId === undefined
    ? []
    : [{ reservationId, pending: true, ...(feature === undefined ? {} : { feature }) }];
}
