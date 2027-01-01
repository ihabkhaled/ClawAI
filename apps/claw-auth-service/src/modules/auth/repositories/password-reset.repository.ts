import { Injectable } from '@nestjs/common';
import type { PasswordResetToken, PasswordResetTokenCreateInput } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';

@Injectable()
export class PasswordResetRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(data: PasswordResetTokenCreateInput): Promise<PasswordResetToken> {
    return this.prisma.orm.public.PasswordResetToken.create(data);
  }

  findActiveByTokenHash(tokenHash: string): Promise<PasswordResetToken | null> {
    return this.prisma.orm.public.PasswordResetToken.where({ tokenHash, consumedAt: null })
      .where((token) => token.expiresAt.gt(new Date()))
      .first();
  }

  async consume(id: string): Promise<boolean> {
    const consumed = await this.prisma.orm.public.PasswordResetToken.where({ id, consumedAt: null })
      .where((token) => token.expiresAt.gt(new Date()))
      .updateAndCount({ consumedAt: new Date() });
    return consumed === 1;
  }

  async deleteAllForUser(userId: string): Promise<void> {
    await this.prisma.orm.public.PasswordResetToken.where({ userId }).deleteAndCount();
  }
}
