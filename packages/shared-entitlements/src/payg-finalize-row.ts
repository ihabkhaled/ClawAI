import { Logger } from '@nestjs/common';

import type { PaygFinalizeStore, PaygPendingFinalize } from './payg-finalize-retry.types';
import type { PaygHold } from './payg-meter.types';

/**
 * One settle as a database row. Every service that keeps its unconfirmed settles in its own database stores
 * this shape: the reservation id, the exact body that was sent, the hold, the attempts and the first failure.
 * No token, no key and no user id (the body carries only ids and counts).
 */
export type PaygFinalizeRow = {
  reservationId: string;
  body: unknown;
  hold: unknown;
  attempts: number;
  firstFailedAt: Date;
};

/** The few calls a service's database access must offer; the service implements them over its own Prisma client. */
export type PaygFinalizeRowAccess = {
  upsert(row: PaygFinalizeRow): Promise<void>;
  delete(reservationId: string): Promise<void>;
  listOldestFirst(limit: number): Promise<readonly PaygFinalizeRow[]>;
};

// invariant(security): the retry queue itself holds at most `finalizeRetryMaxPending` (at most 100_000) settles.
const PAYG_FINALIZE_STORE_LOAD_LIMIT = 100_000;

// invariant(log): a sweep names at most this many damaged reservations, so one bad table cannot flood the log.
const PAYG_DAMAGED_ROWS_LOGGED = 20;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A hold read back from a JSON column: the fields a settle uses are present with the right types. */
function isPaygHold(value: unknown): value is PaygHold {
  return (
    isPlainObject(value) &&
    typeof value['metered'] === 'boolean' &&
    typeof value['maxOutputTokens'] === 'number' &&
    typeof value['clamped'] === 'boolean' &&
    (value['reservationId'] === null || typeof value['reservationId'] === 'string') &&
    typeof value['heldMicroUsd'] === 'number' &&
    typeof value['availableAfterMicroUsd'] === 'number' &&
    (value['reason'] === null || typeof value['reason'] === 'string')
  );
}

/**
 * A stored row back into a pending settle, or null when the row is not one (a hand-edited or damaged row is
 * skipped, never sent: the body must name the very reservation the row is keyed by).
 */
export function pendingFinalizeFromRow(row: PaygFinalizeRow): PaygPendingFinalize | null {
  if (
    !isPlainObject(row.body) ||
    !isPaygHold(row.hold) ||
    row.body['reservationId'] !== row.reservationId
  ) {
    return null;
  }
  return {
    reservationId: row.reservationId,
    body: row.body,
    hold: row.hold,
    attempts: Math.max(0, Math.floor(row.attempts)),
    firstFailedAt: row.firstFailedAt.toISOString(),
  };
}

/**
 * One warning per sweep for the rows that cannot be sent: the count and the reservation ids only, never the
 * stored text. Such a row stays in the table and is never deleted by the code; an operator reads it with the
 * runbook query and decides.
 */
function logDamagedRows(logger: Logger, reservationIds: readonly string[]): void {
  if (reservationIds.length === 0) {
    return;
  }
  const shown = reservationIds.slice(0, PAYG_DAMAGED_ROWS_LOGGED).join(', ');
  const more =
    reservationIds.length > PAYG_DAMAGED_ROWS_LOGGED
      ? ` and ${reservationIds.length - PAYG_DAMAGED_ROWS_LOGGED} more`
      : '';
  logger.warn(
    `${reservationIds.length} unconfirmed settle row(s) are damaged and skipped, not sent (reservations: ${shown}${more}); see the runbook`,
  );
}

/**
 * The durable store of unconfirmed settles for a service whose database holds `PaygFinalizeRowAccess`.
 *
 * Idempotent on purpose: saving the same reservation twice keeps one row, removing a missing row is a no-op,
 * and a replayed settle is booked once by auth-service whatever the number of replicas that send it (its
 * conditional state change and its unique ledger key). Several replicas that restart together may send the
 * same settle; none of them can book it twice.
 */
export function paygFinalizeStoreOver(access: PaygFinalizeRowAccess): PaygFinalizeStore {
  const logger = new Logger('PaygFinalizeStore');
  return {
    save: (entry) =>
      access.upsert({
        reservationId: entry.reservationId,
        body: entry.body,
        hold: entry.hold,
        attempts: entry.attempts,
        firstFailedAt: new Date(entry.firstFailedAt),
      }),
    remove: (reservationId) => access.delete(reservationId),
    loadPending: async (limit) => {
      const rows = await access.listOldestFirst(
        Math.min(limit ?? PAYG_FINALIZE_STORE_LOAD_LIMIT, PAYG_FINALIZE_STORE_LOAD_LIMIT),
      );
      const pending: PaygPendingFinalize[] = [];
      const damaged: string[] = [];
      for (const row of rows) {
        const entry = pendingFinalizeFromRow(row);
        if (entry === null) {
          damaged.push(row.reservationId);
        } else {
          pending.push(entry);
        }
      }
      logDamagedRows(logger, damaged);
      return pending;
    },
  };
}
