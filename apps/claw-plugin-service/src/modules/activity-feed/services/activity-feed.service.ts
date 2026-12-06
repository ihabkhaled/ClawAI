import { Injectable } from '@nestjs/common';

import {
  ACTIVITY_FEED_NAME_MAX,
  ACTIVITY_FEED_TRANSPORT,
} from '../constants/activity-feed.constants';
import { type ActivityFeedQuery } from '../dto/activity-feed.dto';
import { ActivityFeedRepository } from '../repositories/activity-feed.repository';
import {
  type ActivityFeedView,
  type ActivityInvocationView,
  type ActivityServerView,
  type InvocationFeedRow,
  type ServerFeedRow,
  type ServerLookupRow,
} from '../types/activity-feed.types';
import { formatFeedCursor, parseFeedCursor } from '../utilities/feed-cursor.utility';
import { hashUserId } from '../utilities/hash-user-id.utility';

/**
 * The security-watchdog's read-only view of MCP activity: tool-call metadata and registered
 * servers, never arguments, results, credentials or message content. Cursors are the last row the
 * caller has, so a restart of either side repeats nothing and skips nothing.
 */
@Injectable()
export class ActivityFeedService {
  constructor(private readonly repository: ActivityFeedRepository) {}

  async read(query: ActivityFeedQuery): Promise<ActivityFeedView> {
    const invocationsAfter = parseFeedCursor(query.invocationsAfter);
    const serversAfter = parseFeedCursor(query.serversAfter);
    const since = query.since === undefined ? null : new Date(query.since);
    const [invocationRows, serverRows] = await Promise.all([
      this.repository.listInvocations(invocationsAfter, since, query.limit),
      this.repository.listServers(serversAfter, since, query.limit),
    ]);
    const serverIds = [
      ...new Set(invocationRows.flatMap((row) => (row.serverId === null ? [] : [row.serverId]))),
    ];
    const lookup = new Map(
      (await this.repository.findServers(serverIds)).map((server) => [server.id, server]),
    );

    const invocations = invocationRows.map((row) => this.toInvocationView(row, lookup));
    const servers = serverRows.map((row) => this.toServerView(row));

    const lastInvocation = invocationRows.at(-1);
    const lastServer = serverRows.at(-1);
    return {
      invocations,
      servers,
      invocationsCursor:
        lastInvocation === undefined
          ? null
          : formatFeedCursor(lastInvocation.createdAt, lastInvocation.id),
      serversCursor:
        lastServer === undefined ? null : formatFeedCursor(lastServer.createdAt, lastServer.id),
    };
  }
  private toInvocationView(
    row: InvocationFeedRow,
    lookup: Map<string, ServerLookupRow>,
  ): ActivityInvocationView {
    const server = row.serverId === null ? undefined : lookup.get(row.serverId);
    return {
      id: row.id,
      at: row.createdAt.toISOString(),
      serverId: row.serverId,
      serverName: server === undefined ? null : server.name.slice(0, ACTIVITY_FEED_NAME_MAX),
      targetKind: row.serverId === null ? 'CATALOG' : 'SERVER',
      urlHost: server?.urlHost ?? null,
      transport: row.serverId === null ? null : ACTIVITY_FEED_TRANSPORT,
      toolName: row.toolName,
      riskLevel: row.riskLevel,
      outcome: row.status,
      errorCode: row.errorCode,
      durationMs: row.durationMs,
      userHash: hashUserId(row.userId),
    };
  }

  private toServerView(row: ServerFeedRow): ActivityServerView {
    return {
      id: row.id,
      at: row.createdAt.toISOString(),
      name: row.name.slice(0, ACTIVITY_FEED_NAME_MAX),
      urlHost: row.urlHost,
      transport: ACTIVITY_FEED_TRANSPORT,
      status: row.status,
      authKind: row.authKind,
      userHash: hashUserId(row.ownerUserId),
    };
  }
}
