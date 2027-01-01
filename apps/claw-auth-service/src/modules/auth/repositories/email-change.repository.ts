import { and } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import type { EmailChangeRequest, EmailChangeRequestCreateInput } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { EmailChangeStage } from '../enums/email-change-stage.enum';
import { EMAIL_CHANGE_OTP_MAX_ATTEMPTS } from '../constants/email-change.constants';
import type { EmailChangeCompletionResult } from '../types/email-change.types';

@Injectable()
export class EmailChangeRepository {
  constructor(private readonly prisma: PrismaService) {}

  async createRequest(data: EmailChangeRequestCreateInput): Promise<EmailChangeRequest> {
    return this.prisma.orm.public.EmailChangeRequest.create(data);
  }

  async findActiveByUserId(userId: string): Promise<EmailChangeRequest | null> {
    return this.prisma.orm.public.EmailChangeRequest.where({ userId, activeKey: userId })
      .where((request) =>
        request.stage.in([EmailChangeStage.OLD_EMAIL_PENDING, EmailChangeStage.NEW_EMAIL_PENDING]),
      )
      .first();
  }

  async findActiveById(id: string): Promise<EmailChangeRequest | null> {
    return this.prisma.orm.public.EmailChangeRequest.where({ id })
      .where((request) => request.activeKey.isNotNull())
      .first();
  }

  async countRecentForUser(userId: string, since: Date): Promise<number> {
    return this.prisma.orm.public.EmailChangeRequest.where({ userId })
      .where((request) => request.createdAt.gte(since))
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  async touchLastSentAt(id: string): Promise<boolean> {
    const result = await this.prisma.orm.public.EmailChangeRequest.where({ id })
      .where((request) =>
        and(
          request.activeKey.isNotNull(),
          request.stage.in([
            EmailChangeStage.OLD_EMAIL_PENDING,
            EmailChangeStage.NEW_EMAIL_PENDING,
          ]),
        ),
      )
      .updateAndCount({
        lastSentAt: new Date(),
      });
    return result === 1;
  }

  async cancel(id: string): Promise<boolean> {
    const result = await this.prisma.orm.public.EmailChangeRequest.where({ id })
      .where((request) =>
        and(
          request.activeKey.isNotNull(),
          request.stage.in([
            EmailChangeStage.OLD_EMAIL_PENDING,
            EmailChangeStage.NEW_EMAIL_PENDING,
          ]),
        ),
      )
      .updateAndCount({
        stage: EmailChangeStage.CANCELLED,
        activeKey: null,
        cancelledAt: new Date(),
      });
    return result === 1;
  }

  async recordOldEmailFailure(id: string): Promise<EmailChangeRequest | null> {
    const now = new Date();

    return this.prisma.transaction(async (transaction) => {
      const incrementResult = await transaction.orm.public.EmailChangeRequest.where({
        id,
        stage: EmailChangeStage.OLD_EMAIL_PENDING,
      })
        .where((request) =>
          and(
            request.activeKey.isNotNull(),
            request.oldEmailOtpExpiresAt.gt(now),
            request.oldEmailAttempts.lt(EMAIL_CHANGE_OTP_MAX_ATTEMPTS),
          ),
        )
        .updateAndCount((request, { fns }) => ({
          oldEmailAttempts: fns.add(request.oldEmailAttempts, 1),
        }));

      if (incrementResult !== 1) {
        return null;
      }

      let updated = await transaction.orm.public.EmailChangeRequest.where({ id }).first();
      if (updated === null) {
        return null;
      }

      if (updated.oldEmailAttempts >= EMAIL_CHANGE_OTP_MAX_ATTEMPTS) {
        const cancelResult = await transaction.orm.public.EmailChangeRequest.where({
          id,
          stage: EmailChangeStage.OLD_EMAIL_PENDING,
        })
          .where((request) => request.activeKey.isNotNull())
          .updateAndCount({
            stage: EmailChangeStage.CANCELLED,
            activeKey: null,
            cancelledAt: now,
          });

        if (cancelResult !== 1) {
          return null;
        }

        updated = await transaction.orm.public.EmailChangeRequest.where({ id }).first();
      }

      return updated;
    });
  }

  async updateOldEmailOtp(
    id: string,
    oldEmailOtpHash: string,
    expiresAt: Date,
  ): Promise<EmailChangeRequest | null> {
    const now = new Date();
    const result = await this.prisma.orm.public.EmailChangeRequest.where({
      id,
      stage: EmailChangeStage.OLD_EMAIL_PENDING,
    })
      .where((request) => request.activeKey.isNotNull())
      .updateAndCount({
        oldEmailOtpHash,
        oldEmailOtpExpiresAt: expiresAt,
        oldEmailAttempts: 0,
        lastSentAt: now,
      });
    return result === 1 ? this.prisma.orm.public.EmailChangeRequest.where({ id }).first() : null;
  }

  async markOldEmailVerified(
    id: string,
    newEmailTokenHash: string,
    expiresAt: Date,
  ): Promise<boolean> {
    const now = new Date();
    const result = await this.prisma.orm.public.EmailChangeRequest.where({
      id,
      stage: EmailChangeStage.OLD_EMAIL_PENDING,
    })
      .where((request) => and(request.activeKey.isNotNull(), request.oldEmailOtpExpiresAt.gt(now)))
      .updateAndCount({
        stage: EmailChangeStage.NEW_EMAIL_PENDING,
        oldEmailVerifiedAt: now,
        newEmailTokenHash,
        newEmailExpiresAt: expiresAt,
        lastSentAt: now,
      });
    return result === 1;
  }

  async consumeAndApplyEmailChange(tokenHash: string): Promise<EmailChangeCompletionResult> {
    const now = new Date();

    return this.prisma.transaction(async (transaction) => {
      const request = await transaction.orm.public.EmailChangeRequest.where({
        newEmailTokenHash: tokenHash,
        stage: EmailChangeStage.NEW_EMAIL_PENDING,
      })
        .where((candidate) =>
          and(candidate.activeKey.isNotNull(), candidate.newEmailExpiresAt.gt(now)),
        )
        .first();

      if (request === null) {
        return { changed: false };
      }

      const conflictingOwner = await transaction.orm.public.User.where({
        email: request.newEmail,
      }).first();

      if (conflictingOwner !== null && conflictingOwner.id !== request.userId) {
        return { changed: false };
      }

      const currentUser = await transaction.orm.public.User.where({ id: request.userId })
        .select('email')
        .first();
      if (currentUser === null) {
        return { changed: false };
      }

      const updateRequestResult = await transaction.orm.public.EmailChangeRequest.where({
        id: request.id,
        stage: EmailChangeStage.NEW_EMAIL_PENDING,
        newEmailTokenHash: tokenHash,
      })
        .where((candidate) =>
          and(candidate.activeKey.isNotNull(), candidate.newEmailExpiresAt.gt(now)),
        )
        .updateAndCount({
          stage: EmailChangeStage.COMPLETED,
          activeKey: null,
          completedAt: now,
        });

      if (updateRequestResult !== 1) {
        return { changed: false };
      }

      requireRow(
        await transaction.orm.public.User.where({ id: request.userId }).updateFirst({
          email: request.newEmail,
          emailVerifiedAt: now,
        }),
        'User',
      );

      await transaction.orm.public.Session.where({ userId: request.userId }).deleteAndCount();
      await transaction.orm.public.PasswordResetToken.where({
        userId: request.userId,
      }).deleteAndCount();
      await transaction.orm.public.EmailVerificationToken.where({
        userId: request.userId,
      }).deleteAndCount();

      return { changed: true, oldEmail: currentUser.email };
    });
  }
}
