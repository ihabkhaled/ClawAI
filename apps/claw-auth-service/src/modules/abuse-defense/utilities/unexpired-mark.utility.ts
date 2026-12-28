import type { Prisma } from '../../../generated/prisma';

/** A mark with no `expires_at`, or one still in the future. Built per query: the clock moves. */
export function unexpired(): Prisma.BannedDeviceMarkWhereInput {
  return { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] };
}
