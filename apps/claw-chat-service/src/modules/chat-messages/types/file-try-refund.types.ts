import type { FileTryRefund, FileTryTurn } from '@claw/shared-entitlements';

import type { WrittenFile } from './link-file-turn.types';

/** What the refund notice needs of access control: ask for the refund of one turn's file try. */
export type RefundingAccess = {
  refundFileTry: (userId: string, turn: FileTryTurn) => Promise<FileTryRefund>;
};

/** A written file that was not made. */
export type FailedWrite = Extract<WrittenFile, { made: false }>;
