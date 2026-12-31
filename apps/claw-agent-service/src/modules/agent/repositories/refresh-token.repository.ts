import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { RefreshTokenStatus } from '../../../common/enums/refresh-token-status.enum';
import type { RefreshToken, RefreshTokenCreateInput } from '../../../generated/prisma';

@Injectable()
export class RefreshTokenRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: RefreshTokenCreateInput): Promise<RefreshToken> {
    return this.prisma.orm.public.RefreshToken.create(data);
  }

  async findByHash(tokenHash: string): Promise<RefreshToken | null> {
    return this.prisma.orm.public.RefreshToken.where({ tokenHash }).first();
  }

  async findByJti(jti: string): Promise<RefreshToken | null> {
    return this.prisma.orm.public.RefreshToken.where({ jti }).first();
  }

  async markUsed(id: string, replacedById: string, ip: string | null): Promise<RefreshToken> {
    return this.prisma.orm.public.RefreshToken.where({ id })
      .updateFirst({
        status: RefreshTokenStatus.USED,
        usedAt: new Date(),
        replacedById,
        lastUsedIp: ip,
      })
      .then((row) => requireRow(row, 'RefreshToken'));
  }

  async revokeAllForDevice(deviceId: string): Promise<number> {
    const result = await this.prisma.orm.public.RefreshToken.where({ deviceId })
      .where((token) => token.status.in([RefreshTokenStatus.ACTIVE, RefreshTokenStatus.USED]))
      .updateAndCount({ status: RefreshTokenStatus.REVOKED });
    return result;
  }

  async purgeExpired(cutoff: Date): Promise<number> {
    const result = await this.prisma.orm.public.RefreshToken.where((token) =>
      token.expiresAt.lt(cutoff),
    ).deleteAndCount();
    return result;
  }
}
