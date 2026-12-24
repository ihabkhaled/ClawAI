import { AsyncLocalStorage } from 'node:async_hooks';

import type { RuntimeV2StepScope } from '../types/runtime-v2-run-totals.types';

/**
 * The turn being worked on, for numbering its model calls.
 *
 * A step's record is keyed by the turn and the call's place in it ("result-7:2"),
 * never by something random, so delivering the same result again overwrites the
 * records it wrote the first time. Carried by async context because the calls are
 * made several layers below the turn (repairs, corrections, retries) and every
 * one of those signatures would otherwise grow a parameter.
 */
const stepStorage = new AsyncLocalStorage<RuntimeV2StepScope>();

/** Runs `work`, and every model call it makes, as turn `turnKey`. */
export function runWithStepScope<T>(turnKey: string, work: () => T): T {
  return stepStorage.run({ turnKey, taken: 0 }, work);
}

/** The turn in progress, or undefined outside one (nothing is recorded then). */
export function currentStepScope(): RuntimeV2StepScope | undefined {
  return stepStorage.getStore();
}

/** The record field of the turn's next model call. */
export function nextStepField(scope: RuntimeV2StepScope): string {
  scope.taken += 1;
  return `${scope.turnKey}:${String(scope.taken)}`;
}
