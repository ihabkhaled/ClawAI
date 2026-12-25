import { Injectable } from '@nestjs/common';

import { HighlightJobStatus, Prisma } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HIGHLIGHT_PLATFORM_CHARGE_KEY_PREFIX } from '../../contracts/constants/highlight-platform-charge.constants';
import {
  HIGHLIGHT_COST_CHARGE_KIND_PAID,
  HIGHLIGHT_COST_FINISHED_STATUSES,
} from '../constants/highlight-cost-record.constants';
import type { HighlightCostRecordSkip } from '../enums/highlight-cost-record-skip.enum';
import type {
  HighlightCostCreditFacts,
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
    const finished = Prisma.join([...HIGHLIGHT_COST_FINISHED_STATUSES]);
    const claimed = await this.prisma.$queryRaw<{ id: string }[]>`
      WITH due AS (
        SELECT c.id FROM highlight_provider_costs c
        LEFT JOIN highlight_jobs j ON j.id = c.job_id
        LEFT JOIN highlight_tombstones t ON t.job_id = c.job_id
        WHERE c.platform_record_due
          AND c.created_at <= timezone('utc', now()) - make_interval(secs => ${claim.settleSeconds})
          AND (c.platform_record_claimed_until IS NULL
               OR c.platform_record_claimed_until <= timezone('utc', now()))
          AND (j.status::text IN (${finished})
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
    return claimed.length === 0 ? [] : this.facts(claimed.map((row) => row.id));
  }

  /**
   * How much of one cost the job's credit debits paid: plan fees and every charged platform step
   * (`hlx:`). A picked-model charge is not one (it pays no cost row, and may have taken nothing). Decided once, one
   * row of a job at a time, and kept, so replicas never give the same credit away twice.
   */
  coverByCredit(row: HighlightCostRecordRow): Promise<bigint> {
    const platform = `${HIGHLIGHT_PLATFORM_CHARGE_KEY_PREFIX}:%`;
    const kinds = Prisma.join(
      Object.entries(HIGHLIGHT_COST_CHARGE_KIND_PAID)
        .filter(([, paid]) => paid)
        .map(([kind]) => kind),
    );
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`highlight-cost:${row.jobId}`}, 0))`;
      const [facts] = await tx.$queryRaw<HighlightCostCreditFacts[]>`
        SELECT c.platform_credit_covered_micro_usd AS "kept",
               (SELECT COALESCE(sum(u.micro_usd), 0)::bigint FROM highlight_usage_charges u
                 WHERE u.job_id = c.job_id
                   AND (u.kind::text IN (${kinds}) OR u.idempotency_key LIKE ${platform})) AS "paid",
               (SELECT COALESCE(sum(o.platform_credit_covered_micro_usd), 0)::bigint
                  FROM highlight_provider_costs o WHERE o.job_id = c.job_id) AS "used"
        FROM highlight_provider_costs c WHERE c.id = ${row.id}`;
      if (facts === undefined) return 0n;
      if (facts.kept !== null) return facts.kept;
      const covered = highlightCostCovered(row.costMicroUsd ?? 0n, facts);
      await tx.highlightProviderCost.update({
        where: { id: row.id },
        data: { platformCreditCoveredMicroUsd: covered },
      });
      return covered;
    });
  }

  async markRecorded(id: string): Promise<void> {
    await this.prisma.$executeRaw`
      UPDATE highlight_provider_costs
      SET platform_record_due = false, platform_recorded_at = timezone('utc', now()),
          platform_record_claimed_until = NULL
      WHERE id = ${id}`;
  }

  /** Never sent, or refused for good: kept as it is, with the code, and not looked at again. */
  async markSkipped(id: string, skip: HighlightCostRecordSkip | string): Promise<void> {
    await this.prisma.highlightProviderCost.updateMany({
      where: { id },
      data: {
        platformRecordDue: false,
        platformRecordSkip: skip,
        platformRecordClaimedUntil: null,
      },
    });
  }

  private facts(ids: readonly string[]): Promise<HighlightCostRecordRow[]> {
    return this.prisma.$queryRaw<HighlightCostRecordRow[]>`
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
      WHERE c.id IN (${Prisma.join([...ids])})
      ORDER BY c.created_at, c.id`;
  }
}
