import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type Session, type User, type UserCreateInput } from '../../../generated/prisma';
import { SessionTerminationReason } from '../../sessions/enums/session-termination-reason.enum';
import { buildTerminationData } from '../../sessions/utilities/termination-data.utility';
import type { CreateSessionInput, RotateSessionInput } from '../types/session.types';

@Injectable()
export class AuthRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findUserByEmail(email: string): Promise<User | null> {
    return this.prisma.orm.public.User.where({ email }).first();
  }

  async findUserByUsername(username: string): Promise<User | null> {
    return this.prisma.orm.public.User.where({ username }).first();
  }

  async findUserById(id: string): Promise<User | null> {
    return this.prisma.orm.public.User.where({ id }).first();
  }

  async createUser(data: UserCreateInput): Promise<User> {
    return this.prisma.orm.public.User.create(data);
  }

  // Compensation for a sign-up that could not finish. Every relation a fresh
  // account can have by then (plan trial redemption, verification token)
  // cascades on the user row, so one delete removes the whole attempt.
  async deleteUserById(id: string): Promise<void> {
    requireRow(await this.prisma.orm.public.User.where({ id }).deleteFirst(), 'User');
  }

  async createSession(data: CreateSessionInput): Promise<Session> {
    return this.prisma.orm.public.Session.create(data);
  }

  async findSessionByRefreshTokenHash(refreshTokenHash: string): Promise<Session | null> {
    return this.prisma.orm.public.Session.where({ refreshTokenHash }).first();
  }

  async findSessionById(id: string): Promise<Session | null> {
    return this.prisma.orm.public.Session.where({ id }).first();
  }

  async rotateSession(input: RotateSessionInput): Promise<Session | null> {
    return this.prisma.transaction(async (transaction) => {
      const updateResult = await transaction.orm.public.Session.where({
        id: input.currentSessionId,
        revokedAt: null,
        usedAt: null,
      }).updateAndCount({
        replacedBySessionId: input.replacement.id,
        usedAt: input.usedAt,
      });

      return updateResult === 1 ? transaction.orm.public.Session.create(input.replacement) : null;
    });
  }

  /**
   * Revokes the family and returns the ids it revoked.
   *
   * The ids are the point: every one of them may still have a signed access
   * token in a browser, and those are what the revocation cache holds until
   * they expire (TD-033). `updateMany` alone only counts them.
   */
  async revokeSessionFamily(
    familyId: string,
    reason: SessionTerminationReason,
    revokedAt = new Date(),
  ): Promise<string[]> {
    const open = await this.prisma.orm.public.Session.where({ familyId, revokedAt: null })
      .select('id')
      .all();
    if (open.length === 0) {
      return [];
    }
    await this.prisma.orm.public.Session.where({ familyId, revokedAt: null }).updateAndCount(
      buildTerminationData(reason, revokedAt),
    );

    return open.map((session) => session.id);
  }

  /** Revokes one session of one user, and reports whether it was open. */
  async revokeSessionForUser(
    sessionId: string,
    userId: string,
    reason: SessionTerminationReason = SessionTerminationReason.USER_LOGOUT,
    revokedAt = new Date(),
  ): Promise<boolean> {
    const result = await this.prisma.orm.public.Session.where({
      id: sessionId,
      userId,
      revokedAt: null,
    }).updateAndCount(buildTerminationData(reason, revokedAt));

    return result > 0;
  }

  async deleteSession(id: string): Promise<void> {
    requireRow(await this.prisma.orm.public.Session.where({ id }).deleteFirst(), 'Session');
  }

  async deleteExpiredSessions(): Promise<number> {
    const result = await this.prisma.orm.public.Session.where((session) =>
      session.expiresAt.lt(new Date()),
    ).deleteAndCount();
    return result;
  }
}
