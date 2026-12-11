import { HttpStatus } from '@nestjs/common';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

import { BusinessException } from '../../../common/errors';
import { RUN_INTERRUPTED_MESSAGE } from '../constants/background-run.constants';
import { TURN_INTERRUPTED_CODE } from '../constants/turn-charge.constants';
import { TurnChargeKind } from '../enums/turn-charge-kind.enum';
import type { TurnChargeClaims, TurnChargeScope } from '../types/turn-charge.types';

/** The routed turn the current async chain belongs to. */
const turnStorage = new AsyncLocalStorage<TurnChargeScope>();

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
): T {
  return claims === undefined
    ? work()
    : turnStorage.run({ claims, turnKey, runId: randomUUID(), counts: new Map() }, work);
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
  return (
    scope === undefined ||
    scope.claims.claim({
      turnKey: scope.turnKey,
      slot: TurnChargeKind.GENERATION,
      runId: scope.runId,
    })
  );
}

/** Ends the turn with the interrupted notice instead of paying for a second generation. */
export async function assertTurnMayStartGeneration(): Promise<void> {
  if (!(await mayStartTurnGeneration())) {
    throw new BusinessException(
      RUN_INTERRUPTED_MESSAGE,
      TURN_INTERRUPTED_CODE,
      HttpStatus.CONFLICT,
    );
  }
}
