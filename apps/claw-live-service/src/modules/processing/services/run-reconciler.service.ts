import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

import { AppConfig } from '../../../app/config/app.config';
import { LiveRunFailureCode } from '../../../common/enums/live-run-failure-code.enum';
import { currentRoleRunsLiveLoops } from '../../../common/utilities/live-role.utility';
import { RECONCILE_INTERVAL_MS, VIEWERLESS_RUN_GRACE_MS } from '../constants/processing.constants';
import { RunLifecycleManager } from '../managers/run-lifecycle.manager';
import { ProcessingRunRepository } from '../repositories/processing-run.repository';
import type { ClaimedRunRow } from '../types/processing.types';
import { liveRunFailureCodeOf } from '../utilities/run-failure.utility';
import type { RunWorker } from '../workers/run-worker';
import { RunWorkerFactory } from './run-worker-factory.service';

/**
 * Every 2 s, claims runs whose lease expired (PENDING/ACTIVE/DELAYED/STOPPING), up to
 * LIVE_WORKER_MAX_CONCURRENCY workers per replica (section 3). A crashed replica's runs
 * are taken over within one lease (15 s). On shutdown the workers stop and the leases are
 * released so another replica picks the runs up at once. Runs only for LIVE_ROLE api and all: a
 * highlight-worker never claims a Live run. Two runs that would never end are ended here: one no
 * worker can be built for (FAILED), and one no viewer session holds any more (STOPPING).
 */
@Injectable()
export class RunReconcilerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RunReconcilerService.name);
  private readonly owner = `${hostname()}:${String(process.pid)}:${randomUUID().slice(0, 8)}`;
  private readonly workers = new Map<string, RunWorker>();
  private timer: NodeJS.Timeout | undefined;
  private ticking = false;

  constructor(
    private readonly runs: ProcessingRunRepository,
    private readonly factory: RunWorkerFactory,
    private readonly lifecycle: RunLifecycleManager,
  ) {}

  onModuleInit(): void {
    if (!currentRoleRunsLiveLoops()) {
      this.logger.log(
        'The Live run reconciler is off: this LIVE_ROLE does not run Live background work',
      );
      return;
    }
    this.timer = setInterval(() => void this.tick(), RECONCILE_INTERVAL_MS);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    for (const worker of this.workers.values()) worker.stop();
    await this.runs.releaseLeases(this.owner).catch(() => {});
  }

  get activeWorkers(): number {
    return this.workers.size;
  }

  /** One reconcile pass; overlapping passes are skipped. */
  async tick(): Promise<void> {
    if (this.ticking) return;
    this.ticking = true;
    try {
      const limit = AppConfig.get().LIVE_WORKER_MAX_CONCURRENCY;
      while (this.workers.size < limit) {
        const claim = await this.runs.claimNext(this.owner);
        if (!claim) break;
        const worker = await this.build(claim);
        if (!worker) continue;
        this.workers.set(claim.id, worker);
        void worker.run().finally(() => this.workers.delete(claim.id));
      }
      await this.stopViewerlessRuns();
    } catch {
      this.logger.warn('live run reconcile pass failed');
    } finally {
      this.ticking = false;
    }
  }

  /**
   * A create that failed after the run was attached, or a last viewer whose leave was not recorded,
   * leaves a run nobody watches: it would analyse for ever and hold a worker slot.
   */
  private async stopViewerlessRuns(): Promise<void> {
    try {
      await this.runs.stopViewerless(new Date(Date.now() - VIEWERLESS_RUN_GRACE_MS));
    } catch {
      this.logger.warn('live viewerless run check failed');
    }
  }

  /**
   * The claim's worker, or null after the run was ended because none can be built. When even the end
   * cannot be written, the lease expires and the run is claimed (and ended) again.
   */
  private async build(claim: ClaimedRunRow): Promise<RunWorker | null> {
    let code = LiveRunFailureCode.FAILED;
    try {
      const worker = await this.factory.create(claim);
      if (worker) return worker;
    } catch (error: unknown) {
      code = liveRunFailureCodeOf(error) ?? LiveRunFailureCode.FAILED;
    }
    // Ids and the reason code only: an error message may name a source URL.
    this.logger.warn(`run ${claim.id}: no worker can be built (${code})`);
    try {
      await this.lifecycle.abandon(claim, code);
    } catch {
      this.logger.warn(`run ${claim.id}: not ended, it is claimed again when its lease expires`);
    }
    return null;
  }
}
