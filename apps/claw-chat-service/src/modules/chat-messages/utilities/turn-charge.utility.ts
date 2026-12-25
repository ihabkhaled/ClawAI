import { HttpStatus } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

import { BusinessException } from '../../../common/errors';
import { RUN_INTERRUPTED_MESSAGE } from '../constants/background-run.constants';
import { TURN_INTERRUPTED_CODE } from '../constants/turn-charge.constants';
import { TurnChargeKind } from '../enums/turn-charge-kind.enum';
import type { TurnChargeClaims, TurnChargeScope } from '../types/turn-charge.types';
import type { LiveTurn } from '../types/turn-shutdown.types';

/** The routed turn the current async chain belongs to. */
const turnStorage = new AsyncLocalStorage<TurnChargeScope>();

/** Which of several answers to one message the current async chain belongs to (a Compare lane). */
const laneStorage = new AsyncLocalStorage<string>();

/** Runs one answer of many, so what it bills and makes is its own and not shared with its neighbours. */
export function runAsAnswerLane<T>(lane: string, work: () => T): T {
  return laneStorage.run(lane, work);
}

/** The lane of the current answer, or undefined for the single answer of a chat turn. */
export function currentAnswerLane(): string | undefined {
  return laneStorage.getStore();
}

/**
 * Thrown when the process hands a delivery back while it is shutting down and the turn has not started
 * its generation: another replica answers it from the start, so this one must start and write nothing.
 */
export class TurnAbandonedError extends Error {
  constructor() {
    super('The turn was handed back to another replica because this one is shutting down');
    this.name = 'TurnAbandonedError';
  }
}

/** The same for every delivery of one event; a regenerate or an edit publishes a new one. */
export function turnChargeKey(event: { messageId: string; timestamp: string }): string {
  return `${event.messageId}:${event.timestamp}`;
}

/**
 * Runs one delivery of a turn. A restart before the answer is stored delivers the turn again; what an
 * earlier delivery already billed is then not billed a second time.
 */
export function runAsChargedTurn<T>(
  claims: TurnChargeClaims | undefined,
  turnKey: string,
  work: () => T,
  live?: LiveTurn,
): T {
  return claims === undefined
    ? work()
    : turnStorage.run(
        { claims, turnKey, runId: randomUUID(), counts: new Map(), ...(live ? { live } : {}) },
        work,
      );
}

/** The routed turn's key: the same for a redelivery, new for a regenerate. Absent outside a routed turn. */
export function currentTurnKey(): string | undefined {
  return turnStorage.getStore()?.turnKey;
}

/** True once the shutdown handed this delivery back: nothing more is written for it. */
export function currentTurnAbandoned(): boolean {
  return turnStorage.getStore()?.live?.abandoned === true;
}

/**
 * Claims the next billed effect of this kind. Null outside a routed turn: nothing there is delivered
 * twice, so there is nothing to ask.
 */
export function claimTurnCharge(kind: TurnChargeKind): Promise<boolean> | null {
  const scope = turnStorage.getStore();
  if (scope === undefined) {
    return null;
  }
  const nth = (scope.counts.get(kind) ?? 0) + 1;
  scope.counts.set(kind, nth);
  return scope.claims.claim({
    turnKey: scope.turnKey,
    slot: `${kind}:${String(nth)}`,
    runId: scope.runId,
  });
}

/**
 * False when an earlier delivery of this turn already started a generation. One slot for the whole
 * turn, so a fallback to the next provider cannot start one either.
 */
export async function mayStartTurnGeneration(): Promise<boolean> {
  const scope = turnStorage.getStore();
  if (scope === undefined) {
    return true;
  }
  const live = scope.live;
  if (live !== undefined) {
    // A turn handed back before it began is answered from the start elsewhere; one already
    // generating goes on, and the claim below is its own.
    if (live.abandoned && !live.generationStarted) {
      return false;
    }
    // Set before the claim is answered: a claim in flight when the shutdown looks counts as started.
    live.generationStarted = true;
  }
  return scope.claims.claim({
    turnKey: scope.turnKey,
    slot: TurnChargeKind.GENERATION,
    runId: scope.runId,
  });
}

/** Throws for a turn handed back before it began: "no" would read as "already generated" and be answered. */
export function assertTurnNotHandedBack(): void {
  const live = turnStorage.getStore()?.live;
  if (live?.abandoned === true && !live.generationStarted) {
    throw new TurnAbandonedError();
  }
}

/** Ends the turn with the interrupted notice instead of paying for a second generation. */
export async function assertTurnMayStartGeneration(): Promise<void> {
  assertTurnNotHandedBack();
  if (!(await mayStartTurnGeneration())) {
    throw new BusinessException(
      RUN_INTERRUPTED_MESSAGE,
      TURN_INTERRUPTED_CODE,
      HttpStatus.CONFLICT,
    );
  }
}
