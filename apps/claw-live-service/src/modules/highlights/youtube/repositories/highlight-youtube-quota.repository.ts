import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HighlightQuotaReservation } from '../enums/highlight-quota-reservation.enum';
import type {
  HighlightQuotaRequest,
  HighlightUserUploadUsage,
} from '../types/highlight-publication.types';

/**
 * videos.insert calls per Pacific day (highlightQuotaDay). The project row and the user row move in
 * one transaction. A count is never given back after Google was called.
 */
@Injectable()
export class HighlightYoutubeQuotaRepository {
  constructor(private readonly prisma: PrismaService) {}

  async reserve(request: HighlightQuotaRequest): Promise<HighlightQuotaReservation> {
    const { userId, day, projectCap, userCap } = request;
    await this.ensureRows(userId, day);
    return this.prisma.transaction(async (tx) => {
      const project = await tx.orm.public.HighlightYoutubeQuotaDay.where({ day })
        .where((row) => row.insertCount.lt(projectCap))
        .updateAndCount((row, { fns }) => ({
          insertCount: fns.add(row.insertCount, 1),
        }));
      if (project !== 1) return HighlightQuotaReservation.PROJECT_FULL;
      const user = await tx.orm.public.HighlightYoutubeUserQuotaDay.where({ userId, day })
        .where((row) => row.insertCount.lt(userCap))
        .updateAndCount((row, { fns }) => ({
          insertCount: fns.add(row.insertCount, 1),
        }));
      if (user === 1) return HighlightQuotaReservation.RESERVED;
      // No call was made: the project count taken above goes back in the same transaction.
      await tx.orm.public.HighlightYoutubeQuotaDay.where({ day }).updateAndCount(
        (row, { fns }) => ({
          insertCount: fns.subtract(row.insertCount, 1),
        }),
      );
      return HighlightQuotaReservation.USER_FULL;
    });
  }

  /** Google said the day's quota is gone: nothing else starts until the reset. */
  async exhaustProject(day: string, projectCap: number): Promise<void> {
    await this.prisma.orm.public.HighlightYoutubeQuotaDay.createAndCount(
      [{ day, insertCount: 0 }],
      { onConflict: 'skip' },
    );
    await this.prisma.orm.public.HighlightYoutubeQuotaDay.where({ day })
      .where((row) => row.insertCount.lt(projectCap))
      .updateAndCount({ insertCount: projectCap });
  }

  /** Today's count and last start of each of these users; a user with no row is absent. */
  async usageFor(
    day: string,
    userIds: readonly string[],
  ): Promise<Map<string, HighlightUserUploadUsage>> {
    const rows = await this.prisma.orm.public.HighlightYoutubeUserQuotaDay.where({ day })
      .where((row) => row.userId.in([...userIds]))
      .all();
    return new Map(
      rows.map((row) => [
        row.userId,
        { insertCount: row.insertCount, lastServedAt: row.updatedAt },
      ]),
    );
  }

  private async ensureRows(userId: string, day: string): Promise<void> {
    await this.prisma.orm.public.HighlightYoutubeQuotaDay.createAndCount(
      [{ day, insertCount: 0 }],
      { onConflict: 'skip' },
    );
    await this.prisma.orm.public.HighlightYoutubeUserQuotaDay.createAndCount(
      [{ userId, day, insertCount: 0 }],
      { onConflict: 'skip' },
    );
  }
}
