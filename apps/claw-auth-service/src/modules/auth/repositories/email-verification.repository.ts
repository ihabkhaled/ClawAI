import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import type {
  EmailVerificationToken,
  EmailVerificationTokenCreateInput,
} from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';

@Injectable()
export class EmailVerificationRepository {
  constructor(private readonly prisma: PrismaService) {}

  create(data: EmailVerificationTokenCreateInput): Promise<EmailVerificationToken> {
    return this.prisma.orm.public.EmailVerificationToken.create(data);
  }

  async replaceForUser(
    userId: string,
    data: Omit<EmailVerificationTokenCreateInput, 'userId'>,
  ): Promise<EmailVerificationToken> {
    return this.prisma.transaction(async (transaction) => {
      await transaction.orm.public.EmailVerificationToken.where({
        userId,
        consumedAt: null,
      }).deleteAndCount();
      return transaction.orm.public.EmailVerificationToken.create({ ...data, userId });
    });
  }

  async consumeAndActivate(tokenHash: string): Promise<boolean> {
    return this.prisma.transaction(async (transaction) => {
      const token = await transaction.orm.public.EmailVerificationToken.where({
        tokenHash,
        consumedAt: null,
      })
        .where((candidate) => candidate.expiresAt.gt(new Date()))
        .first();
      if (!token) return false;
      const consumed = await transaction.orm.public.EmailVerificationToken.where({
        id: token.id,
        consumedAt: null,
      })
        .where((candidate) => candidate.expiresAt.gt(new Date()))
        .updateAndCount({ consumedAt: new Date() });
      if (consumed !== 1) return false;
      requireRow(
        await transaction.orm.public.User.where({ id: token.userId }).updateFirst({
          emailVerifiedAt: new Date(),
          status: 'ACTIVE',
        }),
        'User',
      );
      return true;
    });
  }
}
