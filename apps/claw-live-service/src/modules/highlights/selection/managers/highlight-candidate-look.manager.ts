import { basename } from 'node:path';

import { HighlightStage } from '@claw/shared-types';
import { Injectable, Logger } from '@nestjs/common';

import { HighlightAssetKind } from '../../../../generated/prisma';
import { HIGHLIGHT_WORK_DIRECTORY } from '../../contracts/constants/highlight-storage.constants';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import type { HighlightSheetFile } from '../../contracts/types/highlight-media.types';
import type {
  FencedTx,
  StageContext,
  UnitOutcome,
  WorkUnit,
} from '../../contracts/types/highlight-stage.types';
import {
  HIGHLIGHT_LOOK_CELL_SIZES,
  HIGHLIGHT_LOOK_FRAMES,
  HIGHLIGHT_LOOK_MAX_BYTES,
} from '../constants/highlight-close-look.constants';
import { HighlightSelectionRepository } from '../repositories/highlight-selection.repository';
import {
  highlightLookInputSchema,
  highlightLookResultSchema,
} from '../schemas/highlight-selection-unit.schema';
import { describeSafeError } from '../../engine/utilities/highlight-safe-error.utility';
import { HighlightSelectionPortsService } from '../services/highlight-selection-ports.service';
import type { HighlightCandidateRow, HighlightCutLook } from '../types/highlight-selection.types';
import {
  highlightLookDirectoryName,
  highlightLookLayout,
} from '../utilities/highlight-look-plan.utility';

/**
 * One `look:N` unit: each of up to 8 shortlisted candidates gets its own contact sheet of 8 frames from
 * its start to its end, cut from the SOURCE by the media tool (`extractSheets`: local files only, real
 * containers only, output as `.part-<lease generation>` renamed when complete) into a folder of the job's
 * work area. No model is called, so nothing is spent and the estimate is untouched. The sheet is an extra:
 * a candidate whose sheet could not be cut (or came out too large even at the smaller cell size) is
 * simply judged without one, and the unit still ends DONE (degraded). A lease that ended aborts the unit.
 */
@Injectable()
export class HighlightCandidateLookManager {
  private readonly logger = new Logger(HighlightCandidateLookManager.name);

  constructor(
    private readonly repository: HighlightSelectionRepository,
    private readonly ports: HighlightSelectionPortsService,
  ) {}

  async run(ctx: StageContext, unit: WorkUnit, signal: AbortSignal): Promise<UnitOutcome> {
    const { candidateKeys } = highlightLookInputSchema.parse(unit.input);
    const rows = new Map(
      (await this.repository.listCandidates(ctx.job.id)).map((row) => [row.candidateKey, row]),
    );
    const sourcePath = await this.sourcePath(ctx.job.id);
    const looks: HighlightCutLook[] = [];
    if (sourcePath !== null) {
      await this.ports.workspace.jobDirectory(ctx.job.id);
      for (const key of candidateKeys) {
        const row = rows.get(key);
        const look = row === undefined ? null : await this.cut(ctx, row, sourcePath, signal);
        if (look !== null) looks.push(look);
      }
    }
    const degraded = looks.length < candidateKeys.length;
    if (degraded) {
      this.logger.warn(
        `close look incomplete jobId=${ctx.job.id} unit=${unit.unitKey} cut=${String(looks.length)}/${String(candidateKeys.length)}`,
      );
    }
    return { kind: HighlightUnitOutcomeKind.DONE, result: { looks }, degraded };
  }

  /** Records the sheets as FRAMES assets, in the transaction that finishes the unit. */
  async persist(tx: FencedTx, ctx: StageContext, stored: unknown): Promise<void> {
    const { looks } = highlightLookResultSchema.parse(stored);
    for (const look of looks) {
      await this.ports.workspace.registerAsset(tx, {
        jobId: ctx.job.id,
        kind: HighlightAssetKind.FRAMES,
        relativePath: look.relativePath,
        bytes: BigInt(look.bytes),
        sha256: look.sha256,
        producerStage: HighlightStage.CANDIDATES,
        expiresAt: null,
      });
    }
  }

  /** Null when the source is gone: the judges then see the sweep sheets only. */
  private async sourcePath(jobId: string): Promise<string | null> {
    const asset = await this.ports.workspace.findAsset(jobId, HighlightAssetKind.SOURCE);
    if (asset === null) return null;
    try {
      return await this.ports.workspace.openAsset(asset);
    } catch (error: unknown) {
      this.logger.warn(`close look has no source jobId=${jobId}: ${describeSafeError(error)}`);
      return null;
    }
  }

  /** One candidate's sheet, or null. The first cell size whose sheet fits the byte cap wins. */
  private async cut(
    ctx: StageContext,
    row: HighlightCandidateRow,
    sourcePath: string,
    signal: AbortSignal,
  ): Promise<HighlightCutLook | null> {
    const folder = highlightLookDirectoryName(row.candidateKey);
    const outputDirectory = this.ports.workspace.workFilePath(ctx.job.id, folder);
    const span = { startMs: row.startMs, endMs: row.endMs };
    for (const cell of HIGHLIGHT_LOOK_CELL_SIZES) {
      signal.throwIfAborted();
      const sheet = await this.extract(
        ctx,
        { sourcePath, outputDirectory, span, cell },
        row.candidateKey,
        signal,
      );
      if (sheet === null) return null;
      const digest = await this.ports.workspace.describeFile(sheet.path);
      if (digest.bytes <= BigInt(HIGHLIGHT_LOOK_MAX_BYTES)) {
        return {
          candidateKey: row.candidateKey,
          startMs: row.startMs,
          endMs: row.endMs,
          frames: HIGHLIGHT_LOOK_FRAMES,
          relativePath: `${HIGHLIGHT_WORK_DIRECTORY}/${ctx.job.id}/${folder}/${basename(sheet.path)}`,
          bytes: digest.bytes.toString(),
          sha256: digest.sha256,
        };
      }
    }
    this.logger.warn(`close look too large jobId=${ctx.job.id} candidate=${row.candidateKey}`);
    return null;
  }

  private async extract(
    ctx: StageContext,
    request: {
      sourcePath: string;
      outputDirectory: string;
      span: { startMs: number; endMs: number };
      cell: { width: number; height: number };
    },
    candidateKey: string,
    signal: AbortSignal,
  ): Promise<HighlightSheetFile | null> {
    try {
      const sheets = await this.ports.tool.extractSheets(
        {
          ...highlightLookLayout(request.span, request.cell),
          ...request.span,
          sourcePath: request.sourcePath,
          outputDirectory: request.outputDirectory,
          generation: ctx.lease.generation,
        },
        signal,
      );
      return sheets.find((sheet) => sheet.index === 0) ?? null;
    } catch (error: unknown) {
      // A lease that ended or a cancel is not this candidate's fault: let the engine see it.
      if (signal.aborted) throw error;
      this.logger.warn(
        `close look failed jobId=${ctx.job.id} candidate=${candidateKey}: ${describeSafeError(error)}`,
      );
      return null;
    }
  }
}
