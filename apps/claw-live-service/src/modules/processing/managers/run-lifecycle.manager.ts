import { requireRow } from '@claw/shared-utilities';
import { Injectable, Logger } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern, type LiveRunEndedPayload } from '@claw/shared-types';

import { LiveRunEndReason } from '../../../common/enums/live-run-end-reason.enum';
import { LiveRunFailureCode } from '../../../common/enums/live-run-failure-code.enum';
import { LiveStatusCode } from '../../../common/enums/live-status-code.enum';
import { LiveStreamEventType } from '../../../common/enums/live-stream-event-type.enum';
import { LiveRunStatus } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { LiveFailedRunRefundManager } from '../../billing/managers/live-failed-run-refund.manager';
import type { LiveStreamEvent } from '../../realtime/types/live-stream-event.types';
import { FencedRunWriter } from '../services/fenced-run-writer.service';
import { RunEventEmitter } from '../services/run-event-emitter.service';
import type { ClaimedRunRow, RunEndContext, WorkerContext } from '../types/processing.types';

/**
 * Run status transitions a worker makes (fenced) and the `live.run_ended` announcement:
 * ids, timings and totals only — never transcript, summary or stream URL.
 */
@Injectable()
export class RunLifecycleManager {
  private readonly logger = new Logger(RunLifecycleManager.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly writer: FencedRunWriter,
    private readonly events: RunEventEmitter,
    private readonly rabbit: RabbitMQService,
    private readonly refunds: LiveFailedRunRefundManager,
  ) {}

  /** PENDING → ACTIVE on first claim (a resumed ACTIVE/DELAYED run keeps its status). */
  async activate(context: WorkerContext): Promise<void> {
    await this.writer.commit(context.lease, async (tx) => {
      await tx.orm.public.LiveProcessingRun.where({
        id: context.lease.runId,
        status: LiveRunStatus.PENDING,
      }).updateAndCount({ status: LiveRunStatus.ACTIVE });
    });
  }

  async setStatus(
    context: WorkerContext,
    status: LiveRunStatus,
    code: LiveStatusCode,
  ): Promise<void> {
    await this.writer.commit(context.lease, async (tx) => {
      requireRow(
        await tx.orm.public.LiveProcessingRun.where({ id: context.lease.runId }).updateFirst({
          status,
        }),
        'LiveProcessingRun',
      );
    });
    await this.events.emit([this.statusEvent(context, code)]);
  }

  /**
   * Ends a claimed run that never got a worker: FAILED with `failureCode`, or STOPPED when it was
   * already stopping. Reads the run itself (fenced), because building the worker is what failed.
   * A run that vanished or moved to another claim is left alone (LeaseLostError, or no row).
   */
  async abandon(claim: ClaimedRunRow, failureCode: LiveRunFailureCode): Promise<void> {
    const lease = { runId: claim.id, generation: claim.generation };
    const run = await this.writer.commit(lease, (tx) =>
      tx.orm.public.LiveProcessingRun.where({ id: claim.id })
        .select('status', 'streamId', 'startedAt', 'processedMediaSeconds')
        .first(),
    );
    if (!run) return;
    const stopping = run.status === LiveRunStatus.STOPPING;
    await this.finish(
      { lease, streamId: run.streamId, startedAt: run.startedAt },
      stopping ? LiveRunStatus.STOPPED : LiveRunStatus.FAILED,
      stopping ? LiveRunEndReason.NO_VIEWERS : LiveRunEndReason.FAILED,
      run.processedMediaSeconds * 1000,
      failureCode,
    );
  }

  /**
   * Terminal transition (STOPPED/ENDED/FAILED): frees activeKey and the lease, then announces. A FAILED run stores
   * why (`failureCode`) and tells its viewers at once.
   */
  async finish(
    context: RunEndContext,
    status: LiveRunStatus,
    reason: LiveRunEndReason,
    processedMs: number,
    failureCode: LiveRunFailureCode = LiveRunFailureCode.FAILED,
  ): Promise<void> {
    const endedAt = new Date();
    await this.writer.commit(context.lease, async (tx) => {
      requireRow(
        await tx.orm.public.LiveProcessingRun.where({ id: context.lease.runId }).updateFirst({
          status,
          activeKey: null,
          endedAt,
          leaseOwner: null,
          failureCode: status === LiveRunStatus.FAILED ? failureCode : null,
        }),
        'LiveProcessingRun',
      );
    });
    // Before the viewers hear of it, so the usage they re-read already has their seconds back.
    if (status === LiveRunStatus.FAILED) await this.refundViewers(context.lease.runId);
    if (status === LiveRunStatus.ENDED)
      await this.events.emit([this.statusEvent(context, LiveStatusCode.ENDED)]);
    if (status === LiveRunStatus.FAILED) {
      await this.events.emit([this.statusEvent(context, LiveStatusCode.FAILED, { failureCode })]);
    }
    await this.announce(context, reason, endedAt, processedMs);
  }

  private async refundViewers(runId: string): Promise<void> {
    try {
      await this.refunds.refund(runId);
    } catch (error: unknown) {
      const reason = error instanceof Error ? error.message.slice(0, 160) : 'unknown';
      this.logger.error(`run ${runId} failed and its free seconds were not given back: ${reason}`);
    }
  }

  private async announce(
    context: RunEndContext,
    reason: LiveRunEndReason,
    endedAt: Date,
    processedMs: number,
  ): Promise<void> {
    try {
      const runId = context.lease.runId;
      const [cost, viewers] = await Promise.all([
        this.prisma.orm.public.LiveProviderCost.where({ runId }).aggregate((agg) => ({
          sumCostMicroUsd: agg.sumBigInt('costMicroUsd'),
        })),
        this.prisma.orm.public.LiveViewerSession.where({ runId })
          .select('userId')
          .distinct('userId')
          .all(),
      ]);
      const payload: LiveRunEndedPayload = {
        runId,
        sourceId: context.streamId,
        reason,
        startedAt: context.startedAt.toISOString(),
        endedAt: endedAt.toISOString(),
        analysedSeconds: Math.round(processedMs / 1000),
        providerCostMicroUsd: Number(cost.sumCostMicroUsd ?? 0n),
        viewerCount: viewers.length,
        timestamp: new Date().toISOString(),
      };
      await this.rabbit.publish(EventPattern.LIVE_RUN_ENDED, payload);
    } catch {
      this.logger.warn(`live.run_ended for run ${context.lease.runId} not published`);
    }
  }

  private statusEvent(
    context: RunEndContext,
    status: LiveStatusCode,
    data: Record<string, unknown> = {},
  ): LiveStreamEvent {
    return {
      type: LiveStreamEventType.STATUS,
      runId: context.lease.runId,
      startAt: Date.now(),
      status,
      data,
    };
  }
}
