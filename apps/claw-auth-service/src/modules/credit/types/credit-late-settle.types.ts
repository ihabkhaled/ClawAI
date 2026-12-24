import { type WeightedUsageRecord } from '../../../generated/prisma';
import { type CreditLateSettleState } from '../enums/credit-late-settle-state.enum';

export type CreditLateSettleInput = {
  record: WeightedUsageRecord;
  /** What the user is to be charged (vendor cost plus any media margin), before the cap at the hold. */
  actualMicroUsd: bigint;
  /** The vendor cost and the margin behind that charge, kept on the usage row. Absent on a retry from the outbox. */
  vendorMicroUsd?: bigint;
  marginBps?: number | null;
  surface: string | null;
  workflow: string | null;
};

export type CreditLateSettleRow = {
  id: string;
  reservationId: string;
  userId: string;
  state: string;
  actualMicroUsd: bigint;
  chargedMicroUsd: bigint;
  shortfallMicroUsd: bigint;
  attempts: number;
  lastErrorCode: string | null;
  createdAt: Date;
  updatedAt: Date;
  bookedAt: Date | null;
};

export type CreditLateSettleBooking = {
  reservationId: string;
  userId: string;
  walletId: string;
  grantMicroUsd: bigint;
  purchasedMicroUsd: bigint;
  provider: string;
  model: string;
  surface: string | null;
  workflow: string | null;
  sourceEventId: string;
  reason: string;
};

/** DUPLICATE: the ledger already holds this settle. CONTENDED: the wallet moved under us; read it again. */
export type CreditLateSettleBookingResult =
  | { status: 'BOOKED'; availableAfterMicroUsd: bigint; periodGrantMicroUsd: bigint }
  | { status: 'DUPLICATE' }
  | { status: 'CONTENDED' };

export type CreditLateSettleView = {
  reservationId: string;
  userId: string;
  state: CreditLateSettleState;
  actualMicroUsd: string;
  chargedMicroUsd: string;
  shortfallMicroUsd: string;
  attempts: number;
  createdAt: string;
  bookedAt: string | null;
};
