import { AsyncLocalStorage } from 'node:async_hooks';

import type { PaidRequestGate } from '../types/paid-request.types';

const scope = new AsyncLocalStorage<PaidRequestGate>();

/** Runs `work` so that every network request it makes asks `gate` first. */
export function runWithPaidRequestGate<T>(
  gate: PaidRequestGate,
  work: () => Promise<T>,
): Promise<T> {
  return scope.run(gate, work);
}

export function paidRequestGate(): PaidRequestGate | undefined {
  return scope.getStore();
}
