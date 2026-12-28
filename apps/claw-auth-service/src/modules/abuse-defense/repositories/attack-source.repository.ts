import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { ATTACK_BLOCK_MAX_ACCOUNTS } from '../constants/attack-block.constants';

/** Which accounts have been seen on an address: their logins and their device rows. */
@Injectable()
export class AttackSourceRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findUserIdsByIp(ip: string, since: Date): Promise<string[]> {
    const [sessions, devices] = await Promise.all([
      this.prisma.session.findMany({
        where: { ipAddress: ip, createdAt: { gte: since } },
        select: { userId: true },
        distinct: ['userId'],
        take: ATTACK_BLOCK_MAX_ACCOUNTS,
      }),
      this.prisma.userDevice.findMany({
        where: { OR: [{ firstIp: ip }, { lastIp: ip }], lastSeenAt: { gte: since } },
        select: { userId: true },
        distinct: ['userId'],
        take: ATTACK_BLOCK_MAX_ACCOUNTS,
      }),
    ]);
    return [...new Set([...sessions, ...devices].map((row) => row.userId))];
  }
}
