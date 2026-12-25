import { VideoShotKind } from '../../../generated/prisma';
import { StepAffordability } from '../enums/video-project.enums';

export function assertMicroUsd(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError('money is a non-negative whole number of micro-dollars');
  }
  return value;
}

export function sumMicroUsd(values: readonly number[]): number {
  let total = 0;
  for (const value of values) {
    total += assertMicroUsd(value);
    assertMicroUsd(total);
  }
  return total;
}

export function quoteWithinCap(quoteMicroUsd: number, capMicroUsd: number): boolean {
  return assertMicroUsd(quoteMicroUsd) <= assertMicroUsd(capMicroUsd);
}

/** Whether the account can pay this price now; a free step needs no credit. */
export function canPayFor(
  account: { canBuy: boolean; availableMicroUsd?: number },
  priceMicroUsd: number,
): boolean {
  return (
    assertMicroUsd(priceMicroUsd) === 0 ||
    (account.canBuy &&
      (account.availableMicroUsd === undefined || priceMicroUsd <= account.availableMicroUsd))
  );
}

export function needsConfirmation(quoteMicroUsd: number, confirmAboveMicroUsd: number): boolean {
  return assertMicroUsd(quoteMicroUsd) > assertMicroUsd(confirmAboveMicroUsd);
}

export function decideAffordability(input: {
  creditMicroUsd: number;
  stepQuoteMicroUsd: number;
  kind: VideoShotKind;
  canDrawInstead: boolean;
}): StepAffordability {
  if (assertMicroUsd(input.creditMicroUsd) >= assertMicroUsd(input.stepQuoteMicroUsd)) {
    return StepAffordability.GO;
  }
  return input.kind === VideoShotKind.FILMED && input.canDrawInstead
    ? StepAffordability.DRAW_INSTEAD
    : StepAffordability.STOP_NO_CREDIT;
}

export function stepFitsHold(input: {
  waitSeconds: number;
  downloadSeconds: number;
  storeSeconds: number;
  holdTtlSeconds: number;
}): boolean {
  return input.waitSeconds + input.downloadSeconds + input.storeSeconds <= input.holdTtlSeconds;
}

export function holdExpiry(now: Date, holdTtlSeconds: number): Date {
  if (!Number.isInteger(holdTtlSeconds) || holdTtlSeconds <= 0) {
    throw new RangeError('hold ttl must be a positive whole number of seconds');
  }
  return new Date(now.getTime() + holdTtlSeconds * 1000);
}

export function keepUntil(now: Date, keepDays: number): Date {
  if (!Number.isInteger(keepDays) || keepDays <= 0) {
    throw new RangeError('keep days must be a positive whole number');
  }
  return new Date(now.getTime() + keepDays * 86_400_000);
}
