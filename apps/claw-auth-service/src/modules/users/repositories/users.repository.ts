import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { and, or } from '@prisma/orm-postgres/orm-client';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  CreditFallbackMode,
  CurrencyPreferenceMode,
  type User,
  type UserAppearancePreference,
  type UserCreateInput,
  type UserLanguagePreference,
  UserStatus,
} from '../../../generated/prisma';
import { type PrismaModels } from '../../../generated/prisma/client';
import { type ClientSurface } from '@claw/shared-types';
import { PresenceFilter, SortOrder } from '../../../common/enums';
import { SessionTerminationReason } from '../../sessions/enums/session-termination-reason.enum';
import { buildTerminationData } from '../../sessions/utilities/termination-data.utility';
import { escapeLikePattern } from '../../../common/utilities/like-pattern.utility';
import { sqlTimestamp } from '../../../common/utilities/sql-param.utility';
import { presenceCutoff } from '../service.utilities/presence.utility';
import {
  type AccountStandingRow,
  type PresenceSummary,
  type PublicProfileSource,
  type UpdateUserData,
  type UserFilters,
  type UserWithPresence,
} from '../types/users.types';
import { resolveUserSortField } from '../utilities/user-sort.utility';

@Injectable()
export class UsersRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: UserCreateInput): Promise<User> {
    return this.prisma.orm.public.User.create(data);
  }

  async findById(id: string): Promise<User | null> {
    return this.prisma.orm.public.User.where({ id }).first();
  }

  /** The admin view of one account: the row and where it has been seen. */
  async findByIdWithPresence(id: string): Promise<UserWithPresence | null> {
    return this.prisma.orm.public.User.where({ id })
      .include('clientPresences', (presence) => presence.select('client', 'lastSeenAt'))
      .first();
  }

  async findByEmail(email: string): Promise<User | null> {
    return this.prisma.orm.public.User.where({ email }).first();
  }

  async findByUsername(username: string): Promise<User | null> {
    return this.prisma.orm.public.User.where({ username }).first();
  }

  /** Active accounts only, for the public-profile lookup. Unknown, pending and suspended ids are simply absent. */
  async findActiveProfilesByIds(ids: readonly string[]): Promise<PublicProfileSource[]> {
    return this.prisma.orm.public.User.where({ status: UserStatus.ACTIVE })
      .where((user) => user.id.in([...ids]))
      .select('id', 'username', 'firstName', 'lastName')
      .all();
  }

  /**
   * ACTIVE only. An exact (case-sensitive) match always wins; otherwise a case-insensitive match
   * resolves only when it is unambiguous, because usernames are unique per case ("Ann" and "ann"
   * can both exist) and a mention must never land on the wrong person.
   */
  async findActiveProfileByUsername(username: string): Promise<PublicProfileSource | null> {
    const matches = await this.prisma.orm.public.User.where({ status: UserStatus.ACTIVE })
      // Escaped: `_` and `%` in a name are text here, never wildcards.
      .where((user) => user.username.ilike(escapeLikePattern(username)))
      .select('id', 'username', 'firstName', 'lastName')
      .limit(2)
      .all();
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
    const sortBy = resolveUserSortField(params.sortBy);
    const ascending = (params.sortOrder ?? SortOrder.DESC) === SortOrder.ASC;

    return this.prisma.transaction(async (tx) => {
      const users = await this.filteredUsers(tx.orm.public.User, params.filters)
        .include('clientPresences', (presence) => presence.select('client', 'lastSeenAt'))
        .orderBy(({ [sortBy]: column }) => (ascending ? column.asc() : column.desc()))
        .offset(params.skip)
        .limit(params.take)
        .all();
      const { total } = await this.filteredUsers(tx.orm.public.User, params.filters).aggregate(
        (agg) => ({ total: agg.count() }),
      );
      return { users, total };
    });
  }

  /** Ids of the accounts that still have to change their password (ADR-265). */
  async findIdsPendingPasswordChange(): Promise<string[]> {
    const rows = await this.prisma.orm.public.User.where({ mustChangePassword: true })
      .select('id')
      .all();
    return rows.map((row) => row.id);
  }

  /** The columns that decide whether an account may hold a credential (ADR-269). */
  async findStandingByIds(ids: readonly string[]): Promise<AccountStandingRow[]> {
    return this.prisma.orm.public.User.where((user) => user.id.in([...ids]))
      .select('id', 'status', 'bannedAt', 'bannedUntil')
      .all();
  }

  async updateById(id: string, data: UpdateUserData): Promise<User> {
    return this.prisma.orm.public.User.where({ id })
      .updateFirst(data)
      .then((row) => requireRow(row, 'User'));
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
    return this.prisma.transaction(async (transaction) => {
      await transaction.orm.public.EmailVerificationToken.where({
        userId: id,
        consumedAt: null,
      }).updateAndCount({ consumedAt: now });
      return transaction.orm.public.User.where({ id })
        .updateFirst({ status: UserStatus.ACTIVE, emailVerifiedAt: now })
        .then((row) => requireRow(row, 'User'));
    });
  }

  async deleteById(id: string): Promise<User> {
    return this.prisma.orm.public.User.where({ id })
      .deleteFirst()
      .then((row) => requireRow(row, 'User'));
  }

  /** Revokes every open session of a user and returns the ids, so the caller can publish them (ADR-112). */
  async revokeSessionsReturningIds(
    userId: string,
    reason: SessionTerminationReason,
    revokedAt = new Date(),
  ): Promise<string[]> {
    const open = await this.prisma.orm.public.Session.where({ userId, revokedAt: null })
      .select('id')
      .all();
    if (open.length === 0) return [];
    await this.prisma.orm.public.Session.where({ userId, revokedAt: null }).updateAndCount(
      buildTerminationData(reason, revokedAt),
    );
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
    const others = this.prisma.orm.public.Session.where({ userId, revokedAt: null }).where(
      (session) => session.id.neq(keepSessionId),
    );
    const open = await others.select('id').all();
    if (open.length === 0) return [];
    await others.updateAndCount(buildTerminationData(reason, revokedAt));
    return open.map((session) => session.id);
  }

  /** Clears every ban column. Used by unban and by the lazy lift of an expired timed ban. */
  async clearBan(id: string): Promise<User> {
    return this.prisma.orm.public.User.where({ id })
      .updateFirst({ bannedAt: null, bannedUntil: null, banReason: null, bannedByUserId: null })
      .then((row) => requireRow(row, 'User'));
  }

  /**
   * Writes lastSeenAt only when it is older than `staleBefore`. A raw statement on
   * purpose: an ORM update would also bump `updated_at`, which means "profile
   * changed", and presence is not a profile change. Returns the rows touched.
   */
  async touchLastSeen(id: string, now: Date, staleBefore: Date): Promise<number> {
    const { affectedRows } = await this.prisma.execute(
      this.prisma.raw
        .sql`UPDATE "users" SET "last_seen_at" = ${sqlTimestamp(now)} WHERE "id" = ${id} AND ("last_seen_at" IS NULL OR "last_seen_at" < ${sqlTimestamp(staleBefore)})`
        .affectedCount()
        .build(),
    );
    return affectedRows;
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
    const { affectedRows } = await this.prisma.execute(
      this.prisma.raw
        .sql`INSERT INTO "user_client_presence" ("user_id", "client", "last_seen_at") VALUES (${userId}, ${client}::"SessionClientKind", ${sqlTimestamp(now)}) ON CONFLICT ("user_id", "client") DO UPDATE SET "last_seen_at" = EXCLUDED."last_seen_at" WHERE "user_client_presence"."last_seen_at" < ${sqlTimestamp(staleBefore)}`
        .affectedCount()
        .build(),
    );
    return affectedRows;
  }

  async countPresence(now: Date): Promise<PresenceSummary> {
    const [onlineNow, active24h, bannedNow] = await this.prisma.transaction(async (tx) => {
      const online = await tx.orm.public.User.where((user) =>
        user.lastSeenAt.gte(presenceCutoff(PresenceFilter.ONLINE, now)),
      ).aggregate((agg) => ({ total: agg.count() }));
      const active = await tx.orm.public.User.where((user) =>
        user.lastSeenAt.gte(presenceCutoff(PresenceFilter.ACTIVE_24H, now)),
      ).aggregate((agg) => ({ total: agg.count() }));
      const banned = await this.activelyBanned(tx.orm.public.User, now).aggregate((agg) => ({
        total: agg.count(),
      }));
      return [online.total, active.total, banned.total] as const;
    });
    const onlineByClient = await this.countOnlineByClient(now);
    return { onlineNow, active24h, bannedNow, onlineByClient };
  }

  /** Accounts online now per app, every app present (0 when nobody). */
  async countOnlineByClient(now: Date): Promise<Record<ClientSurface, number>> {
    const rows = await this.prisma.orm.public.UserClientPresence.where((presence) =>
      presence.lastSeenAt.gte(presenceCutoff(PresenceFilter.ONLINE, now)),
    )
      .groupBy('client')
      .aggregate((agg) => ({ total: agg.count() }));
    const counts: Record<ClientSurface, number> = { WEB: 0, VSCODE: 0, CLI: 0, UNKNOWN: 0 };
    for (const row of rows) {
      counts[row.client] = row.total;
    }
    return counts;
  }

  async countAll(filters?: UserFilters): Promise<number> {
    const { total } = await this.filteredUsers(this.prisma.orm.public.User, filters).aggregate(
      (agg) => ({ total: agg.count() }),
    );
    return total;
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
    return this.prisma.orm.public.User.where({ id: userId })
      .updateFirst(data)
      .then((row) => requireRow(row, 'User'));
  }

  /** Banned right now: lifetime, or a timed ban whose end is still ahead. */
  private activelyBanned(users: PrismaModels['User'], now: Date): PrismaModels['User'] {
    return users.where((user) =>
      and(user.bannedAt.isNotNull(), or(user.bannedUntil.isNull(), user.bannedUntil.gt(now))),
    );
  }

  /** The admin list's filters, added to `users`. A filter that was not sent adds nothing. */
  private filteredUsers(users: PrismaModels['User'], filters?: UserFilters): PrismaModels['User'] {
    let query = users;

    if (filters?.role) {
      query = query.where({ role: filters.role });
    }

    if (filters?.status) {
      query = query.where({ status: filters.status });
    }

    if (filters?.planId) {
      query = query.where({ activePlanId: filters.planId });
    }

    if (filters?.verification) {
      const verified = filters.verification === 'VERIFIED';
      query = query.where((user) =>
        verified ? user.emailVerifiedAt.isNotNull() : user.emailVerifiedAt.isNull(),
      );
    }

    if (filters?.presence) {
      const since = presenceCutoff(filters.presence, new Date());
      query = query.where((user) => user.lastSeenAt.gte(since));
    }

    if (filters?.client) {
      const client = filters.client;
      const since = presenceCutoff(PresenceFilter.ONLINE, new Date());
      query = query.where((user) =>
        user.clientPresences.some((presence) =>
          and(presence.client.eq(client), presence.lastSeenAt.gte(since)),
        ),
      );
    }

    if (filters?.banned) {
      query = this.activelyBanned(query, new Date());
    }

    if (filters?.search) {
      const pattern = `%${escapeLikePattern(filters.search)}%`;
      query = query.where((user) => or(user.email.ilike(pattern), user.username.ilike(pattern)));
    }

    return query;
  }
}
