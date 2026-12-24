import { Injectable } from '@nestjs/common';

import { ConnectRequestState } from '../../../common/enums/connect-request-status.enum';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  ConnectRequestRow,
  DecideConnectInput,
  OpenConnectInput,
} from '../types/connect-request.types';
import { connectPendingKeyOf } from '../utilities/connect-pending-key.utility';
import { mapConnectRow } from '../utilities/map-connect-row.utility';

/** Connect requests. Every read and write names the owner: another user's id finds nothing. */
@Injectable()
export class ConnectRequestsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findOwned(userId: string, id: string): Promise<ConnectRequestRow | null> {
    const row = await this.prisma.pluginConnectRequest.findFirst({ where: { id, userId } });
    return row === null ? null : mapConnectRow(row);
  }

  /**
   * One OPEN request per user, platform and conversation. The key is unique while PENDING, so a second
   * ask (a retry, another Compare lane) gets the already-open request instead of a second card. A lapsed
   * one is closed first so the key frees up.
   */
  async open(input: OpenConnectInput, now: Date): Promise<ConnectRequestRow> {
    const key = connectPendingKeyOf(input);
    const live = await this.liveByKey(key, now);
    if (live !== null) return live;
    await this.prisma.pluginConnectRequest.createMany({
      data: [{ ...input, pendingKey: key, createdAt: now }],
      skipDuplicates: true,
    });
    const row = await this.prisma.pluginConnectRequest.findUniqueOrThrow({
      where: { pendingKey: key },
    });
    return mapConnectRow(row);
  }

  private async liveByKey(key: string, now: Date): Promise<ConnectRequestRow | null> {
    const row = await this.prisma.pluginConnectRequest.findUnique({ where: { pendingKey: key } });
    if (row === null) return null;
    if (row.expiresAt > now) return mapConnectRow(row);
    await this.prisma.pluginConnectRequest.updateMany({
      where: { id: row.id, status: ConnectRequestState.PENDING },
      data: { status: ConnectRequestState.EXPIRED, pendingKey: null },
    });
    return null;
  }

  async listPending(
    userId: string,
    now: Date,
    limit: number,
    conversationId?: string,
  ): Promise<ConnectRequestRow[]> {
    const rows = await this.prisma.pluginConnectRequest.findMany({
      where: {
        userId,
        status: ConnectRequestState.PENDING,
        expiresAt: { gt: now },
        ...(conversationId === undefined ? {} : { conversationId }),
      },
      orderBy: { createdAt: 'asc' },
      take: limit,
    });
    return rows.map(mapConnectRow);
  }

  /** PENDING to the given state, once. Two answers racing produce one winner. */
  async decide(input: DecideConnectInput): Promise<boolean> {
    const won = await this.prisma.pluginConnectRequest.updateMany({
      where: {
        id: input.id,
        userId: input.userId,
        status: ConnectRequestState.PENDING,
        expiresAt: { gt: input.now },
      },
      data: {
        status: input.status,
        pendingKey: null,
        decidedAt: input.now,
        ...(input.installId === undefined ? {} : { installId: input.installId }),
        ...(input.neverSuggest === undefined ? {} : { neverSuggest: input.neverSuggest }),
      },
    });
    return won.count === 1;
  }

  /** Remembers the install a Connect choice made, while the request stays PENDING. */
  async attachInstall(userId: string, id: string, installId: string): Promise<void> {
    await this.prisma.pluginConnectRequest.updateMany({
      where: { id, userId, status: ConnectRequestState.PENDING },
      data: { installId },
    });
  }

  /** Every open request of this user for these platforms becomes CONNECTED (the sign-in finished anywhere). */
  async markConnectedForSlugs(
    userId: string,
    installs: ReadonlyMap<string, string>,
    now: Date,
  ): Promise<number> {
    let changed = 0;
    for (const [slug, installId] of installs) {
      const result = await this.prisma.pluginConnectRequest.updateMany({
        where: { userId, slug, status: ConnectRequestState.PENDING, expiresAt: { gt: now } },
        data: {
          status: ConnectRequestState.CONNECTED,
          pendingKey: null,
          decidedAt: now,
          installId,
        },
      });
      changed += result.count;
    }
    return changed;
  }

  async markExpired(userId: string, id: string, now: Date): Promise<void> {
    await this.prisma.pluginConnectRequest.updateMany({
      where: { id, userId, status: ConnectRequestState.PENDING, expiresAt: { lte: now } },
      data: { status: ConnectRequestState.EXPIRED, pendingKey: null },
    });
  }

  /** Platforms the user must not be offered in this conversation: "never" anywhere, "not now" here. */
  async suppressedSlugs(userId: string, conversationId?: string): Promise<Set<string>> {
    const rows = await this.prisma.pluginConnectRequest.findMany({
      where: {
        userId,
        OR: [
          { neverSuggest: true },
          ...(conversationId === undefined
            ? []
            : [{ conversationId, status: ConnectRequestState.DECLINED }]),
        ],
      },
      select: { slug: true },
      take: 500,
    });
    return new Set(rows.map((row) => row.slug));
  }

  /** The user's own rows, for account deletion. */
  async deleteAllForUser(userId: string): Promise<number> {
    const result = await this.prisma.pluginConnectRequest.deleteMany({ where: { userId } });
    return result.count;
  }
}
