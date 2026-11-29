import type { PaygHold } from '@claw/shared-entitlements';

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
import type { HighlightReserveRecordKind } from '../enums/highlight-reserve-record-kind.enum';

export type HighlightSpendRequest = {
  jobId: string;
  kind: HighlightSpendKind;
  /** The fixed charge key or the picked call's request id. */
  reservationKey: string;
  maxMicroUsd: bigint;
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
