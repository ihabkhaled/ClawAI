import type { TurnChargeKind } from '../enums/turn-charge-kind.enum';

/** One billed effect of one turn, claimed by one run of it. */
export type TurnChargeClaim = {
  turnKey: string;
  slot: string;
  runId: string;
};

/** Answers true when `runId` may bill the slot: it claimed it now, or earlier in the same run. */
export type TurnChargeClaims = {
  claim: (charge: TurnChargeClaim) => Promise<boolean>;
};

export type TurnChargeScope = {
  claims: TurnChargeClaims;
  turnKey: string;
  runId: string;
  counts: Map<TurnChargeKind, number>;
};
