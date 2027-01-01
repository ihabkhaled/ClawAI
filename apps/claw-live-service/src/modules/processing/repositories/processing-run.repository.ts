import { and } from '@prisma/orm-postgres/orm-client';
import { requireRow, withRelation } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import {
  type LiveMode,
  type LiveProcessingRun,
  LiveRunStatus,
  type LiveStream,
} from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { LIVE_OPEN_SESSION_STATES } from '../../sessions/constants/live-session.constants';
import {
  ATTACHED_SESSION_STATES,
  LIVE_RUN_STATUSES,
  RECORDED_ADVANCING_STATES,
  RUN_LEASE_SECONDS,
} from '../constants/processing.constants';
import type { ClaimedRunRow, ProviderCostInput } from '../types/processing.types';
import { recordProviderCost } from '../utilities/provider-cost.utility';

/** Unfenced run queries: attach, admission, claim. Worker writes go through FencedRunWriter. */
@Injectable()
export class ProcessingRunRepository {
  constructor(private readonly prisma: PrismaService) {}

  findStream(streamId: string): Promise<LiveStream | null> {
    return this.prisma.orm.public.LiveStream.where({ id: streamId }).first();
  }

  findByActiveKey(activeKey: string): Promise<LiveProcessingRun | null> {
    return this.prisma.orm.public.LiveProcessingRun.where({ activeKey }).first();
  }

  createRun(
    streamId: string,
    processingKey: string,
    mode: LiveMode,
    pipelineVersion: number,
  ): Promise<LiveProcessingRun> {
    return this.prisma.orm.public.LiveProcessingRun.create({
      streamId,
      processingKey,
      activeKey: processingKey,
      mode,
      pipelineVersion,
      status: LiveRunStatus.PENDING,
    });
  }

  async setCaptureSession(runId: string, sessionId: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.LiveProcessingRun.where({ id: runId }).updateFirst({
        captureSessionId: sessionId,
      }),
      'LiveProcessingRun',
    );
  }

  countAttachedViewers(runId: string): Promise<number> {
    return this.prisma.orm.public.LiveViewerSession.where({ runId })
      .where((session) => session.state.in([...ATTACHED_SESSION_STATES]))
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  /** Last viewer gone: STOPPING immediately and free the activeKey for a fresh run. */
  async markStopping(runId: string): Promise<number> {
    const result = await this.prisma.orm.public.LiveProcessingRun.where({ id: runId })
      .where((run) => run.status.in([...LIVE_RUN_STATUSES]))
      .updateAndCount({ status: LiveRunStatus.STOPPING, activeKey: null });
    return result;
  }

  countRunningRuns(): Promise<number> {
    return this.prisma.orm.public.LiveProcessingRun.where((run) =>
      run.status.in([LiveRunStatus.ACTIVE, LiveRunStatus.DELAYED]),
    )
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  /**
   * Moves every live run that no open session holds (none was ever written, or each one detached)
   * to STOPPING and frees its key. `createdBefore` spares a run whose first session is still being
   * written. One statement, so a session that appears in the meantime keeps its run.
   */
  async stopViewerless(createdBefore: Date): Promise<number> {
    const result = await this.prisma.orm.public.LiveProcessingRun.where((run) =>
      and(
        run.status.in([...LIVE_RUN_STATUSES]),
        run.createdAt.lt(createdBefore),
        run.sessions.none((session) => session.state.in([...LIVE_OPEN_SESSION_STATES])),
      ),
    ).updateAndCount({ status: LiveRunStatus.STOPPING, activeKey: null });
    return result;
  }

  /**
   * Platform spend that is real whatever happens to the run, so it is written outside the fence: a
   * worker that lost its lease was billed all the same.
   */
  async recordProviderCosts(costs: readonly ProviderCostInput[]): Promise<void> {
    for (const cost of costs) await recordProviderCost(this.prisma, cost);
  }

  async providerCostSince(since: Date): Promise<number> {
    const result = await this.prisma.orm.public.LiveProviderCost.where((cost) =>
      cost.createdAt.gte(since),
    ).aggregate((agg) => ({ sumCostMicroUsd: agg.sumBigInt('costMicroUsd') }));
    return Number(result.sumCostMicroUsd ?? 0n);
  }

  /**
   * Atomically claims one run whose lease expired (or never existed): bumps its
   * generation (the fencing token) and takes the lease. SKIP LOCKED lets replicas
   * claim concurrently without blocking each other. The work marks are cleared:
   * until the new worker delivers a result, the run's viewers are not billed.
   */
  async claimNext(owner: string): Promise<ClaimedRunRow | null> {
    const plan = this.prisma.raw.sql`
      UPDATE live_processing_runs
         SET generation = generation + 1,
             lease_owner = ${owner},
             lease_expires_at = now() + make_interval(secs => ${RUN_LEASE_SECONDS}),
             last_work_at = NULL,
             working_since = NULL,
             updated_at = now()
       WHERE id = (
         SELECT id FROM live_processing_runs
          WHERE status::text IN ('PENDING', 'ACTIVE', 'DELAYED', 'STOPPING')
            AND (lease_expires_at IS NULL OR lease_expires_at < now())
          ORDER BY created_at
          FOR UPDATE SKIP LOCKED
          LIMIT 1)
      RETURNING id, generation`
      .returnsRow({ id: 'pg/text@1', generation: 'pg/int4@1' })
      .build();
    const rows: ClaimedRunRow[] = await this.prisma.query(plan);
    return rows[0] ?? null;
  }

  /** Lets another replica take this replica's runs at once (shutdown). */
  async releaseLeases(owner: string): Promise<void> {
    await this.prisma.orm.public.LiveProcessingRun.where({ leaseOwner: owner }).updateAndCount({
      leaseExpiresAt: new Date(0),
    });
  }

  /**
   * True while a viewer of the run may be billed (ACTIVE or GRACE): a recorded video's run only
   * advances then, so a session waiting for credits never gets free transcription.
   */
  async hasBillableSession(
    runId: string,
    minAccruedMediaSeconds: number | null = null,
  ): Promise<boolean> {
    const count = (
      await this.prisma.orm.public.LiveViewerSession.where({ runId })
        .where((session) => session.state.in([...RECORDED_ADVANCING_STATES]))
        .with((query) =>
          minAccruedMediaSeconds === null
            ? query
            : query.where((session) => session.accruedMediaSeconds.gte(minAccruedMediaSeconds)),
        )
        .aggregate((agg) => ({ total: agg.count() }))
    ).total;
    return count > 0;
  }

  async findRunWithStream(
    runId: string,
  ): Promise<(LiveProcessingRun & { stream: LiveStream }) | null> {
    const run = await this.prisma.orm.public.LiveProcessingRun.where({ id: runId })
      .include('stream')
      .first();
    return run === null ? null : withRelation(run, 'stream');
  }
}
