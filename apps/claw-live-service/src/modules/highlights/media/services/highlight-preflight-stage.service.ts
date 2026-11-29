import { HighlightErrorCode, HighlightStage } from '@claw/shared-types';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';

import { HIGHLIGHT_SINGLE_UNIT_KEY } from '../../contracts/constants/highlight-stage.constants';
import {
  HIGHLIGHT_POLICY_PORT,
  HIGHLIGHT_STAGE_REGISTRY,
} from '../../contracts/constants/highlight-tokens.constants';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import type { HighlightStageRegistryPort } from '../../contracts/ports/highlight-stage-registry.port';
import type {
  HighlightStageHandler,
  StageContext,
  UnitOutcome,
  UnitSpec,
  WorkUnit,
} from '../../contracts/types/highlight-stage.types';
import { highlightReservationBytes } from '../utilities/highlight-disk.utility';
import {
  highlightMediaFailure,
  highlightMediaOutcome,
} from '../utilities/highlight-stage-outcome.utility';
import { HighlightMediaWorkspaceService } from './highlight-media-workspace.service';
import { HighlightSourceProbeService } from './highlight-source-probe.service';

/**
 * PREFLIGHT: probe the source again (the job may have waited), check it is still the same video
 * within the plan's length and an allowed platform, and reserve the disk the job will need.
 */
@Injectable()
export class HighlightPreflightStageService implements HighlightStageHandler, OnModuleInit {
  readonly stage = HighlightStage.PREFLIGHT;
  readonly optional = false;

  constructor(
    private readonly probes: HighlightSourceProbeService,
    private readonly workspace: HighlightMediaWorkspaceService,
    @Inject(HIGHLIGHT_POLICY_PORT) private readonly policy: HighlightPolicyPort,
    @Inject(HIGHLIGHT_STAGE_REGISTRY) private readonly registry: HighlightStageRegistryPort,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  concurrency(): number {
    return 1;
  }

  isApplicable(): boolean {
    return true;
  }

  plan(): Promise<UnitSpec[]> {
    return Promise.resolve([{ unitKey: HIGHLIGHT_SINGLE_UNIT_KEY, phase: 0 }]);
  }

  async runUnit(ctx: StageContext, _unit: WorkUnit, signal: AbortSignal): Promise<UnitOutcome> {
    try {
      return await this.check(ctx, signal);
    } catch (error: unknown) {
      return highlightMediaOutcome(error);
    }
  }

  /** Nothing to store beyond the unit's own result; the reservation is on the job row. */
  persist(): Promise<void> {
    return Promise.resolve();
  }

  private async check(ctx: StageContext, signal: AbortSignal): Promise<UnitOutcome> {
    const { job, plan } = ctx;
    const active = await this.policy.active();
    // No token here: the worker has no secret to sign one with.
    const { source, facts, estimatedBytes } = await this.probes.inspect({
      url: job.sourceUrl,
      userId: job.userId,
      maxSeconds: plan.maxSourceSeconds,
      deniedPlatforms: active.config.deniedPlatforms,
      signal,
    });
    if (source.sourceIdentity !== job.sourceIdentity) {
      return highlightMediaFailure(HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED);
    }
    const largest = BigInt(ctx.policy.maxSourceBytes);
    const planned = estimatedBytes < largest ? estimatedBytes : largest;
    const reserved = highlightReservationBytes(planned, facts.durationMs);
    if (!(await this.workspace.reserveDisk(job.id, reserved))) {
      return highlightMediaFailure(HighlightErrorCode.HIGHLIGHT_DISK_UNAVAILABLE);
    }
    return {
      kind: HighlightUnitOutcomeKind.DONE,
      result: {
        durationMs: facts.durationMs,
        estimatedBytes: estimatedBytes.toString(),
        reservedBytes: reserved.toString(),
      },
    };
  }
}
