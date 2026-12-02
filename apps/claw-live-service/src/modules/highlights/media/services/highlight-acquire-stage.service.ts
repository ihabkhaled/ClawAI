import { HighlightErrorCode, HighlightSourceKind, HighlightStage } from '@claw/shared-types';
import { Inject, Injectable, type OnModuleInit, Optional } from '@nestjs/common';

import { HighlightAssetKind } from '../../../../generated/prisma';
import { HIGHLIGHT_SINGLE_UNIT_KEY } from '../../contracts/constants/highlight-stage.constants';
import { HIGHLIGHT_STAGE_REGISTRY } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightStageRegistryPort } from '../../contracts/ports/highlight-stage-registry.port';
import type { HighlightAssetRef } from '../../contracts/types/highlight-media.types';
import type {
  FencedTx,
  HighlightStageHandler,
  StageContext,
  UnitOutcome,
  UnitSpec,
  WorkUnit,
} from '../../contracts/types/highlight-stage.types';
import { HighlightMediaFilesAdapter } from '../adapters/highlight-media-files.adapter';
import { HIGHLIGHT_MEDIA_ROOT } from '../constants/highlight-media.constants';
import { HIGHLIGHT_DOWNLOAD_MAX_TIMEOUT_MS } from '../constants/highlight-ytdlp.constants';
import { highlightAcquireResultSchema } from '../schemas/highlight-stage-result.schema';
import {
  highlightReservationBytes,
  highlightSourceBytesEstimate,
} from '../utilities/highlight-disk.utility';
import { highlightSourceFileError } from '../utilities/highlight-media-check.utility';
import { highlightRelativePath } from '../utilities/highlight-media-path.utility';
import {
  highlightMediaFailure,
  highlightMediaOutcome,
} from '../utilities/highlight-stage-outcome.utility';
import { HighlightMediaToolService } from './highlight-media-tool.service';
import { HighlightMediaWorkspaceService } from './highlight-media-workspace.service';
import { HighlightUploadSourceService } from './highlight-upload-source.service';

/**
 * ACQUIRE: download the source once (up to 1080p), check what actually arrived (a video, complete,
 * within the limits) and record it as the SOURCE asset.
 */
@Injectable()
export class HighlightAcquireStageService implements HighlightStageHandler, OnModuleInit {
  readonly stage = HighlightStage.ACQUIRE;
  readonly optional = false;

  constructor(
    @Inject(HIGHLIGHT_MEDIA_ROOT) private readonly root: string,
    private readonly files: HighlightMediaFilesAdapter,
    private readonly tool: HighlightMediaToolService,
    private readonly workspace: HighlightMediaWorkspaceService,
    @Inject(HIGHLIGHT_STAGE_REGISTRY) private readonly registry: HighlightStageRegistryPort,
    @Optional() private readonly uploads?: HighlightUploadSourceService,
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

  async runUnit(
    ctx: StageContext,
    _unit: WorkUnit,
    signal: AbortSignal,
    progress: (fraction: number) => void,
  ): Promise<UnitOutcome> {
    try {
      return await this.acquire(ctx, signal, progress);
    } catch (error: unknown) {
      return highlightMediaOutcome(error);
    }
  }

  async persist(
    tx: FencedTx,
    ctx: StageContext,
    _unit: WorkUnit,
    outcome: UnitOutcome,
  ): Promise<void> {
    if (outcome.kind !== HighlightUnitOutcomeKind.DONE) return;
    const result = highlightAcquireResultSchema.parse(outcome.result);
    await this.workspace.registerAsset(tx, {
      jobId: ctx.job.id,
      kind: HighlightAssetKind.SOURCE,
      relativePath: result.relativePath,
      bytes: BigInt(result.bytes),
      sha256: result.sha256,
      producerStage: HighlightStage.ACQUIRE,
      expiresAt: null,
    });
  }

  private async acquire(
    ctx: StageContext,
    signal: AbortSignal,
    progress: (fraction: number) => void,
  ): Promise<UnitOutcome> {
    const kept = await this.existingSource(ctx.job.id);
    if (kept === null && !(await this.ensureReservation(ctx))) {
      return highlightMediaFailure(HighlightErrorCode.HIGHLIGHT_DISK_UNAVAILABLE);
    }
    const path = kept?.path ?? (await this.fetchSource(ctx, signal, progress));
    const info = await this.tool.probeFile(path, signal);
    const invalid = highlightSourceFileError(info, {
      expectedMs: ctx.job.durationMs,
      maxSeconds: ctx.plan.maxSourceSeconds,
      maxHeight: ctx.policy.maxSourceHeight,
    });
    if (invalid !== null) {
      await this.files.removeFile(path);
      return highlightMediaFailure(invalid);
    }
    const digest = await this.workspace.describeFile(path);
    return {
      kind: HighlightUnitOutcomeKind.DONE,
      result: {
        relativePath: highlightRelativePath(this.root, path),
        bytes: digest.bytes.toString(),
        sha256: digest.sha256,
        durationMs: info.durationMs,
        width: info.width,
        height: info.height,
        hasAudio: info.hasAudio,
      },
    };
  }

  /** A link is downloaded; a video file the user uploaded is verified again and copied. */
  private fetchSource(
    ctx: StageContext,
    signal: AbortSignal,
    progress: (fraction: number) => void,
  ): Promise<string> {
    return ctx.job.sourceKind === HighlightSourceKind.UPLOAD
      ? this.copyUpload(ctx, signal, progress)
      : this.download(ctx, signal, progress);
  }

  /**
   * ADR-254: no download tool and no network. The uploaded file is probed again (the same checks as
   * a download), copied into the job's work folder while its sha256 is computed, and must match the
   * identity the API signed; a file that changed since is refused. The upload's own copy is the
   * API's: its sweeper removes it once this job holds the SOURCE asset.
   */
  private async copyUpload(
    ctx: StageContext,
    signal: AbortSignal,
    progress: (fraction: number) => void,
  ): Promise<string> {
    const uploadId = ctx.job.sourceUploadId;
    if (this.uploads === undefined || uploadId === undefined || uploadId === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED);
    }
    const from = await this.uploads.sourcePath(uploadId);
    const first = await this.tool.probeFile(from, signal);
    const invalid = highlightSourceFileError(first, {
      expectedMs: ctx.job.durationMs,
      maxSeconds: ctx.plan.maxSourceSeconds,
      maxHeight: ctx.policy.maxSourceHeight,
    });
    if (invalid !== null) throw new HighlightError(invalid);
    await this.workspace.jobDirectory(ctx.job.id);
    const finalPath = this.workspace.workFilePath(
      ctx.job.id,
      this.uploads.workName(first.formatName),
    );
    const digest = await this.uploads.copyInto({
      uploadId,
      finalPath,
      generation: ctx.lease.generation,
      maxBytes: BigInt(ctx.policy.maxSourceBytes),
      signal,
      progress,
    });
    if (digest.sha256 !== ctx.job.sourceIdentity) {
      await this.files.removeFile(finalPath);
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE);
    }
    return finalPath;
  }

  private async download(
    ctx: StageContext,
    signal: AbortSignal,
    progress: (fraction: number) => void,
  ): Promise<string> {
    const file = await this.tool.download(
      {
        watchUrl: ctx.job.watchUrl,
        targetDirectory: await this.workspace.jobDirectory(ctx.job.id),
        maxBytes: BigInt(ctx.policy.maxSourceBytes),
        maxHeight: ctx.policy.maxSourceHeight,
        timeoutMs: HIGHLIGHT_DOWNLOAD_MAX_TIMEOUT_MS,
        generation: ctx.lease.generation,
      },
      signal,
      progress,
    );
    return file.path;
  }

  /** A source an earlier run recorded and that is still whole: it is not downloaded again. */
  private async existingSource(
    jobId: string,
  ): Promise<{ asset: HighlightAssetRef; path: string } | null> {
    const asset = await this.workspace.findAsset(jobId, HighlightAssetKind.SOURCE);
    if (asset === null) return null;
    try {
      return { asset, path: await this.workspace.openAsset(asset) };
    } catch (error: unknown) {
      if (error instanceof HighlightError) return null;
      throw error;
    }
  }

  /** PREFLIGHT reserved the space; a job that lost it (released, resumed) reserves again. */
  private async ensureReservation(ctx: StageContext): Promise<boolean> {
    if ((await this.workspace.reservedBytes(ctx.job.id)) > 0n) return true;
    const estimate = highlightSourceBytesEstimate(ctx.job.durationMs, null);
    const largest = BigInt(ctx.policy.maxSourceBytes);
    const planned = estimate < largest ? estimate : largest;
    return this.workspace.reserveDisk(
      ctx.job.id,
      highlightReservationBytes(planned, ctx.job.durationMs),
    );
  }
}
