import { requireRow } from '@claw/shared-utilities';
import { Injectable, Logger } from '@nestjs/common';

import { type OpsAccessToken, type OpsAccessTokenCreateInput } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';

/** Pure data access. Never logs a token or a hash. */
@Injectable()
export class OpsTokenRepository {
  private readonly logger = new Logger(OpsTokenRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  async create(data: OpsAccessTokenCreateInput): Promise<OpsAccessToken> {
    this.logger.debug(`create: name=${data.name}`);
    return this.prisma.orm.public.OpsAccessToken.create(data);
  }

  async listAll(): Promise<OpsAccessToken[]> {
    return this.prisma.orm.public.OpsAccessToken.orderBy((token) => token.createdAt.desc()).all();
  }

  async countActiveForUser(userId: string, now: Date): Promise<number> {
    return this.prisma.orm.public.OpsAccessToken.where({ createdByUserId: userId, revokedAt: null })
      .where((token) => token.expiresAt.gt(now))
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  async findByHash(tokenHash: string): Promise<OpsAccessToken | null> {
    return this.prisma.orm.public.OpsAccessToken.where({ tokenHash }).first();
  }

  async recordUse(id: string, now: Date): Promise<void> {
    requireRow(
      await this.prisma.orm.public.OpsAccessToken.where({ id }).updateFirst((token, { fns }) => ({
        lastUsedAt: now,
        useCount: fns.add(token.useCount, 1),
      })),
      'OpsAccessToken',
    );
  }

  async revoke(id: string, now: Date): Promise<OpsAccessToken | null> {
    const result = await this.prisma.orm.public.OpsAccessToken.where({
      id,
      revokedAt: null,
    }).updateAndCount({ revokedAt: now });
    return result === 0 ? null : this.prisma.orm.public.OpsAccessToken.where({ id }).first();
  }
}
