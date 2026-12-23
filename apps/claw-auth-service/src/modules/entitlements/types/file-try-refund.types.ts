import { type FileTryTurn } from '@claw/shared-types';

/** The slots of one chat turn that wait for their refund, with the most attempts any of them has had. */
export type PendingTurn = { userId: string; ids: string[]; attempts: number; turn: FileTryTurn };
