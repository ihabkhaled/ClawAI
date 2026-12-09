import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  type FeedCursor,
  type InvocationFeedRow,
  type ServerFeedRow,
  type ServerLookupRow,
} from '../types/activity-feed.types';

/** Read-only. Selects metadata columns only; arguments, previews, results and conversation ids are never selected. */
@Injectable()
export class ActivityFeedRepository {
  constructor(private readonly prisma: PrismaService) {}

  listInvocations(
    after: FeedCursor | null,
    since: Date | null,
    limit: number,
  ): Promise<InvocationFeedRow[]> {
    return this.prisma.pluginInvocation.findMany({
      where: this.where(after, since),
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit,
      select: {
        id: true,
        userId: true,
        serverId: true,
        toolName: true,
        riskLevel: true,
        status: true,
        errorCode: true,
        durationMs: true,
        createdAt: true,
      },
    });
  }

  listServers(
    after: FeedCursor | null,
    since: Date | null,
    limit: number,
  ): Promise<ServerFeedRow[]> {
    return this.prisma.mcpServer.findMany({
      where: this.where(after, since),
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take: limit,
      select: {
        id: true,
        ownerUserId: true,
        name: true,
        urlHost: true,
        status: true,
        authKind: true,
        createdAt: true,
      },
    });
  }

  findServers(ids: string[]): Promise<ServerLookupRow[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return this.prisma.mcpServer.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, urlHost: true },
    });
  }

  /** A cursor wins over `since`; with neither the whole table is read. */
  private where(
    after: FeedCursor | null,
    since: Date | null,
  ):
    | ReturnType<ActivityFeedRepository['afterWhere']>
    | { createdAt: { gte: Date } }
    | Record<string, never> {
    if (after !== null) return this.afterWhere(after);
    return since === null ? {} : { createdAt: { gte: since } };
  }

  private afterWhere(after: FeedCursor): {
    OR: ({ createdAt: { gt: Date } } | { createdAt: Date; id: { gt: string } })[];
  } {
    return {
      OR: [{ createdAt: { gt: after.at } }, { createdAt: after.at, id: { gt: after.id } }],
    };
  }
}
