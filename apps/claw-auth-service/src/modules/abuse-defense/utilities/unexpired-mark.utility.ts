import { or } from '@prisma/orm-postgres/orm-client';

import type { PrismaModels } from '../../../generated/prisma/client';

/** Keeps marks with no `expires_at`, or one still in the future. Built per query: the clock moves. */
export function unexpired(
  marks: PrismaModels['BannedDeviceMark'],
): PrismaModels['BannedDeviceMark'] {
  return marks.where((mark) => or(mark.expiresAt.isNull(), mark.expiresAt.gt(new Date())));
}
