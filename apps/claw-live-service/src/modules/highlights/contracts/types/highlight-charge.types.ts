import type {
  HighlightAspect,
  HighlightModelAdmissionView,
  HighlightPauseReason,
  HighlightPolicyConfig,
} from '@claw/shared-types';

import type { HighlightChargeKind } from '../../../../generated/prisma';
import type { HighlightChargeOutcomeKind } from '../enums/highlight-charge-outcome-kind.enum';
import type { HighlightSpendOutcomeKind } from '../enums/highlight-spend-outcome-kind.enum';

/** One fixed-price unit of HIGHLIGHT_STUDIO work. */
export type HighlightFixedCharge = {
  /** See highlightAnalysisChargeKey and highlightRenderChargeKey. */
  idempotencyKey: string;
  jobId: string;
  userId: string;
  kind: HighlightChargeKind;
  /** Source minutes or renditions of the whole unit, also when only a share of it is due. */
  units: number;
  /** The price of the whole unit: what is reserved and held. */
  amountMicroUsd: bigint;
  policyVersion: number;
  signal: AbortSignal;
};

export type HighlightChargeCompleted<TResult> = {
  kind: HighlightChargeOutcomeKind.COMPLETED;
  value: TResult;
  /** 0 for a zero price, or when this key was already charged. */
  chargedMicroUsd: bigint;
};

/** Nothing was held or charged, and the work did not run. */
export type HighlightChargePaused = {
  kind: HighlightChargeOutcomeKind.PAUSED;
  reason: HighlightPauseReason;
};

export type HighlightChargeOutcome<TResult> =
  HighlightChargeCompleted<TResult> | HighlightChargePaused;

/** A reserved, not yet settled part of a job's approved maximum (ChargePort.reserveSpend). */
export type HighlightSpendTicket = {
  ticketId: string;
  jobId: string;
  /** The most the call may cost; counts against the cap until the ticket is settled. */
  reservedMicroUsd: bigint;
};

export type HighlightSpendReserved = {
  kind: HighlightSpendOutcomeKind.RESERVED;
  ticket: HighlightSpendTicket;
};

/** Nothing was reserved: the approved maximum would be passed, or the wallet refused. */
export type HighlightSpendPaused = {
  kind: HighlightSpendOutcomeKind.PAUSED;
  reason: HighlightPauseReason;
};

export type HighlightSpendReservation = HighlightSpendReserved | HighlightSpendPaused;

export type HighlightEstimateInput = {
  userId: string;
  planSlug: string;
  policy: HighlightPolicyConfig;
  sourceDurationMs: number;
  clipCount: number;
  aspect: HighlightAspect;
  picks: readonly HighlightModelAdmissionView[];
};

export type HighlightEstimate = {
  lowMicroUsd: bigint;
  highMicroUsd: bigint;
  sourceMinutes: number;
  renditionCount: number;
  /**
   * About the most daily tokens the picks' judge and copy calls use (ADR-257), with repairs. A
   * figure for every plan: a Free job's calls use the user's tokens too. Never a price.
   */
  dailyTokens: number;
};
