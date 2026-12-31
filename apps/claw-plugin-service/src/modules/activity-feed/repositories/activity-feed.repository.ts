import { Injectable } from '@nestjs/common';
import { and, or } from '@prisma/orm-postgres/orm-client';

import { type PrismaModels } from '../../../generated/prisma/client';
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

  async listInvocations(
    after: FeedCursor | null,
    since: Date | null,
    limit: number,
  ): Promise<InvocationFeedRow[]> {
    return this.invocationsFrom(after, since)
      .select(
        'id',
        'userId',
        'serverId',
        'toolName',
        'riskLevel',
        'status',
        'errorCode',
        'durationMs',
        'createdAt',
      )
      .orderBy([(row) => row.createdAt.asc(), (row) => row.id.asc()])
      .limit(limit)
      .all();
  }

  async listServers(
    after: FeedCursor | null,
    since: Date | null,
    limit: number,
  ): Promise<ServerFeedRow[]> {
    return this.serversFrom(after, since)
      .select('id', 'ownerUserId', 'name', 'urlHost', 'status', 'authKind', 'createdAt')
      .orderBy([(row) => row.createdAt.asc(), (row) => row.id.asc()])
      .limit(limit)
      .all();
  }

  async findServers(ids: string[]): Promise<ServerLookupRow[]> {
    return ids.length === 0
      ? []
      : this.prisma.orm.public.McpServer.where((server) => server.id.in(ids))
          .select('id', 'name', 'urlHost')
          .all();
  }

  /** A cursor wins over `since`; with neither the whole table is read. */
  private invocationsFrom(
    after: FeedCursor | null,
    since: Date | null,
  ): PrismaModels['PluginInvocation'] {
    return this.prisma.orm.public.PluginInvocation.with(
      (query) => after === null && since !== null && query.where((row) => row.createdAt.gte(since)),
    ).with(
      (query) =>
        after !== null &&
        query.where((row) =>
          or(row.createdAt.gt(after.at), and(row.createdAt.eq(after.at), row.id.gt(after.id))),
        ),
    );
  }

  private serversFrom(after: FeedCursor | null, since: Date | null): PrismaModels['McpServer'] {
    return this.prisma.orm.public.McpServer.with(
      (query) => after === null && since !== null && query.where((row) => row.createdAt.gte(since)),
    ).with(
      (query) =>
        after !== null &&
        query.where((row) =>
          or(row.createdAt.gt(after.at), and(row.createdAt.eq(after.at), row.id.gt(after.id))),
        ),
    );
  }
}
