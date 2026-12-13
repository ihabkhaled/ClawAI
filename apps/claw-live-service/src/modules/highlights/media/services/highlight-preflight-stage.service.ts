import { HighlightErrorCode, HighlightSourceKind, HighlightStage } from '@claw/shared-types';
import { Inject, Injectable, type OnModuleInit, Optional } from '@nestjs/common';

import { HighlightAssetKind } from '../../../../generated/prisma';
import { isYoutubeWatchUrl } from '../../../sources/utilities/server-pull-url.utility';
import { HIGHLIGHT_SINGLE_UNIT_KEY } from '../../contracts/constants/highlight-stage.constants';
import {
  HIGHLIGHT_POLICY_PORT,
  HIGHLIGHT_SOURCE_LINK_PORT,
  HIGHLIGHT_STAGE_REGISTRY,
} from '../../contracts/constants/highlight-tokens.constants';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import type { HighlightSourceLinkPort } from '../../contracts/ports/highlight-source-link.port';
import type { HighlightStageRegistryPort } from '../../contracts/ports/highlight-stage-registry.port';
import type {
  HighlightStageHandler,
  StageContext,
  UnitOutcome,
  UnitSpec,
  WorkUnit,
} from '../../contracts/types/highlight-stage.types';
import { requireHighlightYoutubeDownload } from '../../contracts/utilities/highlight-youtube-download.utility';
import { HIGHLIGHT_SOURCE_FETCH_FALLBACK_CODES } from '../../source-fetch/constants/highlight-source-fetch.constants';
import type { HighlightInspectedSource } from '../types/highlight-media-module.types';
import {
  highlightReservationBytes,
  highlightSourceBytesEstimate,
} from '../utilities/highlight-disk.utility';
import {
  highlightMediaFailure,
  highlightMediaOutcome,
} from '../utilities/highlight-stage-outcome.utility';
import { HighlightMediaWorkspaceService } from './highlight-media-workspace.service';
import { HighlightSourceProbeService } from './highlight-source-probe.service';
import { HighlightUploadSourceService } from './highlight-upload-source.service';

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
    @Optional() private readonly uploads?: HighlightUploadSourceService,
    @Optional()
    @Inject(HIGHLIGHT_SOURCE_LINK_PORT)
    private readonly links?: HighlightSourceLinkPort,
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

  /**
   * A video file the user uploaded is not probed again as a link: the file must still be there (or
   * its copy already be the job's SOURCE asset) and its real size is what the disk reservation uses.
   */
  private async checkUpload(ctx: StageContext): Promise<UnitOutcome> {
    const { job } = ctx;
    const bytes = await this.uploadedBytes(job);
    if (bytes === null) return highlightMediaFailure(HighlightErrorCode.HIGHLIGHT_SOURCE_EXPIRED);
    const largest = BigInt(ctx.policy.maxSourceBytes);
    if (bytes > largest)
      return highlightMediaFailure(HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE);
    const estimated = highlightSourceBytesEstimate(job.durationMs, Number(bytes));
    const planned = estimated < largest ? estimated : largest;
    const reserved = highlightReservationBytes(planned, job.durationMs);
    if (!(await this.workspace.reserveDisk(job.id, reserved))) {
      return highlightMediaFailure(HighlightErrorCode.HIGHLIGHT_DISK_UNAVAILABLE);
    }
    return {
      kind: HighlightUnitOutcomeKind.DONE,
      result: {
        durationMs: job.durationMs,
        estimatedBytes: estimated.toString(),
        reservedBytes: reserved.toString(),
      },
    };
  }

  /** The uploaded file's size, else the size of the copy a first run already made. */
  private async uploadedBytes(job: StageContext['job']): Promise<bigint | null> {
    const uploadId = job.sourceUploadId ?? null;
    const uploaded =
      uploadId === null ? null : ((await this.uploads?.sourceBytes(uploadId)) ?? null);
    const copied = await this.workspace.findAsset(job.id, HighlightAssetKind.SOURCE);
    return uploaded ?? copied?.bytes ?? null;
  }

  /**
   * Our own re-probe of the link. Null only when it was refused in a way the paid service may answer (ADR-302): the
   * service is asked after our own attempt, never instead of it. Any other outcome is the original error.
   */
  private async inspect(
    ctx: StageContext,
    deniedPlatforms: readonly string[],
    signal: AbortSignal,
  ): Promise<HighlightInspectedSource | null> {
    try {
      // No token here: the worker has no secret to sign one with.
      return await this.probes.inspect({
        url: ctx.job.sourceUrl,
        userId: ctx.job.userId,
        maxSeconds: ctx.plan.maxSourceSeconds,
        deniedPlatforms,
        signal,
      });
    } catch (error: unknown) {
      if (await this.isFetchable(error, ctx, signal)) return null;
      throw error;
    }
  }

  /**
   * True when our own read ended in a refusal the paid service may answer (a block, a rate limit, a timeout), the
   * link is a YouTube one and the API role says the service is ready. Anything else is the original error.
   */
  private async isFetchable(
    error: unknown,
    ctx: StageContext,
    signal: AbortSignal,
  ): Promise<boolean> {
    return (
      this.links !== undefined &&
      error instanceof HighlightError &&
      HIGHLIGHT_SOURCE_FETCH_FALLBACK_CODES.has(error.code) &&
      isYoutubeWatchUrl(ctx.job.watchUrl) &&
      (await this.links.isReady(ctx.lease, signal))
    );
  }

  /**
   * The disk reservation of a link whose own re-probe was refused: its length is the one the job was priced from
   * (the signed probe's), and the size is that length at the fallback rate. ACQUIRE holds the file to the length.
   */
  private async checkFetched(ctx: StageContext): Promise<UnitOutcome> {
    const { job, plan } = ctx;
    if (job.durationMs > plan.maxSourceSeconds * 1000) {
      return highlightMediaFailure(HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG);
    }
    const estimated = highlightSourceBytesEstimate(job.durationMs, null);
    const largest = BigInt(ctx.policy.maxSourceBytes);
    const planned = estimated < largest ? estimated : largest;
    const reserved = highlightReservationBytes(planned, job.durationMs);
    if (!(await this.workspace.reserveDisk(job.id, reserved))) {
      return highlightMediaFailure(HighlightErrorCode.HIGHLIGHT_DISK_UNAVAILABLE);
    }
    return {
      kind: HighlightUnitOutcomeKind.DONE,
      result: {
        durationMs: job.durationMs,
        estimatedBytes: estimated.toString(),
        reservedBytes: reserved.toString(),
      },
    };
  }

  private async check(ctx: StageContext, signal: AbortSignal): Promise<UnitOutcome> {
    const { job } = ctx;
    if (job.sourceKind === HighlightSourceKind.UPLOAD) return this.checkUpload(ctx);
    const active = await this.policy.active();
    // Before the site is asked and before anything is charged (ADR-272).
    requireHighlightYoutubeDownload(active.config, job.watchUrl);
    const inspected = await this.inspect(ctx, active.config.deniedPlatforms, signal);
    if (inspected === null) return this.checkFetched(ctx);
    const { source, facts, estimatedBytes } = inspected;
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
