import { Injectable } from '@nestjs/common';
import { type AdminUsageBucketGrain } from '@claw/shared-types';
import { and } from '@prisma/orm-postgres/orm-client';

import {
  ADMIN_USAGE_MAX_LIMIT,
  USAGE_CREDIT_ROW,
  USAGE_SUMS_ROW,
  USAGE_SUMS_SQL,
} from '../constants/admin-usage-analytics.constants';
import { NULLABLE_TEXT_COLUMN } from '../constants/admin-usage-explorer.constants';
import { EMPTY_SQL } from '../constants/sql-fragment.constants';
import { type SqlFragment } from '../types/sql-fragment.types';
import { sqlFragment } from '../utilities/sql-fragment.utility';
import { sqlTimestamp } from '../../../common/utilities/sql-param.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  type UsageBucketRow,
  type UsageClientRow,
  type UsageCreditRow,
  type UsageModelRow,
  type UsageQueryScope,
  type UsageSumsRow,
  type UsageToolRow,
  type UsageUserRow,
  type UsageWorkflowRow,
} from '../types/admin-usage-analytics.types';

/**
 * Read-only aggregates over the weighted-usage and feature-usage ledgers.
 *
 * Every query is bounded three ways: a half-open `created_at` window the
 * caller already capped at 90 days, a fixed `LIMIT` on every GROUP BY, and a
 * parameterised user filter. RELEASED rows (refunded holds) are excluded, the
 * same rule the quota meter and the attribution view use. Nothing here writes.
 */
@Injectable()
export class AdminUsageAnalyticsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async totals(scope: UsageQueryScope): Promise<UsageSumsRow | undefined> {
    const rows = await this.prisma.query(
      this.prisma.raw.sql`
      SELECT ${USAGE_SUMS_SQL} FROM weighted_usage_records WHERE ${this.where(scope)}`
        .returnsRow(USAGE_SUMS_ROW)
        .build(),
    );
    return rows[0];
  }

  /** Credit-connector use over the WHOLE window, so a truncated model list cannot undercount it. */
  async creditSums(scope: UsageQueryScope): Promise<UsageCreditRow | undefined> {
    const rows = await this.prisma.query(
      this.prisma.raw.sql`
      SELECT
        COUNT(*) FILTER (WHERE is_payg)::int AS credit_requests,
        COUNT(*) FILTER (WHERE is_free_allowance)::int AS free_requests,
        COALESCE(SUM(credit_grant_micro_usd + credit_purchased_micro_usd), 0)::text AS wallet_micro_usd
      FROM weighted_usage_records WHERE ${this.where(scope)}`
        .returnsRow(USAGE_CREDIT_ROW)
        .build(),
    );
    return rows[0];
  }

  async activeUsers(scope: UsageQueryScope): Promise<number> {
    const rows = await this.prisma.query(
      this.prisma.raw.sql`
      SELECT COUNT(DISTINCT user_id)::int AS active_users
      FROM weighted_usage_records WHERE ${this.where(scope)}`
        .returnsRow({ active_users: 'pg/int4@1' })
        .build(),
    );
    return rows[0]?.active_users ?? 0;
  }

  /** One page of provider/model lines; callers ask for `limit + 1` to detect truncation. */
  async byModel(scope: UsageQueryScope, limit: number): Promise<UsageModelRow[]> {
    return this.prisma.query(
      this.prisma.raw.sql`
      SELECT provider, model, ${USAGE_SUMS_SQL},
        COUNT(*) FILTER (WHERE is_payg)::int AS credit_requests,
        COUNT(*) FILTER (WHERE is_free_allowance)::int AS free_requests,
        COALESCE(SUM(credit_grant_micro_usd + credit_purchased_micro_usd), 0)::text AS wallet_micro_usd
      FROM weighted_usage_records WHERE ${this.where(scope)}
      GROUP BY provider, model
      ORDER BY SUM(COALESCE(actual_cost_micro_usd, estimated_cost_micro_usd)) DESC, COUNT(*) DESC
      LIMIT ${limit}`
        .returnsRow({
          provider: 'pg/text@1',
          model: 'pg/text@1',
          ...USAGE_SUMS_ROW,
          ...USAGE_CREDIT_ROW,
        })
        .build(),
    );
  }

  async byUser(scope: UsageQueryScope, limit: number): Promise<UsageUserRow[]> {
    return this.prisma.query(
      this.prisma.raw.sql`
      SELECT user_id, ${USAGE_SUMS_SQL}
      FROM weighted_usage_records WHERE ${this.where(scope)}
      GROUP BY user_id
      ORDER BY SUM(COALESCE(actual_cost_micro_usd, estimated_cost_micro_usd)) DESC, COUNT(*) DESC
      LIMIT ${limit}`
        .returnsRow({ user_id: 'pg/text@1', ...USAGE_SUMS_ROW })
        .build(),
    );
  }

  async byWorkflow(scope: UsageQueryScope, limit: number): Promise<UsageWorkflowRow[]> {
    return this.prisma.query(
      this.prisma.raw.sql`
      SELECT workflow, COUNT(*)::int AS requests
      FROM weighted_usage_records WHERE ${this.where(scope)}
      GROUP BY workflow ORDER BY COUNT(*) DESC LIMIT ${limit}`
        .returnsRow({ workflow: NULLABLE_TEXT_COLUMN, requests: 'pg/int4@1' })
        .build(),
    );
  }

  /** One line per client (at most five: four apps and rows with none). */
  async byClient(scope: UsageQueryScope): Promise<UsageClientRow[]> {
    return this.prisma.query(
      this.prisma.raw.sql`
      SELECT client_kind::text AS client_kind, ${USAGE_SUMS_SQL}
      FROM weighted_usage_records WHERE ${this.where(scope)}
      GROUP BY client_kind ORDER BY COUNT(*) DESC LIMIT ${ADMIN_USAGE_MAX_LIMIT}`
        .returnsRow({ client_kind: NULLABLE_TEXT_COLUMN, ...USAGE_SUMS_ROW })
        .build(),
    );
  }

  /** Buckets are bounded by the range cap: at most 168 hourly or 90 daily rows. */
  async series(scope: UsageQueryScope, grain: AdminUsageBucketGrain): Promise<UsageBucketRow[]> {
    const trunc = grain === 'HOUR' ? sqlFragment`'hour'` : sqlFragment`'day'`;
    return this.prisma.query(
      this.prisma.raw.sql`
      SELECT date_trunc(${trunc}, created_at AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' AS bucket_start, ${USAGE_SUMS_SQL}
      FROM weighted_usage_records WHERE ${this.where(scope)}
      GROUP BY 1 ORDER BY 1 ASC`
        .returnsRow({ bucket_start: 'pg/timestamp-date@1', ...USAGE_SUMS_ROW })
        .build(),
    );
  }

  /** Gated tools delivered in the window. Counted at consumption, not reservation. */
  async tools(scope: UsageQueryScope, limit: number): Promise<UsageToolRow[]> {
    const used = this.prisma.orm.public.FeatureUsageRecord.where({ state: 'CONSUMED' })
      .where((record) => and(record.consumedAt.gte(scope.from), record.consumedAt.lt(scope.to)))
      .with((query) => (scope.userId === null ? query : query.where({ userId: scope.userId })));
    const rows = await used.groupBy('feature').aggregate((agg) => ({ total: agg.count() }));
    // A grouped query cannot be ordered by its count; there is at most one row per feature.
    return [...rows]
      .sort((left, right) => right.total - left.total)
      .slice(0, limit)
      .map((row) => ({ feature: row.feature, count: row.total }));
  }

  async emailsFor(userIds: string[]): Promise<Map<string, string>> {
    if (userIds.length === 0) {
      return new Map();
    }
    const users = await this.prisma.orm.public.User.where((user) => user.id.in(userIds))
      .select('id', 'email')
      .all();
    return new Map(users.map((user) => [user.id, user.email]));
  }

  private where(scope: UsageQueryScope): SqlFragment {
    const user = scope.userId === null ? EMPTY_SQL : sqlFragment`AND user_id = ${scope.userId}`;
    return sqlFragment`created_at >= ${sqlTimestamp(scope.from)} AND created_at < ${sqlTimestamp(scope.to)}
      AND state <> 'RELEASED' ${user}`;
  }
}
