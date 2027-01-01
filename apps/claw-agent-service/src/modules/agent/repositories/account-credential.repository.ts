import { and } from '@prisma/orm-postgres/orm-client';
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
      this.prisma.orm.public.Device.where({ status: DeviceStatus.ACTIVE })
        .select('userId')
        .distinct('userId')
        .all(),
      // EXPIRED too: a runner heartbeat brings such a session back.
      this.prisma.orm.public.AgentSession.where((session) =>
        session.status.neq(AgentSessionStatus.DISCONNECTED),
      )
        .select('userId')
        .distinct('userId')
        .all(),
      this.prisma.orm.public.RunnerCredential.where({ revokedAt: null })
        .select('userId')
        .distinct('userId')
        .all(),
    ]);
    return [...new Set([...devices, ...sessions, ...runners].map((row) => row.userId))];
  }

  /** The database is the authority every guard reads, so this alone stops each credential. */
  async revokeAllForUser(userId: string): Promise<RevokedCredentials> {
    const now = new Date();
    return this.prisma.transaction(async (transaction) => {
      const devices = await transaction.orm.public.Device.where({
        userId,
        status: DeviceStatus.ACTIVE,
      })
        .select('id', 'tokenClass')
        .all();
      await transaction.orm.public.Device.where({
        userId,
        status: DeviceStatus.ACTIVE,
      }).updateAndCount({
        status: DeviceStatus.REVOKED,
        revokedAt: now,
        revokeReason: ACCOUNT_BLOCKED_REVOKE_REASON,
      });
      await transaction.orm.public.RefreshToken.where((token) =>
        and(token.device.some({ userId }), token.status.neq(RefreshTokenStatus.REVOKED)),
      ).updateAndCount({ status: RefreshTokenStatus.REVOKED });
      const sessions = await transaction.orm.public.AgentSession.where({ userId })
        .where((session) => session.status.neq(AgentSessionStatus.DISCONNECTED))
        .updateAndCount({ status: AgentSessionStatus.DISCONNECTED, disconnectedAt: now });
      const runners = await transaction.orm.public.RunnerCredential.where({
        userId,
        revokedAt: null,
      }).updateAndCount({ revokedAt: now });
      return { devices, sessions, runners };
    });
  }
}
