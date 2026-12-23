import { createHash, randomUUID } from 'node:crypto';

import { fileTryChargeId, type FileTryTurn, isFileTryChargeId } from '@claw/shared-entitlements';

import { FILE_TRY_CHARGE_TAG_MAX_LENGTH } from '../constants/file-try-refund.constants';
import type { PaygCallOptions } from '../types/payg.types';

/**
 * The name of one paid model call of a file try (ADR-319): the try's prefix and a tag. It is also the id of the
 * call's credit hold, so one name finds both what the plan counted and what the credit paid. A tag that is too long
 * or has a colon in it is made safe, never refused: a charge that cannot be named cannot be given back.
 */
export function fileTryCallId(turn: FileTryTurn, ...parts: readonly string[]): string {
  const raw = parts.join('.').replaceAll(':', '.');
  const tag =
    raw.length <= FILE_TRY_CHARGE_TAG_MAX_LENGTH
      ? raw
      : createHash('sha256').update(raw).digest('hex').slice(0, 32);
  return fileTryChargeId(turn, tag);
}

/** A model call of the writer of one file: every call is its own charge, so a retry is a charge of its own. */
export function writerCallId(turn: FileTryTurn, operationIndex: number): string {
  return fileTryCallId(turn, 'w', String(operationIndex), randomUUID().replaceAll('-', ''));
}

/** The charge id a call carries to the quota, if its request id names a file try. */
export function chargeIdOf(
  paygCall: Pick<PaygCallOptions, 'requestId'> | undefined,
): string | undefined {
  const id = paygCall?.requestId;
  return id !== undefined && isFileTryChargeId(id) ? id : undefined;
}
