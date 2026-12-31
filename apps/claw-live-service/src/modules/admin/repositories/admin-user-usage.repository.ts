import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { LIVE_OPEN_SESSION_STATES } from '../../sessions/constants/live-session.constants';
import { ADMIN_USER_USAGE_MONTHS } from '../constants/admin.constants';
import type { AdminUserUsageMonth } from '../types/admin-user-usage.types';

/** One user's Live usage, read only: free and paid seconds, charges and open sessions. */
@Injectable()
export class AdminUserUsageRepository {
  constructor(private readonly prisma: PrismaService) {}

  async months(userId: string): Promise<AdminUserUsageMonth[]> {
    return this.prisma.orm.public.LiveUsageMonth.where({ userId })
      .select('month', 'freeSecondsUsed', 'paidSeconds')
      .orderBy((month) => month.month.desc())
      .limit(ADMIN_USER_USAGE_MONTHS)
      .all();
  }

  async chargedSince(userId: string, since: Date): Promise<bigint> {
    const sum = await this.prisma.orm.public.LiveUsageCharge.where({ userId })
      .where((charge) => charge.createdAt.gte(since))
      .aggregate((agg) => ({ sumMicroUsd: agg.sumBigInt('microUsd') }));
    return sum.sumMicroUsd ?? 0n;
  }

  countOpenSessions(userId: string): Promise<number> {
    return this.prisma.orm.public.LiveViewerSession.where({ userId })
      .where((session) => session.state.in([...LIVE_OPEN_SESSION_STATES]))
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }
}
