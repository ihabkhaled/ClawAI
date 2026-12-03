import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { AgentSessionStatus } from '../../../common/enums/agent-session-status.enum';
import { DeviceStatus } from '../../../common/enums/device-status.enum';
import { RefreshTokenStatus } from '../../../common/enums/refresh-token-status.enum';
import { ACCOUNT_BLOCKED_REVOKE_REASON } from '../constants/account-standing.constants';
import type { RevokedCredentials } from '../types/account-standing.types';

/** Every agent credential one account holds: devices, session keys and runner tokens (ADR-269). */
@Injectable()
export class AccountCredentialRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findUserIdsWithLiveCredentials(): Promise<string[]> {
    const [devices, sessions, runners] = await Promise.all([
      this.prisma.device.findMany({
        where: { status: DeviceStatus.ACTIVE },
        select: { userId: true },
        distinct: ['userId'],
      }),
      // EXPIRED too: a runner heartbeat brings such a session back.
      this.prisma.agentSession.findMany({
        where: { status: { not: AgentSessionStatus.DISCONNECTED } },
        select: { userId: true },
        distinct: ['userId'],
      }),
      this.prisma.runnerCredential.findMany({
        where: { revokedAt: null },
        select: { userId: true },
        distinct: ['userId'],
      }),
    ]);
    return [...new Set([...devices, ...sessions, ...runners].map((row) => row.userId))];
  }

  /** The database is the authority every guard reads, so this alone stops each credential. */
  async revokeAllForUser(userId: string): Promise<RevokedCredentials> {
    const now = new Date();
    return this.prisma.$transaction(async (transaction) => {
      const devices = await transaction.device.findMany({
        where: { userId, status: DeviceStatus.ACTIVE },
        select: { id: true, tokenClass: true },
      });
      await transaction.device.updateMany({
        where: { userId, status: DeviceStatus.ACTIVE },
        data: {
          status: DeviceStatus.REVOKED,
          revokedAt: now,
          revokeReason: ACCOUNT_BLOCKED_REVOKE_REASON,
        },
      });
      await transaction.refreshToken.updateMany({
        where: { device: { userId }, status: { not: RefreshTokenStatus.REVOKED } },
        data: { status: RefreshTokenStatus.REVOKED },
      });
      const sessions = await transaction.agentSession.updateMany({
        where: { userId, status: { not: AgentSessionStatus.DISCONNECTED } },
        data: { status: AgentSessionStatus.DISCONNECTED, disconnectedAt: now },
      });
      const runners = await transaction.runnerCredential.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now },
      });
      return { devices, sessions: sessions.count, runners: runners.count };
    });
  }
}
