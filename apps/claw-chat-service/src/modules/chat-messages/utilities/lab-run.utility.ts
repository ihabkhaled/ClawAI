import { AsyncLocalStorage } from 'node:async_hooks';
import type { TokenLedgerContext } from '@claw/shared-types';

import { LAB_LEDGER_CONTEXTS } from '../constants/lab-run.constants';
import type { LabRunState } from '../types/lab-run.types';

/** The lab run the current async chain belongs to. The background work a lab starts inherits it. */
const labRunStorage = new AsyncLocalStorage<LabRunState>();

export function newLabRunState(requireOwnPrice = true): LabRunState {
  return {
    requireOwnPrice,
    startedAt: new Date().toISOString(),
    calls: 0,
    spentTokens: 0,
    heldTokens: 0,
    admittedTargets: new Set<string>(),
    stopChecks: [],
  };
}

/** Runs `work`, and everything it starts, as one lab run with its own ceilings. */
export function runAsLabRun<T>(work: () => T, state: LabRunState = newLabRunState()): T {
  return labRunStorage.run(state, work);
}

/** A run of Compare, Consensus or Escalation: they keep billing a stand-in rate, as before the other labs opened. */
export function runAsLabRunKeepingStandInPrices<T>(work: () => T): T {
  return runAsLabRun(work, newLabRunState(false));
}

export function currentLabRun(): LabRunState | undefined {
  return labRunStorage.getStore();
}

/** Lets the thread's Stop end the run: no further model is called once `stopped` answers true. */
export function bindLabRunStop(stopped: () => boolean): void {
  currentLabRun()?.stopChecks.push(stopped);
}

export function isLabRunStopped(state: LabRunState | undefined): boolean {
  return state?.stopChecks.some((stopped) => stopped()) === true;
}

/**
 * True for a model call a lab makes. A lab ledger context says so by itself; the Compare judge, critic and
 * helpers carry a context chat shares, so they count when they run inside a lab run.
 */
export function isLabCall(ledgerContext: TokenLedgerContext): boolean {
  return LAB_LEDGER_CONTEXTS.has(ledgerContext) || currentLabRun() !== undefined;
}
