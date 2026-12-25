import { AsyncLocalStorage } from 'node:async_hooks';
import { type UserEntitlements } from '@claw/shared-entitlements';
import { RoutingMode } from '@claw/shared-types';

import { type ResearchMode } from '../../../common/enums/research-mode.enum';

import { type CreditTurn } from '../types/credit-turn.types';

const storage = new AsyncLocalStorage<CreditTurn>();

/** Runs a turn whose model calls are all held at the credit reserve, so an ended trial may use bought credit. */
export async function runInCreditTurn<T>(turn: () => Promise<T>): Promise<T> {
  return storage.run({ carried: false }, turn);
}

export function currentCreditTurn(): CreditTurn | undefined {
  return storage.getStore();
}

/** A send bought credit can pay: a model the user picked and no research asked for. */
export function isCreditPayableSend(
  provider: string | undefined,
  model: string | undefined,
  researchMode: ResearchMode | string | undefined,
): boolean {
  return Boolean(provider) && Boolean(model) && ['NONE', 'AUTO', undefined].includes(researchMode);
}

/** The answer of such a send; a file turn has steps credit does not hold. */
export function isCreditPayableAnswer(routingMode: string, turnKind: string | undefined): boolean {
  return routingMode === RoutingMode.MANUAL_MODEL && turnKind !== 'FILE';
}

/** Every gate value off: `featureAccess`, the plan's own gates, and the unlock bought credit gives. */
export function withPlanFeaturesOff(entitlements: UserEntitlements): UserEntitlements {
  const { plan } = entitlements;
  return {
    ...entitlements,
    featureAccess: allOff(entitlements.featureAccess),
    hasPaygCredit: false,
    ...(plan ? { plan: { ...plan, featureGates: allOff(plan.featureGates) } } : {}),
  };
}

function allOff<T extends object>(gates: T | undefined): T {
  return Object.fromEntries(Object.keys(gates ?? {}).map((gate) => [gate, false])) as T;
}
