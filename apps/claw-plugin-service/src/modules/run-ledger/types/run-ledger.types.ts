import type { CallEffect } from '../../../common/enums/call-effect.enum';
import type { RunClaimState } from '../../../generated/prisma';

/**
 * What chat-service sends with a call of a user request: the request's id (one value for all lanes, tiers, fallbacks,
 * lab steps and redeliveries), the loop that makes the call, and this call's number among that loop's calls of the tool.
 */
export type RunTag = { id: string; owner: string; ordinal: number };

export type ClaimInput = {
  userId: string;
  run: RunTag;
  /** The install or server id the call goes to. */
  targetKey: string;
  toolName: string;
  callId: string;
};

export type ClaimRow = {
  id: string;
  userId: string;
  runId: string;
  targetKey: string;
  toolName: string;
  ordinal: number;
  ownerId: string;
  callId: string;
  state: RunClaimState;
  outcome: string | null;
  errorCode: string | null;
  unknown: boolean;
  content: string | null;
  truncated: boolean;
  createdAt: Date;
  settledAt: Date | null;
  expiresAt: Date;
};

export type NewClaim = Pick<
  ClaimRow,
  | 'id'
  | 'userId'
  | 'runId'
  | 'targetKey'
  | 'toolName'
  | 'ordinal'
  | 'ownerId'
  | 'callId'
  | 'expiresAt'
> & { ownerKey: string | null };

export type RunKey = Pick<ClaimRow, 'userId' | 'runId' | 'targetKey' | 'toolName'>;

/** What a settled claim stores for a later call to be answered with. */
export type SettleClaim = {
  outcome: string;
  errorCode: string | null;
  /** The call was sent and its result is not known: never repeated, said honestly. */
  unknown: boolean;
  /** Capped, fenced result text; null when the setting keeps none or the turn keeps no data. */
  content: string | null;
  truncated: boolean;
};

export type ReplayOutcome = {
  outcome: string;
  errorCode: string | null;
  content: string | null;
  truncated: boolean;
};

export type UnknownReason = 'OUTCOME_UNKNOWN' | 'IN_PROGRESS' | 'LEDGER_UNAVAILABLE';

/** The answer to "may this call run?". */
export type ClaimDecision =
  | { kind: 'PROCEED'; claimId: string }
  | { kind: 'REPLAY'; replay: ReplayOutcome }
  | { kind: 'UNKNOWN'; reason: UnknownReason };

/** A claim decision that answers a call (nothing to run). */
export type Answered = Exclude<ClaimDecision, { kind: 'PROCEED' }>;

/** Inside one claim attempt: the answer, "somebody else won the race, read again", or "nothing to answer". */
export type ClaimStep = ClaimDecision | 'RETRY' | 'NONE';

export type RunLedgerSettings = {
  retentionMs: number;
  waitMs: number;
  staleMs: number;
  replayMaxBytes: number;
};

/** What to do with a claim once the call has ended. */
export type ClaimDisposition = 'KEEP' | 'KEEP_UNKNOWN' | 'RELEASE';

/** What the invoke path knows when the call that held a claim has ended. */
export type EndedCall = {
  outcome: string;
  errorCode: string | null;
  /** What the call may have done when it came back with no answer (see ExecutionResult). */
  effect?: CallEffect;
  /** The raw tool text; fenced and capped here before it is stored. */
  text: string;
  truncated: boolean;
  slug: string;
  toolName: string;
  /** The result cap of the call; the stored excerpt is never larger. */
  maxBytes: number;
  /** False for a zero-retention turn: nothing of the result is stored. */
  keepResult: boolean;
};
