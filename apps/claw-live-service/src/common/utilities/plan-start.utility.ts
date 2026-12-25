import { HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { PaygMayStartResult } from '@claw/shared-entitlements';
import { BillingErrorCode } from '@claw/shared-types';

const logger = new Logger('PlanStart');

/**
 * `may-start` with one retry when auth gave no usable answer, so a short slowness does not refuse new
 * work. The question only reads, so asking again moves no money. A second failure still refuses.
 */
export async function askPlanStart(
  ask: () => Promise<PaygMayStartResult>,
): Promise<PaygMayStartResult> {
  const answer = await ask();
  return !answer.allowed && answer.reason === 'TRY_AGAIN' ? ask() : answer;
}

/**
 * Turns auth's `may-start` answer into the refusal to throw, or null. A limit is the existing plan
 * limit error with no figure; anything else is the caller's own "try again" (`unavailable`), never
 * "limit reached".
 */
export function planStartRefusal(
  answer: PaygMayStartResult,
  unavailable: () => Error,
): Error | null {
  if (answer.allowed) return null;
  if (answer.reason === 'LIMIT_REACHED') {
    return new HttpException(
      {
        message: BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED,
        errorCode: BillingErrorCode.PROVIDER_COST_BUDGET_EXCEEDED,
      },
      HttpStatus.PAYMENT_REQUIRED,
    );
  }
  logger.warn(`new work not started reason=${answer.reason}`);
  return unavailable();
}
