import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { LIVE_OPEN_SESSION_STATES } from '../../sessions/constants/live-session.constants';
import { ADMIN_USER_USAGE_MONTHS } from '../constants/admin.constants';
import type { AdminUserUsageMonth } from '../types/admin-user-usage.types';

/** One user's Live usage, read only: free and paid seconds, charges and open sessions. */
@Injectable()
export class AdminUserUsageRepository {
  constructor(private readonly prisma: PrismaService) {}

  months(userId: string): Promise<AdminUserUsageMonth[]> {
    return this.prisma.liveUsageMonth.findMany({
      where: { userId },
      orderBy: { month: 'desc' },
      take: ADMIN_USER_USAGE_MONTHS,
      select: { month: true, freeSecondsUsed: true, paidSeconds: true },
    });
  }

  async chargedSince(userId: string, since: Date): Promise<bigint> {
    const sum = await this.prisma.liveUsageCharge.aggregate({
      where: { userId, createdAt: { gte: since } },
      _sum: { microUsd: true },
    });
    return sum._sum.microUsd ?? 0n;
  }

  countOpenSessions(userId: string): Promise<number> {
    return this.prisma.liveViewerSession.count({
      where: { userId, state: { in: [...LIVE_OPEN_SESSION_STATES] } },
    });
  }
}
