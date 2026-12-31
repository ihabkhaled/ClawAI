import { MessageRole } from '../../../generated/prisma';

import type { RunOrderRow } from '../types/run-order.types';

/**
 * True when a newer message still waits for its answer, so this run's end frame would end THAT run's live view
 * (a second send while the first answer was running). Regenerating an older answer is not superseded: the newer
 * message already has its own answer.
 */
export function isSupersededRun(
  newestFirst: readonly RunOrderRow[],
  sourceMessageId: string,
): boolean {
  const latestUser = newestFirst.find((row) => row.role === MessageRole.USER);
  return latestUser === undefined || latestUser.id === sourceMessageId
    ? false
    : !newestFirst.some(
        (row) =>
          (row.metadata as Record<string, unknown> | null)?.['sourceMessageId'] === latestUser.id,
      );
}
