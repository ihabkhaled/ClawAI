import { requireRow } from '@claw/shared-utilities';
import { param } from '@prisma/orm-postgres/runtime';
import { Injectable } from '@nestjs/common';

import { HighlightJobStatus } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';
import { HIGHLIGHT_PLATFORM_CHARGE_KEY_PREFIX } from '../../contracts/constants/highlight-platform-charge.constants';
import {
  HIGHLIGHT_COST_CHARGE_KIND_PAID,
  HIGHLIGHT_COST_FINISHED_STATUSES,
} from '../constants/highlight-cost-record.constants';
import type { HighlightCostRecordSkip } from '../enums/highlight-cost-record-skip.enum';
import type {
  HighlightCostRecordClaim,
  HighlightCostRecordRow,
} from '../types/highlight-cost-record.types';
import { highlightCostCovered } from '../utilities/highlight-cost-record.utility';

/**
 * The claim and marks of `highlight_provider_costs` for the plan limit. Every time is the database's
 * own UTC clock, so replicas never disagree about a lease.
 */
@Injectable()
export class HighlightCostRecordRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Claims up to `take` settled rows of finished (or deleted) jobs, oldest first. A paused job's rows
   * of an ended month are taken too: auth accepts only this month and the previous one, so waiting for
   * the job could lose them. `SKIP LOCKED` plus the lease column: two replicas never hold the same row.
   */
  async claim(claim: HighlightCostRecordClaim): Promise<HighlightCostRecordRow[]> {
    const finished = param([...HIGHLIGHT_COST_FINISHED_STATUSES], { codecId: 'pg/text@1' });
    const statement = this.prisma.raw.sql`
      WITH due AS (
        SELECT c.id FROM highlight_provider_costs c
        LEFT JOIN highlight_jobs j ON j.id = c.job_id
        LEFT JOIN highlight_tombstones t ON t.job_id = c.job_id
        WHERE c.platform_record_due
          AND c.created_at <= timezone('utc', now()) - make_interval(secs => ${claim.settleSeconds})
          AND (c.platform_record_claimed_until IS NULL
               OR c.platform_record_claimed_until <= timezone('utc', now()))
          AND (j.status::text = ANY(${finished}::text[])
               OR (j.id IS NULL AND t.job_id IS NOT NULL)
               OR (j.status::text = ${HighlightJobStatus.PAUSED_CREDITS}
                   AND c.created_at < date_trunc('month', timezone('utc', now()))))
        ORDER BY c.created_at, c.id
        LIMIT ${claim.take}
        FOR UPDATE OF c SKIP LOCKED
      )
      UPDATE highlight_provider_costs c
      SET platform_record_claimed_until = timezone('utc', now()) + make_interval(secs => ${claim.retrySeconds})
      FROM due WHERE c.id = due.id
      RETURNING c.id`;
    const claimed = await this.prisma.query(statement.returnsRow({ id: 'pg/text@1' }).build());
    return claimed.length === 0 ? [] : this.facts(claimed.map((row) => row.id));
  }

  /**
   * How much of one cost the job's credit debits paid: plan fees and every charged platform step
   * (`hlx:`). A picked-model charge is not one (it pays no cost row, and may have taken nothing). Decided once, one
   * row of a job at a time, and kept, so replicas never give the same credit away twice.
   */
  coverByCredit(row: HighlightCostRecordRow): Promise<bigint> {
    const platform = `${HIGHLIGHT_PLATFORM_CHARGE_KEY_PREFIX}:%`;
    const kinds = param(
      Object.entries(HIGHLIGHT_COST_CHARGE_KIND_PAID)
        .filter(([, paid]) => paid)
        .map(([kind]) => kind),
      { codecId: 'pg/text@1' },
    );
    return this.prisma.transaction(async (tx) => {
      const jobLock = `highlight-cost:${row.jobId}`;
      await tx.execute(
        tx.raw.sql`SELECT pg_advisory_xact_lock(hashtextextended(${jobLock}, 0))`
          .affectedCount()
          .build(),
      );
      const [facts] = await tx.query(
        tx.raw.sql`
        SELECT c.platform_credit_covered_micro_usd AS "kept",
               (SELECT COALESCE(sum(u.micro_usd), 0)::bigint FROM highlight_usage_charges u
                 WHERE u.job_id = c.job_id
                   AND (u.kind::text = ANY(${kinds}::text[]) OR u.idempotency_key LIKE ${platform})) AS "paid",
               (SELECT COALESCE(sum(o.platform_credit_covered_micro_usd), 0)::bigint
                  FROM highlight_provider_costs o WHERE o.job_id = c.job_id) AS "used"
        FROM highlight_provider_costs c WHERE c.id = ${row.id}`
          .returnsRow({
            kept: { codecId: 'pg/int8@1', nullable: true },
            paid: 'pg/int8@1',
            used: 'pg/int8@1',
          })
          .build(),
      );
      if (facts === undefined) return 0n;
      if (facts.kept !== null) return facts.kept;
      const covered = highlightCostCovered(row.costMicroUsd ?? 0n, facts);
      requireRow(
        await tx.orm.public.HighlightProviderCost.where({ id: row.id }).updateFirst({
          platformCreditCoveredMicroUsd: covered,
        }),
        'HighlightProviderCost',
      );
      return covered;
    });
  }

  async markRecorded(id: string): Promise<void> {
    await this.prisma.execute(
      this.prisma.raw.sql`
      UPDATE highlight_provider_costs
      SET platform_record_due = false, platform_recorded_at = timezone('utc', now()),
          platform_record_claimed_until = NULL
      WHERE id = ${id}`
        .affectedCount()
        .build(),
    );
  }

  /** Never sent, or refused for good: kept as it is, with the code, and not looked at again. */
  async markSkipped(id: string, skip: HighlightCostRecordSkip | string): Promise<void> {
    await this.prisma.orm.public.HighlightProviderCost.where({ id }).updateAndCount({
      platformRecordDue: false,
      platformRecordSkip: skip,
      platformRecordClaimedUntil: null,
    });
  }

  private async facts(ids: readonly string[]): Promise<HighlightCostRecordRow[]> {
    const statement = this.prisma.raw.sql`
      SELECT c.id,
             c.idempotency_key AS "idempotencyKey",
             c.job_id AS "jobId",
             c.provider,
             c.model,
             c.cost_micro_usd AS "costMicroUsd",
             c.succeeded,
             c.estimated,
             c.latency_ms AS "latencyMs",
             c.absorbed_user_id AS "absorbedUserId",
             c.unusable_reply AS "unusableReply",
             c.created_at AS "createdAt",
             COALESCE(j.user_id, t.user_id) AS "userId",
             j.status::text AS "jobStatus",
             CASE WHEN j.id IS NULL THEN t.failure_code ELSE j.failure_code END AS "failureCode"
      FROM highlight_provider_costs c
      LEFT JOIN highlight_jobs j ON j.id = c.job_id
      LEFT JOIN highlight_tombstones t ON t.job_id = c.job_id
      WHERE c.id = ANY(${param([...ids], { codecId: 'pg/text@1' })}::text[])
      ORDER BY c.created_at, c.id`;
    const optionalText = { codecId: 'pg/text@1', nullable: true } as const;
    const rows = await this.prisma.query(
      statement
        .returnsRow({
          id: 'pg/text@1',
          idempotencyKey: 'pg/text@1',
          jobId: 'pg/text@1',
          provider: 'pg/text@1',
          model: optionalText,
          costMicroUsd: { codecId: 'pg/int8@1', nullable: true },
          succeeded: 'pg/bool@1',
          estimated: 'pg/bool@1',
          latencyMs: { codecId: 'pg/int4@1', nullable: true },
          absorbedUserId: optionalText,
          unusableReply: 'pg/bool@1',
          createdAt: 'pg/timestamp-date@1',
          userId: optionalText,
          jobStatus: optionalText,
          failureCode: optionalText,
        })
        .build(),
    );
    return rows.map((row) => ({
      ...row,
      jobStatus: row.jobStatus === null ? null : toEnumMember(HighlightJobStatus, row.jobStatus),
    }));
  }
}
