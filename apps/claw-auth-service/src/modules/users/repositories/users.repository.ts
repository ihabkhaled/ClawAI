import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  CreditFallbackMode,
  CurrencyPreferenceMode,
  Prisma,
  User,
  UserAppearancePreference,
  UserLanguagePreference,
  UserStatus,
} from '../../../generated/prisma';
import { type ClientSurface } from '@claw/shared-types';
import { PresenceFilter, SortOrder } from '../../../common/enums';
import { SessionTerminationReason } from '../../sessions/enums/session-termination-reason.enum';
import { buildTerminationData } from '../../sessions/utilities/termination-data.utility';
import { presenceCutoff } from '../service.utilities/presence.utility';
import { CLIENT_PRESENCE_INCLUDE } from '../constants/user-admin.constants';
import {
  type AccountStandingRow,
  type PresenceSummary,
  type PublicProfileSource,
  type UpdateUserData,
  type UserFilters,
  type UserWithPresence,
} from '../types/users.types';

@Injectable()
export class UsersRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: Prisma.UserCreateInput): Promise<User> {
    return this.prisma.user.create({ data });
  }

  async findById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  /** The admin view of one account: the row and where it has been seen. */
  async findByIdWithPresence(id: string): Promise<UserWithPresence | null> {
    return this.prisma.user.findUnique({ where: { id }, include: CLIENT_PRESENCE_INCLUDE });
  }

  async findByEmail(email: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { email } });
  }

  async findByUsername(username: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { username } });
  }

  /** Active accounts only, for the public-profile lookup. Unknown, pending and suspended ids are simply absent. */
  async findActiveProfilesByIds(ids: readonly string[]): Promise<PublicProfileSource[]> {
    return this.prisma.user.findMany({
      where: { id: { in: [...ids] }, status: UserStatus.ACTIVE },
      select: { id: true, username: true, firstName: true, lastName: true },
    });
  }

  /**
   * ACTIVE only. An exact (case-sensitive) match always wins; otherwise a case-insensitive match
   * resolves only when it is unambiguous, because usernames are unique per case ("Ann" and "ann"
   * can both exist) and a mention must never land on the wrong person.
   */
  async findActiveProfileByUsername(username: string): Promise<PublicProfileSource | null> {
    const matches = await this.prisma.user.findMany({
      where: { username: { equals: username, mode: 'insensitive' }, status: UserStatus.ACTIVE },
      select: { id: true, username: true, firstName: true, lastName: true },
      take: 2,
    });
    const exact = matches.find((match) => match.username === username);
    if (exact) return exact;
    return matches.length === 1 ? (matches[0] ?? null) : null;
  }

  async findAll(params: {
    skip: number;
    take: number;
    filters?: UserFilters;
    sortBy?: string;
    sortOrder?: SortOrder;
  }): Promise<{ users: UserWithPresence[]; total: number }> {
    const where = this.buildWhereClause(params.filters);
    const orderBy = { [params.sortBy ?? 'createdAt']: params.sortOrder ?? SortOrder.DESC };

    const [users, total] = await this.prisma.$transaction([
      this.prisma.user.findMany({
        where,
        skip: params.skip,
        take: params.take,
        orderBy,
        include: CLIENT_PRESENCE_INCLUDE,
      }),
      this.prisma.user.count({ where }),
    ]);
    return { users, total };
  }

  /** Ids of the accounts that still have to change their password (ADR-265). */
  async findIdsPendingPasswordChange(): Promise<string[]> {
    const rows = await this.prisma.user.findMany({
      where: { mustChangePassword: true },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  /** The columns that decide whether an account may hold a credential (ADR-269). */
  async findStandingByIds(ids: readonly string[]): Promise<AccountStandingRow[]> {
    return this.prisma.user.findMany({
      where: { id: { in: [...ids] } },
      select: { id: true, status: true, bannedAt: true, bannedUntil: true },
    });
  }

  async updateById(id: string, data: UpdateUserData): Promise<User> {
    return this.prisma.user.update({ where: { id }, data });
  }

  /**
   * Clears a PENDING account's email wall in one transaction.
   *
   * Three writes that must not be separable: the status, the verification
   * timestamp, and burning the outstanding token. Setting the status alone —
   * which is all `PATCH /users/:id` ever did — leaves `emailVerifiedAt` null and
   * a live token in the user's inbox, so the account reads as unverified
   * everywhere and the emailed link still works.
   *
   * The token is marked consumed rather than deleted so the verify-email page
   * can tell "already used" from "never existed" and say so.
   */
  async activateAndVerify(id: string, now: Date): Promise<User> {
    return this.prisma.$transaction(async (transaction) => {
      await transaction.emailVerificationToken.updateMany({
        where: { userId: id, consumedAt: null },
        data: { consumedAt: now },
      });
      return transaction.user.update({
        where: { id },
        data: { status: UserStatus.ACTIVE, emailVerifiedAt: now },
      });
    });
  }

  async deleteById(id: string): Promise<User> {
    return this.prisma.user.delete({ where: { id } });
  }

  /** Revokes every open session of a user and returns the ids, so the caller can publish them (ADR-112). */
  async revokeSessionsReturningIds(
    userId: string,
    reason: SessionTerminationReason,
    revokedAt = new Date(),
  ): Promise<string[]> {
    const open = await this.prisma.session.findMany({
      where: { userId, revokedAt: null },
      select: { id: true },
    });
    if (open.length === 0) return [];
    await this.prisma.session.updateMany({
      where: { userId, revokedAt: null },
      data: buildTerminationData(reason, revokedAt),
    });
    return open.map((session) => session.id);
  }

  /**
   * Revokes every open session of a user EXCEPT one (the device that asked for the change) and returns
   * the ids, so the caller can publish them: a closed login whose access token lives on for 15 minutes
   * is not closed (ADR-112).
   */
  async revokeOtherSessionsReturningIds(
    userId: string,
    keepSessionId: string,
    reason: SessionTerminationReason,
    revokedAt = new Date(),
  ): Promise<string[]> {
    const where = { userId, revokedAt: null, id: { not: keepSessionId } };
    const open = await this.prisma.session.findMany({ where, select: { id: true } });
    if (open.length === 0) return [];
    await this.prisma.session.updateMany({ where, data: buildTerminationData(reason, revokedAt) });
    return open.map((session) => session.id);
  }

  /** Clears every ban column. Used by unban and by the lazy lift of an expired timed ban. */
  async clearBan(id: string): Promise<User> {
    return this.prisma.user.update({
      where: { id },
      data: { bannedAt: null, bannedUntil: null, banReason: null, bannedByUserId: null },
    });
  }

  /**
   * Writes lastSeenAt only when it is older than `staleBefore`. A raw statement on
   * purpose: Prisma's update would also bump `updated_at`, which means "profile
   * changed", and presence is not a profile change. Returns the rows touched.
   */
  async touchLastSeen(id: string, now: Date, staleBefore: Date): Promise<number> {
    return this.prisma
      .$executeRaw`UPDATE "users" SET "last_seen_at" = ${now} WHERE "id" = ${id} AND ("last_seen_at" IS NULL OR "last_seen_at" < ${staleBefore})`;
  }

  /**
   * Marks one (user, client) pair seen, creating it the first time. A pair seen
   * after `staleBefore` is left alone. Returns the rows written (0 or 1).
   */
  async touchClientPresence(
    userId: string,
    client: ClientSurface,
    now: Date,
    staleBefore: Date,
  ): Promise<number> {
    return this.prisma
      .$executeRaw`INSERT INTO "user_client_presence" ("user_id", "client", "last_seen_at") VALUES (${userId}, ${client}::"SessionClientKind", ${now}) ON CONFLICT ("user_id", "client") DO UPDATE SET "last_seen_at" = EXCLUDED."last_seen_at" WHERE "user_client_presence"."last_seen_at" < ${staleBefore}`;
  }

  async countPresence(now: Date): Promise<PresenceSummary> {
    const [onlineNow, active24h, bannedNow] = await this.prisma.$transaction([
      this.prisma.user.count({
        where: { lastSeenAt: { gte: presenceCutoff(PresenceFilter.ONLINE, now) } },
      }),
      this.prisma.user.count({
        where: { lastSeenAt: { gte: presenceCutoff(PresenceFilter.ACTIVE_24H, now) } },
      }),
      this.prisma.user.count({ where: this.activeBanWhere(now) }),
    ]);
    const onlineByClient = await this.countOnlineByClient(now);
    return { onlineNow, active24h, bannedNow, onlineByClient };
  }

  /** Accounts online now per app, every app present (0 when nobody). */
  async countOnlineByClient(now: Date): Promise<Record<ClientSurface, number>> {
    const rows = await this.prisma.userClientPresence.groupBy({
      by: ['client'],
      where: { lastSeenAt: { gte: presenceCutoff(PresenceFilter.ONLINE, now) } },
      _count: { _all: true },
    });
    const counts: Record<ClientSurface, number> = { WEB: 0, VSCODE: 0, CLI: 0, UNKNOWN: 0 };
    for (const row of rows) {
      counts[row.client] = row._count._all;
    }
    return counts;
  }

  async countAll(filters?: UserFilters): Promise<number> {
    const where = this.buildWhereClause(filters);
    return this.prisma.user.count({ where });
  }

  async updatePreferences(
    userId: string,
    data: {
      languagePreference?: UserLanguagePreference;
      appearancePreference?: UserAppearancePreference;
      currencyPreferenceMode?: CurrencyPreferenceMode;
      preferredCountryCode?: string | null;
      preferredCurrencyCode?: string | null;
      ttsVoice?: string | null;
      creditFallbackMode?: CreditFallbackMode;
    },
  ): Promise<User> {
    return this.prisma.user.update({
      where: { id: userId },
      data,
    });
  }

  /** Banned right now: lifetime, or a timed ban whose end is still ahead. */
  private activeBanWhere(now: Date): Prisma.UserWhereInput {
    return {
      bannedAt: { not: null },
      OR: [{ bannedUntil: null }, { bannedUntil: { gt: now } }],
    };
  }

  private buildWhereClause(filters?: UserFilters): Prisma.UserWhereInput {
    const where: Prisma.UserWhereInput = {};

    if (filters?.role) {
      where.role = filters.role;
    }

    if (filters?.status) {
      where.status = filters.status;
    }

    if (filters?.planId) {
      where.activePlanId = filters.planId;
    }

    if (filters?.verification) {
      where.emailVerifiedAt = filters.verification === 'VERIFIED' ? { not: null } : null;
    }

    if (filters?.presence) {
      where.lastSeenAt = { gte: presenceCutoff(filters.presence, new Date()) };
    }

    if (filters?.client) {
      where.clientPresences = {
        some: {
          client: filters.client,
          lastSeenAt: { gte: presenceCutoff(PresenceFilter.ONLINE, new Date()) },
        },
      };
    }

    if (filters?.banned) {
      where.AND = [this.activeBanWhere(new Date())];
    }

    if (filters?.search) {
      where.OR = [
        { email: { contains: filters.search, mode: 'insensitive' } },
        { username: { contains: filters.search, mode: 'insensitive' } },
      ];
    }

    return where;
  }
}
