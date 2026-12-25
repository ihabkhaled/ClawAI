import { AsyncLocalStorage } from 'node:async_hooks';
import { HttpStatus } from '@nestjs/common';
import { type UserEntitlements } from '@claw/shared-entitlements';
import { RoutingMode } from '@claw/shared-types';

import { type ResearchMode } from '../../../common/enums/research-mode.enum';
import { BusinessException } from '../../../common/errors';

import { type CreditTurn } from '../types/credit-turn.types';

const storage = new AsyncLocalStorage<CreditTurn>();

/** Runs a turn whose model calls are all held at the credit reserve, so an ended trial may use bought credit. */
export async function runInCreditTurn<T>(turn: () => Promise<T>): Promise<T> {
  return storage.run({ carried: false }, turn);
}

export function currentCreditTurn(): CreditTurn | undefined {
  return storage.getStore();
}

/** AUTO or the user's own pick; every other routing mode stays refused for an ended trial. */
export function isCreditPayableMode(routingMode: string): boolean {
  return routingMode === RoutingMode.AUTO || routingMode === RoutingMode.MANUAL_MODEL;
}

/** A send bought credit can pay asks for no research; its mode is checked once the thread is known. */
export function isCreditPayableResearch(researchMode: ResearchMode | string | undefined): boolean {
  return ['NONE', 'AUTO', undefined].includes(researchMode);
}

/** Refuses a turn bought credit carried when the mode it resolved to is not one credit pays. */
export function assertCreditTurnMode(routingMode: string): void {
  if (currentCreditTurn()?.carried === true && !isCreditPayableMode(routingMode)) {
    throw new BusinessException('Plan trial expired', 'PLAN_TRIAL_EXPIRED', HttpStatus.FORBIDDEN);
  }
}

/** The answer of such a send; a file turn has steps credit does not hold. */
export function isCreditPayableAnswer(routingMode: string, turnKind: string | undefined): boolean {
  return isCreditPayableMode(routingMode) && turnKind !== 'FILE';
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
