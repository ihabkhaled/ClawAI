import { Injectable } from '@nestjs/common';

import { type PrismaSession } from '../../../generated/prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  OBS_ACTIVITY_ROW,
  OBS_BILLING_ROW,
  OBS_DIMENSION_SQL,
  OBS_FILTER_OPTIONS_LIMIT,
  OBS_FROM_SQL,
  OBS_GROUP_ROW,
  OBS_HEALTH_ROW,
  OBS_NO_PLAN_KEY,
  OBS_PLAN_ID_SQL,
  OBS_PLAN_KEY_SQL,
  OBS_PLAN_OPTIONS_LIMIT,
  OBS_SETTLED_SQL,
  OBS_SORT_SQL,
  OBS_STALE_RESERVED_SQL,
  OBS_STATEMENT_TIMEOUT_SQL,
  OBS_SUMS_ROW,
  OBS_SUMS_SQL,
  OBS_TRANSACTION_TIMEOUT_MS,
} from '../constants/admin-observability.constants';
import {
  CLIENT_SPLIT_COLUMNS_SQL,
  CLIENT_SPLIT_LIMIT,
  CLIENT_SPLIT_ROW,
  LIKE_ESCAPE_PATTERN,
  ROW_BILLING_KIND_SQL,
  ROW_COST_SQL,
} from '../constants/admin-usage-explorer.constants';
import { EMPTY_SQL } from '../constants/sql-fragment.constants';
import { type SqlFragment } from '../types/sql-fragment.types';
import { andSql, sqlFragment } from '../utilities/sql-fragment.utility';
import { sqlTextList, sqlTimestamp } from '../../../common/utilities/sql-param.utility';
import { type UsageClientRow } from '../types/admin-usage-analytics.types';
import { ObservabilityEntity, UsageBillingKind } from '../enums/usage-cost-kind.enum';
import {
  type ObservabilityActivityRow,
  type ObservabilityBillingRow,
  type ObservabilityBucketRow,
  type ObservabilityCountsRow,
  type ObservabilityEntityPageQuery,
  type ObservabilityGroupRow,
  type ObservabilityGroupTarget,
  type ObservabilityHealthRow,
  type ObservabilityPeopleRow,
  type ObservabilityPlanOptionRow,
  type ObservabilityScope,
  type ObservabilitySignupRow,
  type ObservabilitySumsRow,
} from '../types/admin-observability.types';
import { type ExplorerOptionRow } from '../types/admin-usage-explorer.types';

/**
 * Read-only aggregates behind the split observability pages.
 *
 * Every query is bounded: a half-open `created_at` window the service already
 * capped at 90 days, a fixed LIMIT, and parameterised filters. Every window read
 * also runs under `SET LOCAL statement_timeout` (`withTimeout`), so one slow scan
 * is cancelled instead of holding a pooled connection. Sort columns and
 * entities come from static SQL fragments chosen by enum, so no caller text is
 * ever interpolated. Business queries exclude RELEASED rows (refunded holds), the
 * same rule the quota meter uses; only the health queries look at them. Nothing
 * here writes.
 */
@Injectable()
export class AdminObservabilityRepository {
  constructor(private readonly prisma: PrismaService) {}

  async totals(scope: ObservabilityScope): Promise<ObservabilitySumsRow | undefined> {
    const rows = await this.withTimeout((tx) =>
      tx.query(
        tx.raw.sql`
      SELECT ${OBS_SUMS_SQL} FROM ${OBS_FROM_SQL} WHERE ${this.where(scope)}`
          .returnsRow(OBS_SUMS_ROW)
          .build(),
      ),
    );
    return rows[0];
  }

  /** One offset page of grouped rows. `total_groups` is the group count across all pages. */
  async entityPage(query: ObservabilityEntityPageQuery): Promise<ObservabilityGroupRow[]> {
    return this.withTimeout((tx) => {
      const dimension = OBS_DIMENSION_SQL[query.entity];
      const sortExpr = OBS_SORT_SQL[query.sort];
      const where = this.where(query.scope, this.entitySearch(query.entity, query.search));
      const direction = query.descending ? sqlFragment`DESC` : sqlFragment`ASC`;
      return tx.query(
        tx.raw.sql`
        SELECT * FROM (
          SELECT ${dimension.key} AS group_key, ${dimension.extras}, ${OBS_SUMS_SQL},
            (${sortExpr})::text AS sort_val,
            COUNT(*) OVER ()::int AS total_groups
          FROM ${OBS_FROM_SQL} WHERE ${where}
          GROUP BY ${dimension.groupBy}
        ) t
        ORDER BY t.sort_val::numeric ${direction}, t.group_key ${direction}
        LIMIT ${query.limit} OFFSET ${query.offset}`
          .returnsRow(OBS_GROUP_ROW)
          .build(),
      );
    });
  }

  /** Group count for a page past the end, where the window total is not available. */
  async countGroups(scope: ObservabilityScope, target: ObservabilityGroupTarget): Promise<number> {
    const dimension = OBS_DIMENSION_SQL[target.entity];
    const where = this.where(scope, this.entitySearch(target.entity, target.search));
    const rows = await this.withTimeout((tx) =>
      tx.query(
        tx.raw.sql`
      SELECT COUNT(*)::int AS total FROM (
        SELECT 1 FROM ${OBS_FROM_SQL}
        WHERE ${where}
        GROUP BY ${dimension.groupBy}
      ) g`
          .returnsRow({ total: 'pg/int4@1' })
          .build(),
      ),
    );
    return rows[0]?.total ?? 0;
  }

  /** The export read: the page query from offset 0 with the export cap as its limit. */
  async entityExport(query: ObservabilityEntityPageQuery): Promise<ObservabilityGroupRow[]> {
    return this.entityPage({ ...query, offset: 0 });
  }

  /** Buckets are bounded by the range cap: at most 168 hourly or 90 daily rows. */
  async series(scope: ObservabilityScope, hourly: boolean): Promise<ObservabilityBucketRow[]> {
    const trunc = hourly ? sqlFragment`'hour'` : sqlFragment`'day'`;
    return this.withTimeout((tx) =>
      tx.query(
        tx.raw.sql`
      SELECT date_trunc(${trunc}, w.created_at) AS bucket_start,
        COUNT(DISTINCT w.user_id)::int AS active_users, ${OBS_SUMS_SQL}
      FROM ${OBS_FROM_SQL} WHERE ${this.where(scope)}
      GROUP BY 1 ORDER BY 1 ASC`
          .returnsRow({
            bucket_start: 'pg/timestamp-date@1',
            active_users: 'pg/int4@1',
            ...OBS_SUMS_ROW,
          })
          .build(),
      ),
    );
  }

  /**
   * Active users and users whose first ever request falls inside the window.
   * First seen is ONE grouped read over just the active users' rows, not a
   * NOT EXISTS probe per ledger row.
   */
  async people(scope: ObservabilityScope): Promise<ObservabilityPeopleRow | undefined> {
    const rows = await this.withTimeout((tx) =>
      tx.query(
        tx.raw.sql`
      WITH active AS (
        SELECT w.user_id FROM ${OBS_FROM_SQL} WHERE ${this.where(scope)} GROUP BY w.user_id
      )
      SELECT COUNT(*)::int AS active_users,
        COUNT(*) FILTER (WHERE fs.first_seen_at >= ${sqlTimestamp(scope.from)})::int AS first_time_users
      FROM active a
      JOIN (
        SELECT p.user_id, MIN(p.created_at) AS first_seen_at
        FROM weighted_usage_records p
        WHERE p.user_id IN (SELECT user_id FROM active)
        GROUP BY p.user_id
      ) fs ON fs.user_id = a.user_id`
          .returnsRow({ active_users: 'pg/int4@1', first_time_users: 'pg/int4@1' })
          .build(),
      ),
    );
    return rows[0];
  }

  /** Accounts created in the window. Deliberately ignores every usage filter. */
  async newSignups(from: Date, to: Date): Promise<number> {
    const rows = await this.withTimeout((tx) =>
      tx.query(
        tx.raw.sql`
      SELECT COUNT(*)::int AS total FROM users WHERE created_at >= ${sqlTimestamp(from)} AND created_at < ${sqlTimestamp(to)}`
          .returnsRow({ total: 'pg/int4@1' })
          .build(),
      ),
    );
    return rows[0]?.total ?? 0;
  }

  async signupsSeries(from: Date, to: Date, hourly: boolean): Promise<ObservabilitySignupRow[]> {
    const trunc = hourly ? sqlFragment`'hour'` : sqlFragment`'day'`;
    return this.withTimeout((tx) =>
      tx.query(
        tx.raw.sql`
      SELECT date_trunc(${trunc}, created_at) AS bucket_start, COUNT(*)::int AS total
      FROM users WHERE created_at >= ${sqlTimestamp(from)} AND created_at < ${sqlTimestamp(to)}
      GROUP BY 1 ORDER BY 1 ASC`
          .returnsRow({ bucket_start: 'pg/timestamp-date@1', total: 'pg/int4@1' })
          .build(),
      ),
    );
  }

  /** The filtered ledger per client, under the same shared filters as every page. */
  async byClient(scope: ObservabilityScope): Promise<UsageClientRow[]> {
    return this.withTimeout((tx) =>
      tx.query(
        tx.raw.sql`
      SELECT ${CLIENT_SPLIT_COLUMNS_SQL}
      FROM ${OBS_FROM_SQL} WHERE ${this.where(scope)}
      GROUP BY w.client_kind ORDER BY COUNT(*) DESC LIMIT ${CLIENT_SPLIT_LIMIT}`
          .returnsRow(CLIENT_SPLIT_ROW)
          .build(),
      ),
    );
  }

  /** Distinct providers, models, plans and workflows in the window, so each "View all N" has a number. */
  async counts(scope: ObservabilityScope): Promise<ObservabilityCountsRow | undefined> {
    const rows = await this.withTimeout((tx) =>
      tx.query(
        tx.raw.sql`
      SELECT COUNT(DISTINCT k.provider_key)::int AS providers,
        COUNT(DISTINCT k.provider_key || '/' || w.model)::int AS models,
        COUNT(DISTINCT ${OBS_PLAN_KEY_SQL})::int AS plans,
        COUNT(DISTINCT k.workflow_key)::int AS workflows
      FROM ${OBS_FROM_SQL} WHERE ${this.where(scope)}`
          .returnsRow({
            providers: 'pg/int4@1',
            models: 'pg/int4@1',
            plans: 'pg/int4@1',
            workflows: 'pg/int4@1',
          })
          .build(),
      ),
    );
    return rows[0];
  }

  /** Created-at is stored as a UTC timestamp, so EXTRACT needs no zone conversion. */
  async hourOfDay(scope: ObservabilityScope): Promise<ObservabilityActivityRow[]> {
    return this.withTimeout((tx) =>
      tx.query(
        tx.raw.sql`
      SELECT EXTRACT(HOUR FROM w.created_at)::int AS bucket, COUNT(*)::int AS requests,
        COALESCE(SUM(${ROW_COST_SQL}), 0)::text AS cost_micro_usd
      FROM ${OBS_FROM_SQL} WHERE ${this.where(scope)}
      GROUP BY 1 ORDER BY 1 ASC`
          .returnsRow(OBS_ACTIVITY_ROW)
          .build(),
      ),
    );
  }

  async dayOfWeek(scope: ObservabilityScope): Promise<ObservabilityActivityRow[]> {
    return this.withTimeout((tx) =>
      tx.query(
        tx.raw.sql`
      SELECT EXTRACT(ISODOW FROM w.created_at)::int AS bucket, COUNT(*)::int AS requests,
        COALESCE(SUM(${ROW_COST_SQL}), 0)::text AS cost_micro_usd
      FROM ${OBS_FROM_SQL} WHERE ${this.where(scope)}
      GROUP BY 1 ORDER BY 1 ASC`
          .returnsRow(OBS_ACTIVITY_ROW)
          .build(),
      ),
    );
  }

  async billingSplit(scope: ObservabilityScope): Promise<ObservabilityBillingRow[]> {
    return this.withTimeout((tx) =>
      tx.query(
        tx.raw.sql`
      SELECT ${ROW_BILLING_KIND_SQL} AS billing, COUNT(*)::int AS requests,
        COALESCE(SUM(${ROW_COST_SQL}), 0)::text AS cost_micro_usd
      FROM ${OBS_FROM_SQL} WHERE ${this.where(scope)}
      GROUP BY 1 ORDER BY 2 DESC`
          .returnsRow(OBS_BILLING_ROW)
          .build(),
      ),
    );
  }

  /**
   * Settled vs refunded holds and reserve-to-settle time, over ALL states
   * (the only queries that look at RELEASED rows). With `keys`, one row per
   * listed group; with `entity` and no keys, the groups with the most refunded
   * holds, `limit` of them; with neither, one overall row. The counts read every
   * row; the settle TIMES skip legacy rows (`OBS_SETTLED_SQL`).
   */
  async health(
    scope: ObservabilityScope,
    grouping: { entity: ObservabilityEntity; keys: string[] | null; limit: number } | null,
  ): Promise<ObservabilityHealthRow[]> {
    const dimension = grouping === null ? null : OBS_DIMENSION_SQL[grouping.entity];
    const keys = grouping?.keys ?? null;
    const keyFilter =
      dimension === null || keys === null
        ? null
        : sqlFragment`${dimension.key} = ANY(${sqlTextList(keys)}::text[])`;
    const where = this.where(scope, keyFilter, true);
    const groupSelect = dimension === null ? sqlFragment`NULL::text` : dimension.key;
    const groupBy = dimension === null ? EMPTY_SQL : sqlFragment`GROUP BY ${dimension.groupBy}`;
    const order =
      grouping === null
        ? EMPTY_SQL
        : sqlFragment`ORDER BY COUNT(*) FILTER (WHERE w.state = 'RELEASED') DESC, 1 ASC LIMIT ${grouping.limit}`;
    return this.withTimeout((tx) =>
      tx.query(
        tx.raw.sql`
        SELECT ${groupSelect} AS group_key,
          COUNT(*) FILTER (WHERE w.state = 'FINALIZED')::int AS finalized,
          COUNT(*) FILTER (WHERE w.state = 'RELEASED')::int AS released,
          COUNT(*) FILTER (WHERE w.state = 'RESERVED')::int AS in_flight,
          COUNT(*) FILTER (WHERE w.state = 'RESERVED'
            AND w.created_at < ${OBS_STALE_RESERVED_SQL})::int AS stale_reserved,
          AVG(d.ms) FILTER (WHERE ${OBS_SETTLED_SQL}) AS avg_ms,
          percentile_cont(0.5) WITHIN GROUP (ORDER BY d.ms) FILTER (WHERE ${OBS_SETTLED_SQL}) AS p50_ms,
          percentile_cont(0.95) WITHIN GROUP (ORDER BY d.ms) FILTER (WHERE ${OBS_SETTLED_SQL}) AS p95_ms
        FROM ${OBS_FROM_SQL}
        CROSS JOIN LATERAL (
          SELECT (EXTRACT(EPOCH FROM (w.finalized_at - w.created_at)) * 1000)::double precision AS ms
        ) d
        WHERE ${where}
        ${groupBy}
        ${order}`
          .returnsRow(OBS_HEALTH_ROW)
          .build(),
      ),
    );
  }

  async providerOptions(scope: ObservabilityScope): Promise<ExplorerOptionRow[]> {
    return this.withTimeout((tx) =>
      tx.query(
        tx.raw.sql`
      SELECT k.provider_key AS value FROM ${OBS_FROM_SQL} WHERE ${this.where(scope)}
      GROUP BY k.provider_key ORDER BY COUNT(*) DESC LIMIT ${OBS_FILTER_OPTIONS_LIMIT}`
          .returnsRow({ value: 'pg/text@1' })
          .build(),
      ),
    );
  }

  async modelOptions(scope: ObservabilityScope): Promise<ExplorerOptionRow[]> {
    return this.withTimeout((tx) =>
      tx.query(
        tx.raw.sql`
      SELECT w.model AS value FROM ${OBS_FROM_SQL} WHERE ${this.where(scope)}
      GROUP BY w.model ORDER BY COUNT(*) DESC LIMIT ${OBS_FILTER_OPTIONS_LIMIT}`
          .returnsRow({ value: 'pg/text@1' })
          .build(),
      ),
    );
  }

  async workflowOptions(scope: ObservabilityScope): Promise<ExplorerOptionRow[]> {
    return this.withTimeout((tx) =>
      tx.query(
        tx.raw.sql`
      SELECT k.workflow_key AS value FROM ${OBS_FROM_SQL} WHERE ${this.where(scope)}
      GROUP BY k.workflow_key ORDER BY COUNT(*) DESC LIMIT ${OBS_FILTER_OPTIONS_LIMIT}`
          .returnsRow({ value: 'pg/text@1' })
          .build(),
      ),
    );
  }

  async planOptions(): Promise<ObservabilityPlanOptionRow[]> {
    return this.prisma.orm.public.Plan.select('id', 'name')
      .orderBy((plan) => plan.displayOrder.asc())
      .limit(OBS_PLAN_OPTIONS_LIMIT)
      .all();
  }

  private async withTimeout<T>(run: (tx: PrismaSession) => PromiseLike<T>): Promise<T> {
    return this.prisma.transaction(
      async (tx) => {
        await tx.execute(
          tx.raw.sql`SET LOCAL statement_timeout = ${OBS_STATEMENT_TIMEOUT_SQL}`
            .affectedCount()
            .build(),
        );
        return run(tx);
      },
      { timeout: OBS_TRANSACTION_TIMEOUT_MS },
    );
  }

  private likePattern(search: string): string {
    return `%${search.replace(LIKE_ESCAPE_PATTERN, '\\$&')}%`;
  }

  private entitySearch(entity: ObservabilityEntity, search: string | null): SqlFragment | null {
    if (search === null) {
      return null;
    }
    const pattern = this.likePattern(search);
    switch (entity) {
      case ObservabilityEntity.USER:
        return sqlFragment`(u.email ILIKE ${pattern} OR u.username ILIKE ${pattern} OR w.user_id = ${search})`;
      case ObservabilityEntity.PROVIDER:
        return sqlFragment`(w.provider ILIKE ${pattern} OR k.provider_key ILIKE ${pattern})`;
      case ObservabilityEntity.MODEL:
        return sqlFragment`(w.model ILIKE ${pattern} OR w.provider ILIKE ${pattern})`;
      case ObservabilityEntity.PLAN:
        return sqlFragment`(pl.name ILIKE ${pattern} OR pl.slug ILIKE ${pattern})`;
      case ObservabilityEntity.WORKFLOW:
        return sqlFragment`k.workflow_key ILIKE ${pattern}`;
    }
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

  /** `W`, or `W_all` (no state predicate) when `includeReleased` is set for the health queries. */
  private where(
    scope: ObservabilityScope,
    extra: SqlFragment | null = null,
    includeReleased = false,
  ): SqlFragment {
    const parts: SqlFragment[] = [
      sqlFragment`w.created_at >= ${sqlTimestamp(scope.from)} AND w.created_at < ${sqlTimestamp(scope.to)}`,
    ];
    if (!includeReleased) {
      parts.push(sqlFragment`w.state <> 'RELEASED'`);
    }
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
    if (scope.plan !== null) {
      parts.push(
        scope.plan === OBS_NO_PLAN_KEY
          ? sqlFragment`${OBS_PLAN_ID_SQL} IS NULL`
          : sqlFragment`${OBS_PLAN_ID_SQL} = ${scope.plan}`,
      );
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
