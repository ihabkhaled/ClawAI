import {
  type PaygFinalizeRow,
  type PaygFinalizeStore,
  paygFinalizeStoreOver,
} from '@claw/shared-entitlements';

import type { PrismaService } from '../database/prisma/prisma.service';

/** A JSON column read back as text; a damaged one yields null and its row is skipped, never sent. */
function parsedOrNull(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * Keeps the settles auth-service has not confirmed in this service's own database, so a restart or a deploy
 * cannot lose a charge. Saving twice keeps one row, deleting a missing row is a no-op, and several replicas
 * that replay the same row cannot book it twice: auth-service books a hold once.
 */
export function createPaygFinalizeStore(prisma: PrismaService): PaygFinalizeStore {
  return paygFinalizeStoreOver({
    upsert: async (row) => {
      await prisma.paygPendingFinalize.upsert({
        where: { reservationId: row.reservationId },
        create: {
          reservationId: row.reservationId,
          body: JSON.stringify(row.body),
          hold: JSON.stringify(row.hold),
          attempts: row.attempts,
          firstFailedAt: row.firstFailedAt,
        },
        update: {},
      });
    },
    delete: async (reservationId) => {
      await prisma.paygPendingFinalize.deleteMany({ where: { reservationId } });
    },
    listOldestFirst: async (limit): Promise<readonly PaygFinalizeRow[]> => {
      const rows = await prisma.paygPendingFinalize.findMany({
        orderBy: { createdAt: 'asc' },
        take: limit,
      });
      return rows.map((row) => ({
        reservationId: row.reservationId,
        body: parsedOrNull(row.body),
        hold: parsedOrNull(row.hold),
        attempts: row.attempts,
        firstFailedAt: row.firstFailedAt,
      }));
    },
  });
}
