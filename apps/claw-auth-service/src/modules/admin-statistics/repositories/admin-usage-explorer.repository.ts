import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type UsageClientRow } from '../types/admin-usage-analytics.types';
import {
  CLIENT_SPLIT_COLUMNS_SQL,
  CLIENT_SPLIT_LIMIT,
  CLIENT_SPLIT_ROW,
  EXPLORER_DIMENSION_SQL,
  EXPLORER_FILTER_OPTIONS_LIMIT,
  EXPLORER_FROM_SQL,
  EXPLORER_GROUP_ROW,
  EXPLORER_GROUP_SORT_SQL,
  EXPLORER_REQUEST_ROW,
  EXPLORER_ROW_SORT_SQL,
  EXPLORER_SUMS_ROW,
  EXPLORER_SUMS_SQL,
  LIKE_ESCAPE_PATTERN,
  ROW_BILLING_KIND_SQL,
  ROW_COST_KIND_SQL,
  ROW_COST_SQL,
  ROW_INPUT_TOKENS_SQL,
  ROW_OUTPUT_TOKENS_SQL,
} from '../constants/admin-usage-explorer.constants';
import { EMPTY_SQL } from '../constants/sql-fragment.constants';
import { type SqlFragment } from '../types/sql-fragment.types';
import { andSql, sqlFragment } from '../utilities/sql-fragment.utility';
import { sqlTimestamp } from '../../../common/utilities/sql-param.utility';
import { UsageBillingKind, UsageLeaderboardDimension } from '../enums/usage-cost-kind.enum';
import {
  type ExplorerBucketRow,
  type ExplorerCursor,
  type ExplorerGroupRow,
  type ExplorerOptionRow,
  type ExplorerRequestRow,
  type ExplorerScope,
  type ExplorerSumsRow,
  type ExplorerUserIdentityRow,
  type GroupPageQuery,
  type RequestPageQuery,
} from '../types/admin-usage-explorer.types';

/**
 * Read-only aggregates behind the admin usage explorer.
 *
 * Every query is bounded: a half-open `created_at` window the service already
 * capped at 90 days, a fixed LIMIT, and parameterised filters. Sort columns and
 * dimensions come from static SQL fragments chosen by enum, so no caller text is
 * ever interpolated into SQL. RELEASED rows (refunded holds) are excluded, the
 * same rule the quota meter and the attribution view use. Nothing here writes.
 */
@Injectable()
export class AdminUsageExplorerRepository {
  constructor(private readonly prisma: PrismaService) {}

  async totals(scope: ExplorerScope): Promise<ExplorerSumsRow | undefined> {
    const rows = await this.prisma.query(
      this.prisma.raw.sql`
      SELECT ${EXPLORER_SUMS_SQL} FROM ${EXPLORER_FROM_SQL} WHERE ${this.where(scope)}`
        .returnsRow(EXPLORER_SUMS_ROW)
        .build(),
    );
    return rows[0];
  }

  /** One keyset page of grouped rows; callers ask for `limit` and read one extra to detect more. */
  async groupPage(query: GroupPageQuery): Promise<ExplorerGroupRow[]> {
    const dimension = EXPLORER_DIMENSION_SQL[query.dimension];
    const sortExpr = EXPLORER_GROUP_SORT_SQL[query.sort];
    if (dimension === undefined || sortExpr === undefined) {
      return [];
    }
    const where = this.where(query.scope, this.groupSearch(query.dimension, query.search));
    return this.prisma.query(
      this.prisma.raw.sql`
      SELECT * FROM (
        SELECT ${dimension.key} AS group_key, ${dimension.extras}, ${EXPLORER_SUMS_SQL},
          (${sortExpr})::text AS sort_val
        FROM ${EXPLORER_FROM_SQL} WHERE ${where}
        GROUP BY ${dimension.groupBy}
      ) t
      ${this.cursorWhere(sqlFragment`t.group_key`, query.cursor, query.descending)}
      ORDER BY t.sort_val::numeric ${this.direction(query.descending)}, t.group_key ${this.direction(query.descending)}
      LIMIT ${query.limit}`
        .returnsRow(EXPLORER_GROUP_ROW)
        .build(),
    );
  }

  async distinctUsers(scope: ExplorerScope, search: string | null): Promise<number> {
    const where = this.where(scope, this.groupSearch(UsageLeaderboardDimension.USER, search));
    const rows = await this.prisma.query(
      this.prisma.raw.sql`
      SELECT COUNT(DISTINCT w.user_id)::int AS total FROM ${EXPLORER_FROM_SQL} WHERE ${where}`
        .returnsRow({ total: 'pg/int4@1' })
        .build(),
    );
    return rows[0]?.total ?? 0;
  }

  /** Buckets are bounded by the range cap: at most 168 hourly or 90 daily rows. */
  async series(scope: ExplorerScope, hourly: boolean): Promise<ExplorerBucketRow[]> {
    const trunc = hourly ? sqlFragment`'hour'` : sqlFragment`'day'`;
    return this.prisma.query(
      this.prisma.raw.sql`
      SELECT date_trunc(${trunc}, w.created_at AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS bucket_start,
        ${EXPLORER_SUMS_SQL}
      FROM ${EXPLORER_FROM_SQL} WHERE ${this.where(scope)}
      GROUP BY 1 ORDER BY 1 ASC`
        .returnsRow({ bucket_start: 'pg/timestamp-date@1', ...EXPLORER_SUMS_ROW })
        .build(),
    );
  }

  /** The filtered ledger per client. */
  async byClient(scope: ExplorerScope): Promise<UsageClientRow[]> {
    return this.prisma.query(
      this.prisma.raw.sql`
      SELECT ${CLIENT_SPLIT_COLUMNS_SQL}
      FROM ${EXPLORER_FROM_SQL} WHERE ${this.where(scope)}
      GROUP BY w.client_kind ORDER BY COUNT(*) DESC LIMIT ${CLIENT_SPLIT_LIMIT}`
        .returnsRow(CLIENT_SPLIT_ROW)
        .build(),
    );
  }

  /** One keyset page of single ledger rows. Safe fields only: no prompt, response or key ever lives here. */
  async requestPage(query: RequestPageQuery): Promise<ExplorerRequestRow[]> {
    const sortExpr = EXPLORER_ROW_SORT_SQL[query.sort];
    if (sortExpr === undefined) {
      return [];
    }
    const where = this.where(query.scope, this.requestSearch(query.search));
    return this.prisma.query(
      this.prisma.raw.sql`
      SELECT t.id, t.created_at, t.provider, t.model, t.workflow, t.state,
        t.input_tokens, t.output_tokens, t.cached_tokens, t.cache_write_tokens,
        t.reasoning_tokens, t.weighted_tokens, t.tool_call_count,
        t.cost_micro_usd, t.cost_kind, t.billing, t.sort_val
      FROM (
        SELECT w.id, w.created_at, w.provider, w.model, w.workflow, w.state::text AS state,
          ${ROW_INPUT_TOKENS_SQL} AS input_tokens, ${ROW_OUTPUT_TOKENS_SQL} AS output_tokens,
          w.raw_cached_tokens AS cached_tokens, w.raw_cache_write_tokens AS cache_write_tokens,
          w.raw_reasoning_tokens AS reasoning_tokens, w.weighted_tokens, w.tool_call_count,
          COALESCE(${ROW_COST_SQL}, 0)::text AS cost_micro_usd,
          ${ROW_COST_KIND_SQL} AS cost_kind,
          ${ROW_BILLING_KIND_SQL} AS billing,
          (${sortExpr})::text AS sort_val
        FROM ${EXPLORER_FROM_SQL} WHERE ${where}
      ) t
      ${this.cursorWhere(sqlFragment`t.id`, query.cursor, query.descending)}
      ORDER BY t.sort_val::numeric ${this.direction(query.descending)}, t.id ${this.direction(query.descending)}
      LIMIT ${query.limit}`
        .returnsRow(EXPLORER_REQUEST_ROW)
        .build(),
    );
  }

  async providerOptions(scope: ExplorerScope): Promise<ExplorerOptionRow[]> {
    return this.prisma.query(
      this.prisma.raw.sql`
      SELECT k.provider_key AS value FROM ${EXPLORER_FROM_SQL} WHERE ${this.where(scope)}
      GROUP BY k.provider_key ORDER BY COUNT(*) DESC LIMIT ${EXPLORER_FILTER_OPTIONS_LIMIT}`
        .returnsRow({ value: 'pg/text@1' })
        .build(),
    );
  }

  async modelOptions(scope: ExplorerScope): Promise<ExplorerOptionRow[]> {
    return this.prisma.query(
      this.prisma.raw.sql`
      SELECT w.model AS value FROM ${EXPLORER_FROM_SQL} WHERE ${this.where(scope)}
      GROUP BY w.model ORDER BY COUNT(*) DESC LIMIT ${EXPLORER_FILTER_OPTIONS_LIMIT}`
        .returnsRow({ value: 'pg/text@1' })
        .build(),
    );
  }

  async workflowOptions(scope: ExplorerScope): Promise<ExplorerOptionRow[]> {
    return this.prisma.query(
      this.prisma.raw.sql`
      SELECT k.workflow_key AS value FROM ${EXPLORER_FROM_SQL} WHERE ${this.where(scope)}
      GROUP BY k.workflow_key ORDER BY COUNT(*) DESC LIMIT ${EXPLORER_FILTER_OPTIONS_LIMIT}`
        .returnsRow({ value: 'pg/text@1' })
        .build(),
    );
  }

  async findUserIdentity(userId: string): Promise<ExplorerUserIdentityRow | null> {
    const user = await this.prisma.orm.public.User.where({ id: userId })
      .select('id', 'email', 'username', 'role', 'status')
      .first();
    return user === null
      ? null
      : {
          id: user.id,
          email: user.email,
          username: user.username,
          role: String(user.role),
          status: String(user.status),
        };
  }

  private direction(descending: boolean): SqlFragment {
    return descending ? sqlFragment`DESC` : sqlFragment`ASC`;
  }

  /** Keyset condition on (sort value, key). Both sides are bound parameters. */
  private cursorWhere(
    key: SqlFragment,
    cursor: ExplorerCursor | null,
    descending: boolean,
  ): SqlFragment {
    if (cursor === null) {
      return EMPTY_SQL;
    }
    return descending
      ? sqlFragment`WHERE (t.sort_val::numeric, ${key}) < (${cursor.v}::numeric, ${cursor.id})`
      : sqlFragment`WHERE (t.sort_val::numeric, ${key}) > (${cursor.v}::numeric, ${cursor.id})`;
  }

  private likePattern(search: string): string {
    return `%${search.replace(LIKE_ESCAPE_PATTERN, '\\$&')}%`;
  }

  private groupSearch(
    dimension: UsageLeaderboardDimension,
    search: string | null,
  ): SqlFragment | null {
    if (search === null) {
      return null;
    }
    const pattern = this.likePattern(search);
    switch (dimension) {
      case UsageLeaderboardDimension.USER:
        return sqlFragment`(u.email ILIKE ${pattern} OR u.username ILIKE ${pattern} OR w.user_id = ${search})`;
      case UsageLeaderboardDimension.PROVIDER:
        return sqlFragment`(w.provider ILIKE ${pattern} OR k.provider_key ILIKE ${pattern})`;
      case UsageLeaderboardDimension.MODEL:
        return sqlFragment`(w.model ILIKE ${pattern} OR w.provider ILIKE ${pattern})`;
      case UsageLeaderboardDimension.WORKFLOW:
        return sqlFragment`k.workflow_key ILIKE ${pattern}`;
    }
  }

  private requestSearch(search: string | null): SqlFragment | null {
    if (search === null) {
      return null;
    }
    const pattern = this.likePattern(search);
    return sqlFragment`(w.model ILIKE ${pattern} OR w.provider ILIKE ${pattern} OR k.workflow_key ILIKE ${pattern})`;
  }

  private billingClause(billing: UsageBillingKind): SqlFragment {
    switch (billing) {
      case UsageBillingKind.CREDIT:
        return sqlFragment`w.is_payg`;
      case UsageBillingKind.ALLOWANCE:
        return sqlFragment`(NOT w.is_payg AND w.is_free_allowance)`;
      case UsageBillingKind.UNMETERED:
        return sqlFragment`(NOT w.is_payg AND NOT w.is_free_allowance AND u.role::text = 'ADMIN')`;
      case UsageBillingKind.PLAN:
        return sqlFragment`(NOT w.is_payg AND NOT w.is_free_allowance AND (u.role IS NULL OR u.role::text <> 'ADMIN'))`;
    }
  }

  private where(scope: ExplorerScope, extra: SqlFragment | null = null): SqlFragment {
    const parts: SqlFragment[] = [
      sqlFragment`w.created_at >= ${sqlTimestamp(scope.from)} AND w.created_at < ${sqlTimestamp(scope.to)} AND w.state <> 'RELEASED'`,
    ];
    if (scope.userId !== null) {
      parts.push(sqlFragment`w.user_id = ${scope.userId}`);
    }
    if (scope.provider !== null) {
      parts.push(sqlFragment`k.provider_key = ${scope.provider}`);
    }
    if (scope.model !== null) {
      parts.push(sqlFragment`w.model = ${scope.model}`);
    }
    if (scope.workflow !== null) {
      parts.push(sqlFragment`k.workflow_key = ${scope.workflow}`);
    }
    if (scope.billing !== null) {
      parts.push(this.billingClause(scope.billing));
    }
    if (extra !== null) {
      parts.push(extra);
    }
    return andSql(parts);
  }
}
