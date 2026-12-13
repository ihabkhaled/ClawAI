import { HighlightErrorCode, HighlightStage } from '@claw/shared-types';
import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';

import { HighlightAssetKind } from '../../../../generated/prisma';
import { HIGHLIGHT_STAGE_REGISTRY } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightStageRegistryPort } from '../../contracts/ports/highlight-stage-registry.port';
import type { HighlightSheetFile } from '../../contracts/types/highlight-media.types';
import type {
  FencedTx,
  HighlightStageHandler,
  StageContext,
  UnitOutcome,
  UnitSpec,
  WorkUnit,
} from '../../contracts/types/highlight-stage.types';
import { HIGHLIGHT_SWEEP_SHEET_LAYOUT } from '../constants/highlight-ffmpeg.constants';
import { HIGHLIGHT_MEDIA_ROOT } from '../constants/highlight-media.constants';
import { HIGHLIGHT_SCAN_SHEET_DIRECTORY_PREFIX } from '../constants/highlight-scan.constants';
import { HighlightMediaRepository } from '../repositories/highlight-media.repository';
import type { HighlightStoredSheet } from '../types/highlight-media-module.types';
import {
  highlightScanUnitInputSchema,
  highlightScanUnitResultSchema,
} from '../schemas/highlight-stage-result.schema';
import { highlightRelativePath } from '../utilities/highlight-media-path.utility';
import {
  highlightMediaOutcome,
  highlightMissingSource,
  highlightScanRange,
  highlightScanUnits,
} from '../utilities/highlight-stage-outcome.utility';
import { HighlightMediaToolService } from './highlight-media-tool.service';
import { HighlightMediaWorkspaceService } from './highlight-media-workspace.service';

/**
 * SCAN: one unit per 300 seconds of source (`bucket:N`). Each unit decodes its range once, storing
 * the per-second signals and the sweep sheets (2 frames a second, 4x4, so 8 s of source a sheet, in `sheets-<N>/`). The unit
 * result lists each sheet's source range; that is how a later stage places a sheet in time.
 */
@Injectable()
export class HighlightScanStageService implements HighlightStageHandler, OnModuleInit {
  readonly stage = HighlightStage.SCAN;
  readonly optional = false;
  private readonly logger = new Logger(HighlightScanStageService.name);

  constructor(
    @Inject(HIGHLIGHT_MEDIA_ROOT) private readonly root: string,
    private readonly tool: HighlightMediaToolService,
    private readonly workspace: HighlightMediaWorkspaceService,
    private readonly repository: HighlightMediaRepository,
    @Inject(HIGHLIGHT_STAGE_REGISTRY) private readonly registry: HighlightStageRegistryPort,
  ) {}

  onModuleInit(): void {
    this.registry.register(this);
  }

  /** The worker has two CPUs and one decode uses them. */
  concurrency(): number {
    return 1;
  }

  isApplicable(): boolean {
    return true;
  }

  plan(ctx: StageContext): Promise<UnitSpec[]> {
    return Promise.resolve(highlightScanUnits(ctx.job.durationMs));
  }

  async runUnit(ctx: StageContext, unit: WorkUnit, signal: AbortSignal): Promise<UnitOutcome> {
    const input = highlightScanUnitInputSchema.safeParse(unit.input);
    if (!input.success) {
      return {
        kind: HighlightUnitOutcomeKind.FAIL,
        errorCode: HighlightErrorCode.HIGHLIGHT_INVALID_STATE,
      };
    }
    try {
      return await this.scanBucket(ctx, input.data.bucket, signal);
    } catch (error: unknown) {
      if (!(error instanceof HighlightError) || signal.aborted) return highlightMediaOutcome(error);
      if (error.code === HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE) {
        return this.discardBrokenSource(ctx);
      }
      return error.code === HighlightErrorCode.HIGHLIGHT_ASSET_MISSING
        ? highlightMissingSource()
        : highlightMediaOutcome(error);
    }
  }

  /**
   * A range of the source that does not decode means the file is broken there (a vendor's file stopped carrying
   * the picture, 2026-12-13), not that the video is. The file is removed so ACQUIRE fetches it again: the engine
   * rewinds once; a second broken copy fails the unit as before. Units already scanned keep their results.
   */
  private async discardBrokenSource(ctx: StageContext): Promise<UnitOutcome> {
    this.logger.warn(`source does not decode, fetching it again jobId=${ctx.job.id}`);
    await this.workspace.removeJobFiles(ctx.job.id, [HighlightAssetKind.SOURCE]);
    return highlightMissingSource();
  }

  async persist(
    tx: FencedTx,
    ctx: StageContext,
    _unit: WorkUnit,
    outcome: UnitOutcome,
  ): Promise<void> {
    if (outcome.kind !== HighlightUnitOutcomeKind.DONE) return;
    const result = highlightScanUnitResultSchema.parse(outcome.result);
    await this.repository.saveSignalBucket(tx, ctx.job.id, result.bucketIndex, {
      startSecond: result.startSecond,
      seconds: result.signals,
    });
    for (const sheet of result.sheets) {
      await this.workspace.registerAsset(tx, {
        jobId: ctx.job.id,
        kind: HighlightAssetKind.FRAMES,
        relativePath: sheet.relativePath,
        bytes: BigInt(sheet.bytes),
        sha256: sheet.sha256,
        producerStage: HighlightStage.SCAN,
        expiresAt: null,
      });
    }
  }

  private async scanBucket(
    ctx: StageContext,
    bucket: number,
    signal: AbortSignal,
  ): Promise<UnitOutcome> {
    const asset = await this.workspace.findAsset(ctx.job.id, HighlightAssetKind.SOURCE);
    if (asset === null) return highlightMissingSource();
    const sourcePath = await this.workspace.openAsset(asset);
    const info = await this.tool.probeFile(sourcePath, signal);
    const range = highlightScanRange(bucket, ctx.job.durationMs, info.durationMs);
    if (range === null) {
      return {
        kind: HighlightUnitOutcomeKind.DONE,
        result: { bucketIndex: bucket, startSecond: 0, signals: [], sheets: [] },
      };
    }
    await this.workspace.jobDirectory(ctx.job.id);
    const scanned = await this.tool.scan(
      {
        ...range,
        sourcePath,
        generation: ctx.lease.generation,
        sheets: {
          ...HIGHLIGHT_SWEEP_SHEET_LAYOUT,
          directory: this.workspace.workFilePath(
            ctx.job.id,
            `${HIGHLIGHT_SCAN_SHEET_DIRECTORY_PREFIX}${String(bucket)}`,
          ),
        },
      },
      signal,
    );
    return {
      kind: HighlightUnitOutcomeKind.DONE,
      result: {
        bucketIndex: bucket,
        startSecond: Math.floor(range.startMs / 1000),
        signals: scanned.signals,
        sheets: await this.describeSheets(scanned.sheets),
      },
    };
  }

  /** Each sheet's source range, stored path, size and hash, for the asset rows. */
  private async describeSheets(
    files: readonly HighlightSheetFile[],
  ): Promise<HighlightStoredSheet[]> {
    const sheets: HighlightStoredSheet[] = [];
    for (const { index, startMs, endMs, path } of files) {
      const digest = await this.workspace.describeFile(path);
      sheets.push({
        index,
        startMs,
        endMs,
        relativePath: highlightRelativePath(this.root, path),
        bytes: digest.bytes.toString(),
        sha256: digest.sha256,
      });
    }
    return sheets;
  }
}
