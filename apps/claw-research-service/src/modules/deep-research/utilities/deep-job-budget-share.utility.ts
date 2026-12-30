import type { BudgetShares } from '../types/deep-discovery.types';

/**
 * Splits what a job may still spend between reads that run side by side. Handing every read the whole rest would let
 * a wave spend the cap once per read, and handing it all to the first would leave the others nothing. A share is what
 * is left after the shares still held, divided by the reads that have not started, so all shares together never pass
 * the cap. `moneyLeft` is asked each time: a finished read has booked its real cost by then.
 */
export function shareOfBudget(reads: number, moneyLeft: () => number | null): BudgetShares {
  let waiting = reads;
  let held = 0;
  return {
    take: () => {
      const left = moneyLeft();
      const share =
        left === null ? null : Math.max(0, Math.floor((left - held) / Math.max(1, waiting)));
      waiting -= 1;
      held += share ?? 0;
      return share;
    },
    giveBack: (share) => {
      held -= share ?? 0;
    },
  };
}

/**
 * The money one wave has left, less what its link reads took from a ledger job's cap (paid, or held for good): that
 * money is booked on the job's charge rows, so the slice's own tally never sees it.
 */
export function capOfWave(moneyLeft: () => number | null): {
  moneyLeft: () => number | null;
  takeFromCap: (microUsd: number) => void;
} {
  let taken = 0;
  return {
    moneyLeft: () => {
      const left = moneyLeft();
      return left === null ? null : left - taken;
    },
    takeFromCap: (microUsd) => {
      taken += microUsd;
    },
  };
}
