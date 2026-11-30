import { HighlightSpendKind } from '../../../../generated/prisma';
import { HIGHLIGHT_MODEL_REPAIR_SUFFIX } from '../../contracts/constants/highlight-model-call.constants';
import {
  HIGHLIGHT_AUTH_DEBIT_MAX_GROUPS,
  HIGHLIGHT_AUTH_DEBIT_MAX_REQUEST_IDS,
} from '../constants/highlight-wallet.constants';
import type { HighlightDebitGroup, HighlightHoldKey } from '../types/highlight-wallet.types';

/**
 * The ids auth holds money under. A fixed unit's hold is named by its charge key. A pick's is chat's
 * request id: the reservation key, and the same with the repair suffix (one reservation key covers
 * both dials).
 */
export function highlightDebitGroups(holds: readonly HighlightHoldKey[]): HighlightDebitGroup[] {
  const ids = new Map<string, Set<string>>();
  for (const hold of holds) {
    const known = ids.get(hold.jobId) ?? new Set<string>();
    known.add(hold.reservationKey);
    if (hold.kind === HighlightSpendKind.MODEL) {
      known.add(`${hold.reservationKey}${HIGHLIGHT_MODEL_REPAIR_SUFFIX}`);
    }
    ids.set(hold.jobId, known);
  }
  return [...ids].map(([key, requestIds]) => ({ key, requestIds: [...requestIds] }));
}

/** Splits the groups into questions auth accepts. A group is never split over two. */
export function highlightDebitBatches(
  groups: readonly HighlightDebitGroup[],
): HighlightDebitGroup[][] {
  const batches: HighlightDebitGroup[][] = [];
  let size = 0;
  for (const group of groups) {
    const current = batches.at(-1);
    const fits =
      current !== undefined &&
      current.length < HIGHLIGHT_AUTH_DEBIT_MAX_GROUPS &&
      size + group.requestIds.length <= HIGHLIGHT_AUTH_DEBIT_MAX_REQUEST_IDS;
    if (fits) {
      current.push(group);
      size += group.requestIds.length;
    } else {
      batches.push([group]);
      size = group.requestIds.length;
    }
  }
  return batches;
}
