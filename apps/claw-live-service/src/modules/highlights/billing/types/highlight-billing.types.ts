import type { PaygHold } from '@claw/shared-entitlements';
import type { HighlightPauseReason } from '@claw/shared-types';

import type {
  HighlightChargeKind,
  HighlightSpendKind,
  HighlightSpendReservation as HighlightSpendReservationRow,
} from '../../../../generated/prisma';
import type {
  HighlightFixedCharge,
  HighlightSpendTicket,
} from '../../contracts/types/highlight-charge.types';
import type { HighlightFixedHoldKind } from '../enums/highlight-fixed-hold-kind.enum';
import type { HighlightFixedOpenKind } from '../enums/highlight-fixed-open-kind.enum';
import type { HighlightReserveRecordKind } from '../enums/highlight-reserve-record-kind.enum';

/**
 * What one category of platform charge may add up to for a job (ADR-303): the ledger rows and the open
 * reservations whose key starts with `keyPrefix`, summed under the job's lock, never more than
 * `capMicroUsd`.
 */
export type HighlightSpendAllowance = {
  keyPrefix: string;
  capMicroUsd: bigint;
};

export type HighlightSpendRequest = {
  jobId: string;
  kind: HighlightSpendKind;
  /** The fixed charge key or the picked call's request id. */
  reservationKey: string;
  maxMicroUsd: bigint;
  /** When set, the reservation is cut to the room left in the allowance, and refused when there is none. */
  allowance?: HighlightSpendAllowance;
};

export type HighlightReserveRecord =
  | { kind: HighlightReserveRecordKind.RESERVED; ticket: HighlightSpendTicket }
  | { kind: Exclude<HighlightReserveRecordKind, HighlightReserveRecordKind.RESERVED> };

/** An open reservation row with the lease facts of its job, read by recovery. */
export type HighlightOpenReservation = HighlightSpendReservationRow & {
  job: { generation: number };
};

/** The immutable ledger row of one fixed charge. */
export type HighlightFixedLedgerEntry = {
  idempotencyKey: string;
  userId: string;
  jobId: string;
  kind: HighlightChargeKind;
  units: number;
  microUsd: bigint;
  reservationId: string | null;
  policyVersion: number;
};

/** A fixed-price unit whose work is done, ready to be written and settled. */
export type HighlightFixedWorkDone<TResult> = {
  charge: HighlightFixedCharge;
  ticket: HighlightSpendTicket;
  hold: PaygHold;
  value: TResult;
  /** What is due for the work, at most the held price. */
  due: bigint;
};

export type HighlightFixedHold =
  | { kind: HighlightFixedHoldKind.HELD; hold: PaygHold; heldAtMs: number }
  | { kind: HighlightFixedHoldKind.REFUSED };

/** Who a recorded charge must belong to. */
export type HighlightChargeOwner = Pick<HighlightFixedCharge, 'userId' | 'jobId'>;

/** What is true before a fixed-price unit's work runs. */
export type HighlightFixedOpen =
  | { kind: HighlightFixedOpenKind.PAUSED; reason: HighlightPauseReason }
  /** The key is already in the ledger: run the work again, charge nothing. */
  | { kind: HighlightFixedOpenKind.CHARGED }
  /** A zero price: nothing is held; one ledger row follows the work. */
  | { kind: HighlightFixedOpenKind.FREE }
  | {
      kind: HighlightFixedOpenKind.HELD;
      ticket: HighlightSpendTicket;
      hold: PaygHold;
      heldAtMs: number;
    };

/** A held unit whose work is done, before the hold is renewed and the ledger written. */
export type HighlightFixedHeldWork<TResult> = HighlightFixedWorkDone<TResult> & {
  heldAtMs: number;
};

/** The hold of a platform call: its charge, cut to what was reserved, and the step's open facts. */
export type HighlightPlatformOpen = {
  /** The charge as reserved: its amount is what is held, which may be less than the call's maximum. */
  charge: HighlightFixedCharge;
  open: HighlightFixedOpen;
};

/** The job facts a platform charge is quoted from (the same inputs the estimate had at creation). */
export type HighlightPlatformQuoteFacts = {
  userId: string;
  planSlug: string;
  policyVersion: number;
  durationMs: number;
  clipCount: number;
  clipMinMs: number;
  clipMaxMs: number;
  models: Array<{ position: number; provider: string; model: string }>;
};
