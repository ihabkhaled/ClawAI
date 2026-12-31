import { and, or } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { ATTACK_BLOCK_MAX_ACCOUNTS } from '../constants/attack-block.constants';

/** Which accounts have been seen on an address: their logins and their device rows. */
@Injectable()
export class AttackSourceRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findUserIdsByIp(ip: string, since: Date): Promise<string[]> {
    const [sessions, devices] = await Promise.all([
      this.prisma.orm.public.Session.where({ ipAddress: ip })
        .where((session) => session.createdAt.gte(since))
        .select('userId')
        .orderBy((session) => session.userId.asc())
        .distinctOn('userId')
        .limit(ATTACK_BLOCK_MAX_ACCOUNTS)
        .all(),
      this.prisma.orm.public.UserDevice.where((device) =>
        and(or(device.firstIp.eq(ip), device.lastIp.eq(ip)), device.lastSeenAt.gte(since)),
      )
        .select('userId')
        .orderBy((device) => device.userId.asc())
        .distinctOn('userId')
        .limit(ATTACK_BLOCK_MAX_ACCOUNTS)
        .all(),
    ]);
    return [...new Set([...sessions, ...devices].map((row) => row.userId))];
  }
}
