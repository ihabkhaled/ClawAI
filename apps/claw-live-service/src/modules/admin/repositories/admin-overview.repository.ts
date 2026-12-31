import { and } from '@prisma/orm-postgres/orm-client';
import { withRelation } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { LiveRunStatus, LiveSessionState } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  LIVE_RUN_STATUSES,
  OVERVIEW_ACTIVE_RUNS_LIMIT,
  STOPPABLE_RUN_STATUSES,
} from '../constants/admin.constants';
import type { ActiveRunRow, MoneyAggregates, StageStatsRow } from '../types/admin.types';

@Injectable()
export class AdminOverviewRepository {
  constructor(private readonly prisma: PrismaService) {}

  async listActiveRuns(): Promise<ActiveRunRow[]> {
    const runs = await this.prisma.orm.public.LiveProcessingRun.where((run) =>
      run.status.in(LIVE_RUN_STATUSES),
    )
      .select('id', 'status', 'mode', 'startedAt', 'lastCommitAt', 'failureCode', 'leaseOwner')
      .include('stream', (stream) => stream.select('sourceKind', 'title'))
      .orderBy((run) => run.startedAt.asc())
      .limit(OVERVIEW_ACTIVE_RUNS_LIMIT)
      .all();
    return runs.map((run) => withRelation(run, 'stream'));
  }

  /** Non-DETACHED sessions per run. */
  async viewersByRun(runIds: string[]): Promise<Map<string, number>> {
    const groups = await this.prisma.orm.public.LiveViewerSession.where((session) =>
      and(session.runId.in(runIds), session.state.neq(LiveSessionState.DETACHED)),
    )
      .groupBy('runId')
      .aggregate((agg) => ({ viewers: agg.count() }));
    return new Map(
      groups.flatMap((group) =>
        group.runId === null ? [] : [[group.runId, group.viewers] as const],
      ),
    );
  }

  countActiveViewers(): Promise<number> {
    return this.prisma.orm.public.LiveViewerSession.where((session) =>
      session.state.neq(LiveSessionState.DETACHED),
    )
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  countFailedSince(since: Date): Promise<number> {
    return this.prisma.orm.public.LiveProcessingRun.where({ status: LiveRunStatus.FAILED })
      .where((run) => run.updatedAt.gte(since))
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  countDelayed(): Promise<number> {
    return this.prisma.orm.public.LiveProcessingRun.where({ status: LiveRunStatus.DELAYED })
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  countUncertainSince(since: Date): Promise<number> {
    return this.prisma.orm.public.LiveTranscriptSegment.where({ uncertain: true })
      .where((segment) => segment.processedAt.gte(since))
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  /** Per-stage call count, failures and latency percentiles over the window. */
  async stageStats(since: Date): Promise<StageStatsRow[]> {
    const plan = this.prisma.raw.sql`
      SELECT stage::text AS stage,
             COUNT(*)::int AS calls,
             COUNT(*) FILTER (WHERE NOT succeeded)::int AS failed,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY latency_ms)::float8 AS p50,
             percentile_cont(0.95) WITHIN GROUP (ORDER BY latency_ms)::float8 AS p95
      FROM live_provider_costs
      WHERE created_at >= ${since.toISOString()}::timestamp
      GROUP BY stage
    `
      .returnsRow({
        stage: 'pg/text@1',
        calls: 'pg/int4@1',
        failed: 'pg/int4@1',
        p50: 'pg/float8@1',
        p95: 'pg/float8@1',
      })
      .build();
    const rows = await this.prisma.query(plan);
    return rows.map((row) => ({
      stage: row.stage,
      calls: Number(row.calls),
      failed: Number(row.failed),
      p50: row.p50,
      p95: row.p95,
    }));
  }

  /** Cost, revenue, seconds and stream hours over the window, plus provider cost since `today`. */
  async moneyAggregates(since: Date, today: Date): Promise<MoneyAggregates> {
    const from = since.toISOString();
    const plan = this.prisma.raw.sql`
      SELECT
        (SELECT COALESCE(SUM(cost_micro_usd), 0)::bigint FROM live_provider_costs
          WHERE created_at >= ${from}::timestamp) AS provider_cost,
        (SELECT COALESCE(SUM(cost_micro_usd), 0)::bigint FROM live_provider_costs
          WHERE created_at >= ${today.toISOString()}::timestamp) AS today_cost,
        (SELECT COALESCE(SUM(micro_usd), 0)::bigint FROM live_usage_charges
          WHERE created_at >= ${from}::timestamp AND kind IN ('PAID', 'VISION', 'ENHANCEMENT')) AS revenue,
        (SELECT COALESCE(SUM(seconds), 0)::bigint FROM live_usage_charges
          WHERE created_at >= ${from}::timestamp AND kind = 'FREE') AS free_seconds,
        (SELECT COALESCE(SUM(seconds), 0)::bigint FROM live_usage_charges
          WHERE created_at >= ${from}::timestamp AND kind = 'PAID') AS paid_seconds,
        (SELECT COALESCE(SUM(seconds), 0)::bigint FROM live_usage_charges
          WHERE created_at >= ${from}::timestamp AND kind = 'GRACE') AS grace_seconds,
        (SELECT COALESCE(SUM(EXTRACT(EPOCH FROM (
            COALESCE(ended_at, now() AT TIME ZONE 'UTC') - GREATEST(started_at, ${from}::timestamp)
          ))), 0) / 3600.0
          FROM live_processing_runs
          WHERE started_at <= (now() AT TIME ZONE 'UTC') AND COALESCE(ended_at, now() AT TIME ZONE 'UTC') >= ${from}::timestamp)::float8
          AS stream_hours
    `
      .returnsRow({
        provider_cost: 'pg/int8@1',
        today_cost: 'pg/int8@1',
        revenue: 'pg/int8@1',
        free_seconds: 'pg/int8@1',
        paid_seconds: 'pg/int8@1',
        grace_seconds: 'pg/int8@1',
        stream_hours: 'pg/float8@1',
      })
      .build();
    const [row] = await this.prisma.query(plan);
    return {
      providerCostMicroUsd: Number(row?.provider_cost ?? 0),
      todayCostMicroUsd: Number(row?.today_cost ?? 0),
      revenueMicroUsd: Number(row?.revenue ?? 0),
      freeSeconds: Number(row?.free_seconds ?? 0),
      paidSeconds: Number(row?.paid_seconds ?? 0),
      graceSeconds: Number(row?.grace_seconds ?? 0),
      streamHours: Number(row?.stream_hours ?? 0),
    };
  }

  findRun(runId: string): Promise<{ id: string; status: LiveRunStatus } | null> {
    return this.prisma.orm.public.LiveProcessingRun.where({ id: runId })
      .select('id', 'status')
      .first();
  }

  /** Emergency stop: STOPPING and out of the active-key slot, only from a still-running status. */
  async stopRun(runId: string): Promise<number> {
    const result = await this.prisma.orm.public.LiveProcessingRun.where({ id: runId })
      .where((run) => run.status.in(STOPPABLE_RUN_STATUSES))
      .updateAndCount({ status: LiveRunStatus.STOPPING, activeKey: null });
    return result;
  }
}
