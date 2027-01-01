import type { RawRowQuery } from '@prisma/orm-family-sql/relational-core/expression';
import { Injectable } from '@nestjs/common';
import { param } from '@prisma/orm-postgres/runtime';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  REVOCATION_BATCH_SIZE,
  SESSION_FAMILY_ROW,
  SESSION_FRAGMENT_ROW,
} from '../constants/session-admin.constants';
import type { SessionState } from '../enums/session-state.enum';
import type { SessionTerminationReason } from '../enums/session-termination-reason.enum';
import type {
  ClearLogsResult,
  SessionFamilyRow,
  SessionSummary,
} from '../types/session-admin.types';

/**
 * Every query that reads or closes whole logins (refresh families) for the admin session
 * screens (ADR-204). A "login" is a family; its newest row says where it stands, because a
 * refresh adds a row and never edits the login's origin.
 *
 * State, decided from the newest row and the clock: revoked => TERMINATED, else past its
 * expiry => EXPIRED, else ACTIVE. EXPIRED is never stored.
 *
 * Every statement is parameterised (the raw SQL tag); nothing is concatenated.
 */
@Injectable()
export class SessionAdminRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The CTE shared by list and summary: one row per family of one user. */
  private familyRows(userId: string, now: Date): RawRowQuery<{ part: number }> {
    return this.prisma.raw.sql`
      WITH latest AS (
        SELECT DISTINCT ON (s.family_id) s.*
        FROM sessions s
        WHERE s.user_id = ${userId}
        ORDER BY s.family_id, s.created_at DESC, s.id DESC
      ), fam AS (
        SELECT family_id, MIN(created_at) AS login_at, COUNT(*)::int AS rotations
        FROM sessions
        WHERE user_id = ${userId}
        GROUP BY family_id
      ), rows AS (
        SELECT
          l.family_id, l.ip_address, l.country_code, l.user_agent, l.os, l.browser, l.device_kind,
          l.client_kind::text AS client_kind, l.client_name, l.persistent,
          f.login_at, l.created_at AS last_used_at, l.expires_at, f.rotations,
          l.terminated_at, l.termination_reason, l.terminated_by_user_id,
          CASE
            WHEN l.revoked_at IS NOT NULL THEN 'TERMINATED'
            WHEN l.expires_at <= ${param(now, { codecId: 'pg/timestamp-date@1' })} THEN 'EXPIRED'
            ELSE 'ACTIVE'
          END AS state
        FROM latest l
        JOIN fam f ON f.family_id = l.family_id
      )`.returnsRow(SESSION_FRAGMENT_ROW);
  }

  /** A piece of a statement that is there only when its condition applies. */
  private clause(text: TemplateStringsArray, ...values: string[]): RawRowQuery<{ part: number }> {
    return this.prisma.raw.sql(text, ...values).returnsRow(SESSION_FRAGMENT_ROW);
  }

  async listFamilies(
    userId: string,
    state: SessionState | undefined,
    page: number,
    pageSize: number,
    now: Date,
  ): Promise<SessionFamilyRow[]> {
    const stateFilter = state === undefined ? this.clause`` : this.clause`WHERE r.state = ${state}`;
    return this.prisma.query(
      this.prisma.raw.sql`
      ${this.familyRows(userId, now)}
      SELECT r.*, u.username AS terminated_by_name, COUNT(*) OVER()::int AS total
      FROM rows r
      LEFT JOIN users u ON u.id = r.terminated_by_user_id
      ${stateFilter}
      ORDER BY r.last_used_at DESC, r.family_id
      LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`
        .returnsRow(SESSION_FAMILY_ROW)
        .build(),
    );
  }

  async summarize(userId: string, now: Date): Promise<SessionSummary> {
    const rows = await this.prisma.query(
      this.prisma.raw.sql`
      ${this.familyRows(userId, now)}
      SELECT state, COUNT(*)::int AS count FROM rows GROUP BY state`
        .returnsRow({ state: 'pg/text@1', count: 'pg/int4@1' })
        .build(),
    );
    const summary: SessionSummary = { active: 0, expired: 0, terminated: 0, total: 0 };
    for (const row of rows) {
      if (row.state === 'ACTIVE') summary.active = row.count;
      if (row.state === 'EXPIRED') summary.expired = row.count;
      if (row.state === 'TERMINATED') summary.terminated = row.count;
      summary.total += row.count;
    }
    return summary;
  }

  /** The family a session row belongs to (the caller's access token carries a row id). */
  async findFamilyIdBySessionId(sessionId: string): Promise<string | null> {
    const row = await this.prisma.orm.public.Session.where({ id: sessionId })
      .select('familyId')
      .first();
    return row?.familyId ?? null;
  }

  async familyExistsForUser(userId: string, familyId: string): Promise<boolean> {
    const count = (
      await this.prisma.orm.public.Session.where({ userId, familyId }).aggregate((agg) => ({
        total: agg.count(),
      }))
    ).total;
    return count > 0;
  }

  /** Whether the family's newest row is still a live login (the same rule the list shows). */
  async isFamilyActive(userId: string, familyId: string, now: Date): Promise<boolean> {
    const rows = await this.prisma.query(
      this.prisma.raw.sql`
      SELECT (revoked_at IS NULL AND expires_at > ${param(now, { codecId: 'pg/timestamp-date@1' })}) AS active
      FROM sessions
      WHERE user_id = ${userId} AND family_id = ${familyId}
      ORDER BY created_at DESC, id DESC
      LIMIT 1`
        .returnsRow({ active: 'pg/bool@1' })
        .build(),
    );
    return rows[0]?.active === true;
  }

  /**
   * Closes the open rows of one user, optionally only one family, optionally sparing one.
   * One atomic UPDATE .. RETURNING, so a refresh racing it cannot leave a row open that this
   * call reported closed. Returns the closed row ids (to publish to Redis, ADR-112).
   */
  async terminateOpenRows(input: {
    userId: string;
    familyId?: string;
    exceptFamilyId?: string;
    reason: SessionTerminationReason;
    actorUserId: string;
    at: Date;
  }): Promise<string[]> {
    const familyFilter =
      input.familyId === undefined ? this.clause`` : this.clause`AND family_id = ${input.familyId}`;
    const exceptFilter =
      input.exceptFamilyId === undefined
        ? this.clause``
        : this.clause`AND family_id <> ${input.exceptFamilyId}`;
    const at = param(input.at, { codecId: 'pg/timestamp-date@1' });
    const rows = await this.prisma.query(
      this.prisma.raw.sql`
      UPDATE sessions
      SET revoked_at = ${at}, terminated_at = ${at},
          termination_reason = ${input.reason}, terminated_by_user_id = ${input.actorUserId},
          updated_at = ${at}
      WHERE user_id = ${input.userId} AND revoked_at IS NULL
      ${familyFilter} ${exceptFilter}
      RETURNING id`
        .returnsRow({ id: 'pg/text@1' })
        .build(),
    );
    return rows.map((row) => row.id);
  }

  /** Counts the distinct families among the given rows' owners that this call closed. */
  async countFamilies(userId: string, ids: readonly string[]): Promise<number> {
    if (ids.length === 0) return 0;
    const groups = await this.prisma.orm.public.Session.where({ userId })
      .where((session) => session.id.in([...ids]))
      .groupBy('familyId')
      .aggregate((agg) => ({ total: agg.count() }));
    return groups.length;
  }

  /**
   * One bounded batch of the system-wide kill. Only rows that existed when the kill started
   * (`startedAt`) and are still open, so the loop always ends and a login made DURING the
   * incident survives. SKIP LOCKED lets two runs share work without blocking each other.
   */
  async terminateBatchGlobally(input: {
    startedAt: Date;
    accessCutoff: Date;
    exceptFamilyId: string | null;
    actorUserId: string;
    at: Date;
  }): Promise<string[]> {
    const except =
      input.exceptFamilyId === null
        ? this.clause``
        : this.clause`AND family_id <> ${input.exceptFamilyId}`;
    const at = param(input.at, { codecId: 'pg/timestamp-date@1' });
    const rows = await this.prisma.query(
      this.prisma.raw.sql`
      WITH picked AS (
        SELECT id FROM sessions
        WHERE revoked_at IS NULL
          AND expires_at > ${param(input.accessCutoff, { codecId: 'pg/timestamp-date@1' })}
          AND created_at <= ${param(input.startedAt, { codecId: 'pg/timestamp-date@1' })}
          ${except}
        ORDER BY id
        LIMIT ${REVOCATION_BATCH_SIZE}
        FOR UPDATE SKIP LOCKED
      )
      UPDATE sessions s
      SET revoked_at = ${at}, terminated_at = ${at},
          termination_reason = 'GLOBAL_TERMINATION', terminated_by_user_id = ${input.actorUserId},
          updated_at = ${at}
      FROM picked
      WHERE s.id = picked.id
      RETURNING s.id`
        .returnsRow({ id: 'pg/text@1' })
        .build(),
    );
    return rows.map((row) => row.id);
  }

  /**
   * Hard-deletes the INACTIVE logins (newest row revoked, or past its expiry) of one user, or of
   * everyone when `userId` is null; optionally one family. The inactivity test is inside the
   * DELETE itself, so a login that became active between a read and this call is never touched.
   */
  async deleteInactiveFamilies(input: {
    userId: string | null;
    familyId?: string;
    now: Date;
  }): Promise<ClearLogsResult> {
    const userFilter =
      input.userId === null ? this.clause`` : this.clause`WHERE user_id = ${input.userId}`;
    const outerUser =
      input.userId === null ? this.clause`` : this.clause`AND user_id = ${input.userId}`;
    const familyFilter =
      input.familyId === undefined ? this.clause`` : this.clause`AND family_id = ${input.familyId}`;
    const rows = await this.prisma.query(
      this.prisma.raw.sql`
      WITH inactive AS (
        SELECT family_id FROM (
          SELECT DISTINCT ON (family_id) family_id, revoked_at, expires_at
          FROM sessions
          ${userFilter}
          ORDER BY family_id, created_at DESC, id DESC
        ) newest
        WHERE newest.revoked_at IS NOT NULL OR newest.expires_at <= ${param(input.now, { codecId: 'pg/timestamp-date@1' })}
      ), deleted AS (
        DELETE FROM sessions
        WHERE family_id IN (SELECT family_id FROM inactive)
        ${outerUser} ${familyFilter}
        RETURNING family_id
      )
      SELECT COUNT(DISTINCT family_id)::int AS families, COUNT(*)::int AS total_rows FROM deleted`
        .returnsRow({ families: 'pg/int4@1', total_rows: 'pg/int4@1' })
        .build(),
    );
    const row = rows[0];
    return { families: row?.families ?? 0, rows: row?.total_rows ?? 0 };
  }

  /** The caller's own password hash, for the re-authentication step. Never leaves this module. */
  async findPasswordHash(userId: string): Promise<string | null> {
    const user = await this.prisma.orm.public.User.where({ id: userId })
      .select('passwordHash')
      .first();
    return user?.passwordHash ?? null;
  }

  async writeAudit(input: {
    actorUserId: string;
    action: string;
    targetUserId: string | null;
    familyCount: number;
    rowCount: number;
  }): Promise<void> {
    await this.prisma.orm.public.SessionAdminAudit.create(input);
  }
}
