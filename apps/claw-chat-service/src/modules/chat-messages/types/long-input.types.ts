import type { PaygSurface, TokenLedgerContext } from '@claw/shared-types';

import type { ChatMessage } from '../../../generated/prisma';
import type { AssembledContext } from './context.types';
import type { LlmResponse, MessageRoutedData, ThreadSettings } from './execution.types';

export type { OversizedFile } from './oversized-file.types';

/** The parts that will be read: all of them, or an even sample when there are too many. */
export type LongInputPlan = {
  total: number;
  picked: Array<{ index: number; text: string }>;
};

/** Everything one reading of oversized files needs on the normal chat path (the payload names the model). */
export type LongInputReadRequest = {
  context: AssembledContext;
  payload: MessageRoutedData;
  threadSettings: ThreadSettings | undefined;
  request: string;
};

/** One file's notes as read. `complete` is false when any part or merge call failed or was not made. */
export type LongReadNotes = {
  text: string;
  complete: boolean;
};

/** A model that works beside others (Compare, Consensus): its narration names it and rides its lane. */
export type LongLane = {
  laneId: string;
  provider: string;
  model: string;
};

/** Where a part-by-part answer streams as it completes. */
export type LongStream = {
  messageId: string;
  laneId?: string;
  parallelGroupId?: string;
};

/**
 * One model's reading job (ADR-231, amended 2026-11-28): who reads, with which window, metered how and shown where.
 * Normal chat, Compare lanes, Consensus candidates, Escalation tiers and the labs all read through the same reader
 * with a target of their own.
 */
export type LongReadTarget = {
  provider: string;
  model: string;
  routingMode?: string | undefined;
  threadId: string;
  /** Prefix of every metered request id of this reading; unique per model of a run. */
  requestKey: string;
  /** THIS model's window and the thread's output reserve: parts are sized from it. */
  threadSettings: ThreadSettings | undefined;
  /** The ledger column the reading is metered under (the surface's own). */
  ledgerContext: TokenLedgerContext;
  /** Most parts read per file; fewer when several lanes read in the same run. */
  maxParts?: number | undefined;
  lane?: LongLane | undefined;
  /** Where each-part results stream; absent means the answer is returned whole. */
  stream?: LongStream | undefined;
  /** True once the user pressed Stop: no further part is read. */
  stopped?: (() => boolean) | undefined;
  /** The coding agent's surface: every part is then admitted on the token quota like its other model calls. */
  surface?: PaygSurface | undefined;
  /** Aborts the parts in flight. */
  signal?: AbortSignal | undefined;
  /** Told of every part the provider answered (or had when a Stop billed it), for the run's usage. */
  onReply?: ((reply: LlmResponse) => Promise<void>) | undefined;
  /** Notes (and the each-part verdict) are reused by later calls of the same model in this run. */
  shareNotes?: boolean | undefined;
};

/** Everything one reading needs, whichever surface asks for it. */
export type LongReadRequest = {
  context: AssembledContext;
  /** What the user asked: every part is read for it. */
  request: string;
  target: LongReadTarget;
  /** False for a call that only needs notes (a persona, a grader): the each-part judge is not asked. */
  allowEachPart: boolean;
};

/** Everything a long answer's continuation needs on the normal chat path. */
export type LongOutputRequest = {
  response: LlmResponse;
  context: AssembledContext;
  payload: MessageRoutedData;
  threadSettings: ThreadSettings | undefined;
  /** The latest user message: the synthetic turns are built from it. */
  anchor: ChatMessage | undefined;
};

/** What continuing a cut answer needs, whichever surface made the call. */
export type LongContinuation = {
  response: LlmResponse;
  context: AssembledContext;
  threadId: string;
  /** The latest user message: the synthetic turns are built from it. */
  anchor: ChatMessage | undefined;
  lane?: LongLane | undefined;
  /** True once the user pressed Stop: no further round is asked. */
  stopped?: (() => boolean) | undefined;
};

/**
 * What reading produced: the context the answer is written from (notes in place of oversized files), or, when the
 * request is carried out on every part, the finished answer itself.
 */
export type LongInputResult = {
  context: AssembledContext;
  answer: LlmResponse | null;
};

/** The thread's Stop key held for the length of one piece of work. */
export type StopScope = {
  /** True once the user pressed Stop (a run that was merely replaced by a newer one is not a Stop). */
  stopped: () => boolean;
  /** Gives the key back when this scope took it; a key a turn already held stays held. */
  close: () => void;
};
