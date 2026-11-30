import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';

import { currentRoleRunsHighlightEngine } from '../../../../common/utilities/live-role.utility';
import { HighlightEngineState } from '../../contracts/enums/highlight-engine-state.enum';
import {
  HIGHLIGHT_CLEANUP_CLAIM_STATUSES,
  HIGHLIGHT_CLEANUP_SLOTS,
  HIGHLIGHT_ENGINE_TIMINGS,
  HIGHLIGHT_WORK_CLAIM_STATUSES,
} from '../constants/highlight-engine-runtime.constants';
import { HighlightAbortReason } from '../enums/highlight-abort-reason.enum';
import { HighlightJobLifecycleManager } from '../managers/highlight-job-lifecycle.manager';
import { HighlightJobRunnerManager } from '../managers/highlight-job-runner.manager';
import { HighlightLeaseKeeper } from '../managers/highlight-lease-keeper.manager';
import { HighlightLeaseRepository } from '../repositories/highlight-lease.repository';
import type {
  HighlightActiveRun,
  HighlightClaim,
  HighlightEngineGate,
  HighlightEngineTimings,
} from '../types/highlight-engine.types';
import { describeSafeError } from '../utilities/highlight-safe-error.utility';
import { HighlightEngineHealthService } from './highlight-engine-health.service';
import { HighlightEnginePortsService } from './highlight-engine-ports.service';
import { HighlightHeartbeatFileService } from './highlight-heartbeat-file.service';
import { HighlightLeaseBoardService } from './highlight-lease-board.service';

/**
 * The engine's loop. Every 5 s it fails expired pauses, reads the gate of the ACTIVE policy and
 * claims jobs: cancels and deletions always, work only while the feature is on, up to
 * `workerSlots`. Switching the feature off stops running jobs and keeps them for later. Runs only
 * for LIVE_ROLE highlight-worker and all, and only when every stage and required port exists.
 *
 * On shutdown it aborts every job, waits a bounded time and hands the leases back, so the next
 * worker takes them at once. That happens in onModuleDestroy (onApplicationShutdown would run only
 * after the HTTP server closed).
 */
@Injectable()
export class HighlightEngineReconcilerService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(HighlightEngineReconcilerService.name);
  private readonly owner = `${hostname()}:${String(process.pid)}:${randomUUID().slice(0, 8)}`;
  private readonly active = new Set<HighlightActiveRun>();
  private timer: NodeJS.Timeout | undefined;
  private ticking: Promise<void> | undefined;
  private stopping = false;
  private policyUnreadable = false;

  constructor(
    private readonly leases: HighlightLeaseRepository,
    private readonly runner: HighlightJobRunnerManager,
    private readonly lifecycle: HighlightJobLifecycleManager,
    private readonly ports: HighlightEnginePortsService,
    private readonly engine: HighlightEngineHealthService,
    private readonly heartbeatFile: HighlightHeartbeatFileService,
    @Inject(HIGHLIGHT_ENGINE_TIMINGS) private readonly timings: HighlightEngineTimings,
    private readonly board: HighlightLeaseBoardService,
  ) {}

  /** After every module's onModuleInit, so every stage handler has registered. */
  onApplicationBootstrap(): void {
    if (!currentRoleRunsHighlightEngine()) {
      this.logger.log('The Highlight engine is off: this LIVE_ROLE does not run it');
      return;
    }
    this.heartbeatFile.start();
    const health = this.engine.health();
    if (health.state !== HighlightEngineState.READY) {
      this.logger.error(
        `The Highlight engine is disabled and claims no job. Missing stages: ${health.missingStages.join(', ') || 'none'}. Missing ports: ${this.ports.missing().join(', ') || 'none'}.`,
      );
      return;
    }
    this.timer = setInterval(() => void this.tick(), this.timings.reconcileMs);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    clearInterval(this.timer);
    this.timer = undefined;
    await this.ticking;
    const runs = [...this.active];
    for (const run of runs) run.keeper.abort(HighlightAbortReason.SHUTDOWN);
    await this.withinGrace(Promise.all(runs.map((run) => run.done)));
    await this.releaseHeld();
    this.heartbeatFile.stop();
  }

  get activeJobs(): number {
    return this.active.size;
  }

  /** One pass; a pass that is still running is not started twice. */
  tick(): Promise<void> {
    if (this.stopping) return Promise.resolve();
    this.ticking ??= this.pass()
      .catch((error: unknown) => {
        this.logger.warn(`highlight reconcile pass failed: ${describeSafeError(error)}`);
      })
      .finally(() => {
        this.ticking = undefined;
      });
    return this.ticking;
  }

  private async pass(): Promise<void> {
    const gate = await this.readGate();
    // The sweep needs the active retention, so it waits until the policy reads again.
    if (gate.readable) await this.lifecycle.failExpiredPauses();
    if (!gate.open) {
      for (const run of this.active) {
        if (!run.cleanup) run.keeper.abort(HighlightAbortReason.HELD);
      }
    }
    await this.fill(true, HIGHLIGHT_CLEANUP_SLOTS);
    if (gate.open) await this.fill(false, gate.workSlots);
  }

  /** Fail closed: an unreadable or invalid policy runs no work. */
  private async readGate(): Promise<HighlightEngineGate> {
    try {
      const { config } = await this.ports.policy().active();
      this.policyUnreadable = false;
      return {
        readable: true,
        open: config.featureEnabled && !config.killSwitch,
        workSlots: config.workerSlots,
      };
    } catch (error: unknown) {
      // Once per outage, not every pass.
      if (!this.policyUnreadable) {
        this.logger.warn(`the active highlight policy cannot be read: ${describeSafeError(error)}`);
      }
      this.policyUnreadable = true;
      return { readable: false, open: false, workSlots: 0 };
    }
  }

  private async fill(cleanup: boolean, slots: number): Promise<void> {
    while (!this.stopping && this.count(cleanup) < slots) {
      const claim = await this.leases.claimNext({
        owner: this.owner,
        statuses: cleanup ? HIGHLIGHT_CLEANUP_CLAIM_STATUSES : HIGHLIGHT_WORK_CLAIM_STATUSES,
        // A cancel or delete does not wait for a retry backoff.
        ignoreResumeAt: cleanup,
        leaseMs: this.timings.leaseMs,
      });
      if (claim === null) return;
      this.start(claim, cleanup);
    }
  }

  private count(cleanup: boolean): number {
    return [...this.active].filter((run) => run.cleanup === cleanup).length;
  }

  private start(claim: HighlightClaim, cleanup: boolean): void {
    const lease = { jobId: claim.id, generation: claim.generation, owner: this.owner };
    const keeper = new HighlightLeaseKeeper(this.leases, lease, this.timings, claim.status);
    const run: HighlightActiveRun = { keeper, cleanup, done: Promise.resolve() };
    this.active.add(run);
    this.board.hold(lease);
    run.done = this.runner
      .run(claim, keeper)
      .catch((error: unknown) => {
        this.logger.error(`job runner crashed jobId=${claim.id}: ${describeSafeError(error)}`);
      })
      .finally(() => {
        this.active.delete(run);
        this.board.drop(lease);
      });
  }

  private async withinGrace(work: Promise<unknown>): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const grace = new Promise<void>((resolve) => {
      timer = setTimeout(resolve, this.timings.shutdownGraceMs);
    });
    await Promise.race([work, grace]);
    clearTimeout(timer);
  }

  /** Leases of runs that did not finish in time. Releasing also fences their late writes. */
  private async releaseHeld(): Promise<void> {
    try {
      for (const lease of await this.leases.heldBy(this.owner)) {
        await this.leases.release(lease, { clean: true });
      }
    } catch (error: unknown) {
      this.logger.warn(`lease release on shutdown failed: ${describeSafeError(error)}`);
    }
  }
}
