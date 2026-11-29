import { HighlightErrorCode } from '@claw/shared-types';
import { Injectable, Logger } from '@nestjs/common';

import { HighlightJobStatus, HighlightStageStatus } from '../../../../generated/prisma';
import { HIGHLIGHT_MAX_STALE_CLAIMS } from '../../contracts/constants/highlight-engine.constants';
import { HIGHLIGHT_STAGE_ORDER } from '../../contracts/constants/highlight-stage.constants';
import { HighlightLeaseLostError } from '../../contracts/errors/highlight-lease-lost.error';
import { toEnumMember } from '../../contracts/utilities/highlight-enum.utility';
import {
  HIGHLIGHT_CLEANUP_CLAIM_STATUSES,
  HIGHLIGHT_PASSED_STAGE_STATUSES,
} from '../constants/highlight-engine-runtime.constants';
import { HighlightAbortReason } from '../enums/highlight-abort-reason.enum';
import { HighlightStageResultKind } from '../enums/highlight-stage-result-kind.enum';
import { HighlightJobStateRepository } from '../repositories/highlight-job-state.repository';
import { HighlightLeaseRepository } from '../repositories/highlight-lease.repository';
import { HighlightEnginePortsService } from '../services/highlight-engine-ports.service';
import { HighlightStageRegistryService } from '../services/highlight-stage-registry.service';
import type {
  HighlightClaim,
  HighlightJobSession,
  HighlightStageResult,
} from '../types/highlight-engine.types';
import { highlightBackoffMs } from '../utilities/highlight-backoff.utility';
import { toJobRuntime } from '../utilities/highlight-job-runtime.utility';
import { describeSafeError } from '../utilities/highlight-safe-error.utility';
import { HighlightJobLifecycleManager } from './highlight-job-lifecycle.manager';
import type { HighlightLeaseKeeper } from './highlight-lease-keeper.manager';
import { HighlightStageManager } from './highlight-stage.manager';

/** Works one claimed job until it ends, pauses, waits for a retry or is aborted. */
@Injectable()
export class HighlightJobRunnerManager {
  private readonly logger = new Logger(HighlightJobRunnerManager.name);

  constructor(
    private readonly state: HighlightJobStateRepository,
    private readonly leases: HighlightLeaseRepository,
    private readonly ports: HighlightEnginePortsService,
    private readonly registry: HighlightStageRegistryService,
    private readonly lifecycle: HighlightJobLifecycleManager,
    private readonly stages: HighlightStageManager,
  ) {}

  /** Never rejects: a failure hands the job back so another claim can try again. */
  async run(claim: HighlightClaim, keeper: HighlightLeaseKeeper): Promise<void> {
    keeper.start();
    try {
      if (claim.status === HighlightJobStatus.DELETING) {
        await this.ports.deletion().purgeJob(keeper.lease);
      } else if (claim.status === HighlightJobStatus.CANCELLING) {
        await this.lifecycle.cancel(keeper.lease);
      } else {
        await this.work(claim, keeper);
      }
    } catch (error: unknown) {
      await this.recover(claim, keeper, error);
    } finally {
      keeper.stop();
    }
  }

  private async work(claim: HighlightClaim, keeper: HighlightLeaseKeeper): Promise<void> {
    // Claimed again and again without one committed write: the job takes the worker down.
    if (claim.staleClaims > HIGHLIGHT_MAX_STALE_CLAIMS) {
      await this.lifecycle.fail(keeper.lease, HighlightErrorCode.HIGHLIGHT_POISON);
      return;
    }
    const session = await this.open(keeper);
    const startedAt = await this.lifecycle.activate(keeper.lease);
    const result = await this.runStages({ ...session, startedAt });
    await this.apply(keeper, result);
  }

  /** The job with the policy version it pinned. */
  private async open(keeper: HighlightLeaseKeeper): Promise<HighlightJobSession> {
    const row = await this.state.findJob(keeper.lease.jobId);
    if (row === null) throw new HighlightLeaseLostError();
    const policies = this.ports.policy();
    const { config } = await policies.byVersion(row.policyVersion);
    return {
      lease: keeper.lease,
      keeper,
      policy: config,
      plan: policies.planPolicy(config, row.planSlug),
      job: toJobRuntime(row),
      startedAt: row.startedAt ?? new Date(),
    };
  }

  private async runStages(session: HighlightJobSession): Promise<HighlightStageResult> {
    const deadline = session.startedAt.getTime() + session.policy.jobMaxRunHours * 3_600_000;
    for (;;) {
      if (session.keeper.signal.aborted) return { kind: HighlightStageResultKind.INTERRUPTED };
      const runs = await this.state.listStageRuns(session.lease.jobId);
      const byStage = new Map(runs.map((run) => [String(run.stage), run]));
      const stage = HIGHLIGHT_STAGE_ORDER.find((candidate) => {
        const status = byStage.get(candidate)?.status;
        const optionalFailure =
          status === HighlightStageStatus.FAILED && this.registry.handler(candidate).optional;
        return !optionalFailure && !HIGHLIGHT_PASSED_STAGE_STATUSES.some((done) => done === status);
      });
      if (stage === undefined) return { kind: HighlightStageResultKind.NEXT };
      if (Date.now() > deadline) {
        return {
          kind: HighlightStageResultKind.FAIL,
          errorCode: HighlightErrorCode.HIGHLIGHT_JOB_TIMEOUT,
        };
      }
      const run = byStage.get(stage);
      if (run?.status === HighlightStageStatus.FAILED) {
        const errorCode =
          toEnumMember(HighlightErrorCode, run.errorCode ?? '') ??
          HighlightErrorCode.HIGHLIGHT_STAGE_FAILED;
        return { kind: HighlightStageResultKind.FAIL, errorCode };
      }
      const result = await this.stages.run(session, this.registry.handler(stage));
      // After NEXT or REWOUND the first unfinished stage is looked up again.
      const goOn =
        result.kind === HighlightStageResultKind.NEXT ||
        result.kind === HighlightStageResultKind.REWOUND;
      if (!goOn) return result;
    }
  }

  private async apply(keeper: HighlightLeaseKeeper, result: HighlightStageResult): Promise<void> {
    const { lease } = keeper;
    if (keeper.signal.aborted) {
      await this.interrupted(keeper);
      return;
    }
    switch (result.kind) {
      case HighlightStageResultKind.NEXT: {
        await this.lifecycle.complete(lease);
        return;
      }
      case HighlightStageResultKind.PAUSE: {
        await this.lifecycle.pause(lease, result.reason);
        return;
      }
      case HighlightStageResultKind.FAIL: {
        await this.lifecycle.fail(lease, result.errorCode);
        return;
      }
      case HighlightStageResultKind.WAIT: {
        await this.leases.release(lease, { clean: true, resumeAt: result.resumeAt });
        return;
      }
      default: {
        await this.leases.release(lease, { clean: true });
      }
    }
  }

  private async interrupted(keeper: HighlightLeaseKeeper): Promise<void> {
    if (keeper.reason === HighlightAbortReason.CANCEL) {
      await this.lifecycle.cancel(keeper.lease);
      return;
    }
    // A lost lease is not clean: a job that starves the heartbeat must reach the poison limit.
    // When another holder has the job, this changes nothing.
    await this.leases.release(keeper.lease, {
      clean: keeper.reason !== HighlightAbortReason.LEASE_LOST,
    });
  }

  private async recover(
    claim: HighlightClaim,
    keeper: HighlightLeaseKeeper,
    error: unknown,
  ): Promise<void> {
    const { lease } = keeper;
    // The lease is gone, or the status moved under a transition: hand back what is still held.
    const moved = error instanceof HighlightLeaseLostError;
    if (!moved) {
      this.logger.warn(`job run failed jobId=${lease.jobId} error=${describeSafeError(error)}`);
    }
    const retryAt = new Date(Date.now() + highlightBackoffMs(claim.staleClaims));
    try {
      if (moved || keeper.signal.aborted) {
        await this.leases.release(lease, { clean: true });
      } else if (HIGHLIGHT_CLEANUP_CLAIM_STATUSES.includes(claim.status)) {
        await this.leases.deferCleanup(lease, retryAt);
      } else {
        await this.leases.release(lease, { clean: false, resumeAt: retryAt });
      }
    } catch (releaseError: unknown) {
      // The lease expires by itself.
      this.logger.warn(
        `release failed jobId=${lease.jobId} error=${describeSafeError(releaseError)}`,
      );
    }
  }
}
