import { fileTryEndVerdict } from '@claw/shared-types';

import { FeatureUsageState } from '../../../generated/prisma';
import { FileTurnVerdict } from '../enums/file-turn-verdict.enum';
import { type FileTurnHold } from '../types/file-try-refund.types';

/**
 * Whether the model tokens of a turn's file try are owed back (ADR-319). The turn decides, not one slot:
 *  - a slot that was delivered (CONSUMED) means the user got a file: nothing is refunded;
 *  - a slot still held (RESERVED) means the try is not over: wait;
 *  - every slot released with an end that is our fault: refund. One end that is not ours (the user pressed Stop,
 *    the answer was handed over as text, a limit) keeps the tokens, since the user then got what they asked for
 *    or ended it themselves.
 * No slot at all is nothing to refund.
 */
export function fileTurnVerdict(holds: readonly FileTurnHold[]): FileTurnVerdict {
  if (holds.length === 0 || holds.some((hold) => hold.state === FeatureUsageState.CONSUMED)) {
    return FileTurnVerdict.NOT_OWED;
  }
  if (holds.some((hold) => hold.state === FeatureUsageState.RESERVED)) {
    return FileTurnVerdict.PENDING;
  }
  return holds.every((hold) => fileTryEndVerdict(hold.releaseCode))
    ? FileTurnVerdict.REFUND
    : FileTurnVerdict.NOT_OWED;
}
