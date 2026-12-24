import { randomUUID } from 'node:crypto';

import type {
  FeatureReleaseReason,
  FeatureReservation,
  FeatureReservationInput,
  FeatureSettlementOutcome,
} from './entitlements-adapter';
import type {
  FeatureLease,
  FileAllowanceRunInput,
  FileAllowanceRunResult,
  FileReservationKeyParts,
} from './file-allowance.types';

// invariant(wire): the longest requestId auth-service accepts on a feature reservation
const REQUEST_ID_MAX_LENGTH = 200;

// invariant(math): two beats may be lost before a lease renewed at a third of its length runs out
const BEATS_PER_LEASE = 3;

// invariant(unit): milliseconds in a second
const MS_PER_SECOND = 1000;

/**
 * One slot per asked file, stable across redelivery and transport retries, new on a user regenerate. Built
 * only from server facts, never from anything a model or a user typed.
 */
export function fileReservationKey(parts: FileReservationKeyParts): string {
  const { userMessageId, operationIndex, regenerateCounter } = parts;
  const counters = [operationIndex, regenerateCounter];
  const key = `file:${userMessageId}:${String(operationIndex)}:${String(regenerateCounter)}`;
  const valid =
    userMessageId !== '' &&
    key.length <= REQUEST_ID_MAX_LENGTH &&
    counters.every((value) => Number.isInteger(value) && value >= 0);
  if (!valid) {
    throw new RangeError('A file reservation key needs a message id and two non-negative integers');
  }
  return key;
}

/**
 * Renews the lease of a running job until the returned function is called. A beat that fails is left to the next
 * one: the work goes on, and at worst a repeat of the request takes the hold over.
 */
export function keepFeatureLease(lease: FeatureLease): () => void {
  const { adapter, leaseOwner, leaseSeconds, reservationId } = lease;
  if (reservationId === null || typeof leaseSeconds !== 'number') return () => {};
  const timer = setInterval(
    () => {
      adapter.renewFeatureLease?.(reservationId, leaseOwner).catch(() => {});
    },
    (leaseSeconds * MS_PER_SECOND) / BEATS_PER_LEASE,
  );
  timer.unref();
  return () => clearInterval(timer);
}

/** The hold to work under: the caller's own, or one reserved here. */
async function reserve<T>(
  input: FileAllowanceRunInput<T>,
  leaseOwner: string | undefined,
): Promise<FeatureReservation> {
  if (input.heldReservationId !== undefined) {
    return { allowed: true, reservationId: input.heldReservationId };
  }
  return input.adapter.reserveFeatureUsage({
    userId: input.userId,
    feature: input.feature,
    requestId: input.requestId,
    ...(leaseOwner === undefined ? {} : { leaseOwner }),
  } satisfies FeatureReservationInput);
}

/**
 * Reserve before the work, count only a verified file, give the slot back on every failure.
 *
 * A refused reservation never runs the work, and neither does a second delivery of one `requestId`: two
 * runs under one hold could release each other's count or make the file twice. It answers `duplicate`:
 * RESERVED while the first run is working, CONSUMED once that run delivered its file. A run that crashed stops
 * renewing its lease, and the next delivery runs the work under the same hold. An unreachable auth-service throws to the caller, which owns
 * the fail-open decision. A failed settlement never loses a delivered file: it is reported to
 * `onSettleError`, as is a delivered file auth-service had nothing left to count for, and auth-service frees an unsettled hold after its stale setting.
 */
export async function runWithFileAllowance<T>(
  input: FileAllowanceRunInput<T>,
): Promise<FileAllowanceRunResult<T> | { allowed: false; duplicate: 'RESERVED' | 'CONSUMED' }> {
  const owner = input.adapter.renewFeatureLease === undefined ? undefined : randomUUID();
  const reservation = await reserve(input, owner);
  if (!reservation.allowed) {
    return { allowed: false, reservation };
  }
  const { existing } = reservation;
  if (existing === 'RESERVED' || existing === 'CONSUMED') {
    return { allowed: false, duplicate: existing };
  }
  const { leaseSeconds, reservationId } = reservation;
  const leaseOwner = typeof leaseSeconds === 'number' ? owner : undefined;
  const settle = async (
    outcome: FeatureSettlementOutcome,
    reason?: FeatureReleaseReason,
    code?: string,
  ): Promise<void> => {
    if (reservationId === null) return;
    const details = {
      ...(reason === undefined ? {} : { reason }),
      ...(code === undefined ? {} : { code }),
      ...(leaseOwner === undefined ? {} : { leaseOwner }),
    };
    try {
      const answer = await (Object.keys(details).length === 0
        ? input.adapter.settleFeatureUsage(reservationId, outcome)
        : input.adapter.settleFeatureUsage(reservationId, outcome, details));
      if (answer?.settled === false && outcome === 'CONSUME') {
        input.onSettleError?.(new Error('The hold was already settled: file not counted'), outcome);
      }
    } catch (error: unknown) {
      input.onSettleError?.(error, outcome);
    }
  };
  const stopLease = keepFeatureLease({
    adapter: input.adapter,
    reservationId,
    leaseOwner: leaseOwner ?? '',
    leaseSeconds,
  });
  let done: Awaited<ReturnType<typeof input.work>>;
  try {
    done = await input.work();
  } catch (error: unknown) {
    // The work itself threw: nothing of the user's explains it, so it ended on our side.
    await settle('RELEASE', undefined, 'INTERNAL_ERROR');
    throw error;
  } finally {
    stopLease();
  }
  await (done.verified
    ? settle('CONSUME')
    : settle('RELEASE', done.releaseReason, done.releaseCode));
  return { allowed: true, value: done.value, verified: done.verified };
}
