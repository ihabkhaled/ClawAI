import type { PaygHold } from '@claw/shared-entitlements';

import type { LiveCreditRefusal } from '../../../common/enums/live-credit-refusal.enum';
import type { LiveSettleOutcome } from '../../../common/enums/live-settle-outcome.enum';
import type {
  LiveChargeKind,
  LiveSessionState,
  LiveViewerSession,
} from '../../../generated/prisma';
import type { PrismaSession } from '../../../generated/prisma/client';
import type { LivePlanPolicy } from '../../policy/types/live-policy.types';

/** The session fields billing reads. A full LiveViewerSession row satisfies it. */
export type LiveBillableSession = Pick<
  LiveViewerSession,
  | 'id'
  | 'userId'
  | 'runId'
  | 'state'
  | 'paidApprovedAt'
  | 'spendingCapMicroUsd'
  | 'spentMicroUsd'
  | 'nextBlockIndex'
  | 'pendingSeconds'
>;

export interface LiveSettleOptions {
  /** Closing settlement: record charges but never change the session state (detach sets it). */
  final?: boolean;
}

export interface LiveSettleResult {
  outcome: LiveSettleOutcome;
  state: LiveSessionState;
}

/** Everything one settlement decides with, read once. */
export interface LiveSettleContext {
  policyVersion: number;
  plan: LivePlanPolicy;
  graceSeconds: number;
  month: string;
  now: Date;
  final: boolean;
}

/** One block being settled: which index, how many seconds. */
export interface LiveBlock {
  session: LiveBillableSession;
  blockIndex: number;
  seconds: number;
  key: string;
}

export interface LiveChargeInput {
  idempotencyKey: string;
  userId: string;
  sessionId: string;
  runId: string | null;
  kind: LiveChargeKind;
  seconds: number;
  microUsd: bigint;
  reservationId: string | null;
  policyVersion: number;
  /** Set on a CORRECTION row: the charge it reverses. */
  correctsId?: string;
}

/** Fields applied to the session when a block is committed. */
export interface LiveSessionAdvance {
  sessionId: string;
  expectedBlockIndex: number;
  seconds: number;
  state?: LiveSessionState;
  spentMicroUsd?: bigint;
}

export type LiveTx = PrismaSession;

/** A per-token model call as the provider reported it; auth prices it. */
export interface LiveOwedTokenCall {
  provider: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
}

/** What is being collected: a stated price, or a model call auth prices from its tokens. */
export type LiveOwedAmount = { fixedMicroUsd: bigint } | { call: LiveOwedTokenCall };

/**
 * A new row of the owed-charge outbox. `microUsd` null = not priced yet (the plan was unknown), or a
 * token-priced call, which carries the `LiveOwedTokenCall` fields instead.
 */
export interface LiveOwedChargeInput extends Partial<LiveOwedTokenCall> {
  chargeKey: string;
  userId: string;
  surface: string;
  workflow?: string | null;
  sessionId?: string | null;
  runId?: string | null;
  seconds?: number;
  usageMonth?: string | null;
  microUsd: bigint | null;
  paidApproved?: boolean;
  capLeftMicroUsd?: bigint | null;
  reservationId?: string | null;
  nextAttemptAt: Date;
}

export type LivePaidReserveResult =
  { held: true; hold: PaygHold } | { held: false; refusal: LiveCreditRefusal };

export interface LiveUsageView {
  month: string;
  freeSecondsTotal: number;
  freeSecondsUsed: number;
  paidMicroUsdPerMinute: number;
  graceSeconds: number;
  policyVersion: number;
}
