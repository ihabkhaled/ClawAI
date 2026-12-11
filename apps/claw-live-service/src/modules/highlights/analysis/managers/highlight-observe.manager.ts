import { Injectable } from '@nestjs/common';
import { HighlightErrorCode, HighlightStage } from '@claw/shared-types';

import { HighlightAssetKind, HighlightChargeKind } from '../../../../generated/prisma';
import { HIGHLIGHT_SIGNAL_BUCKET_SECONDS } from '../../contracts/constants/highlight-engine.constants';
import { HighlightChargeOutcomeKind } from '../../contracts/enums/highlight-charge-outcome-kind.enum';
import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import { HighlightProviderRefusedError } from '../../contracts/errors/highlight-provider-refused.error';
import type { HighlightFixedCharge } from '../../contracts/types/highlight-charge.types';
import type {
  FencedTx,
  StageContext,
  UnitOutcome,
  WorkUnit,
} from '../../contracts/types/highlight-stage.types';
import { highlightAnalysisChargeKey } from '../../contracts/utilities/highlight-charge-key.utility';
import {
  HIGHLIGHT_LOCAL_MODEL_KEY,
  HIGHLIGHT_LOCAL_ROW_SUFFIX,
  HIGHLIGHT_LOCAL_SUMMARY,
  HIGHLIGHT_OBSERVE_DEADLINE_MS,
} from '../constants/highlight-analysis.constants';
import { HIGHLIGHT_DETECT_RADIUS_SECONDS } from '../constants/highlight-signal-detect.constants';
import { highlightSentenceLines } from '../../contracts/utilities/highlight-sentence.utility';
import { HighlightAnalysisRepository } from '../repositories/highlight-analysis.repository';
import {
  highlightAnalysisBlockSchema,
  highlightObserveUnitResultSchema,
} from '../schemas/highlight-analysis-unit.schema';
import { HighlightAnalysisPortsService } from '../services/highlight-analysis-ports.service';
import type {
  HighlightAnalysisBlock,
  HighlightObservationRow,
  HighlightObserveMaterial,
  HighlightObserveUnitResult,
  HighlightReadableSheet,
  HighlightStoredSheet,
} from '../types/highlight-analysis.types';
import {
  highlightAnalyzedDueMicroUsd,
  highlightBlockMinutes,
} from '../utilities/highlight-observe-plan.utility';
import { highlightSheetsOfBlock } from '../utilities/highlight-sheet-manifest.utility';
import { detectHighlightSignalEvents } from '../utilities/highlight-signal-detect.utility';
import { readHighlightSignals } from '../utilities/highlight-signal-read.utility';
import { HighlightAssetManager } from './highlight-asset.manager';
import { HighlightSheetViewerManager } from './highlight-sheet-viewer.manager';

/**
 * One OBSERVE unit is one charge block: at most 10 source minutes, viewed inside its own deadline
 * and charged once under a key that names its source range. Only the viewed share of a block is
 * charged, and a block that cannot be viewed (under 80% of its sheets) is not charged at all. A
 * retried unit reuses the key, so it never charges twice. When every vision model refuses the key
 * or has no credit, the stage ends at once.
 */
@Injectable()
export class HighlightObserveManager {
  constructor(
    private readonly ports: HighlightAnalysisPortsService,
    private readonly assets: HighlightAssetManager,
    private readonly viewer: HighlightSheetViewerManager,
    private readonly repository: HighlightAnalysisRepository,
  ) {}

  async run(ctx: StageContext, unit: WorkUnit, signal: AbortSignal): Promise<UnitOutcome> {
    const block = highlightAnalysisBlockSchema.parse(unit.input);
    const listed = highlightSheetsOfBlock(await this.repository.listScanResults(ctx.job.id), block);
    // Nothing to view (a SCAN gap, or a tail past the end of the real file): nothing is charged,
    // and one empty block never fails a job. The stage fails only when every block is empty.
    if (listed.length === 0) {
      const empty = { rows: [], sheetsTotal: 0, sheetsViewed: 0, coveredMs: 0 };
      return { kind: HighlightUnitOutcomeKind.DONE, result: empty, degraded: true };
    }
    const sheets = await this.openSheets(ctx.job.id, listed);
    if (sheets === null) {
      return {
        kind: HighlightUnitOutcomeKind.FAIL,
        errorCode: HighlightErrorCode.HIGHLIGHT_ASSET_MISSING,
        rewindTo: HighlightStage.SCAN,
      };
    }
    const material = await this.material(ctx, block);
    const charge = this.chargeFor(ctx, block, signal);
    const charged = await this.ports.charge
      .withFixedCharge(
        charge,
        async () => this.view(ctx, unit.unitKey, material, sheets, signal),
        // Only what was viewed is due: the whole price is held, the viewed share is settled.
        (viewed) =>
          highlightAnalyzedDueMicroUsd(
            charge.amountMicroUsd,
            viewed.coveredMs,
            block,
            ctx.job.durationMs,
          ),
      )
      // The charge port released the hold before it rethrew.
      .catch((error: unknown) => {
        if (error instanceof HighlightProviderRefusedError) return null;
        throw error;
      });
    if (charged === null) {
      return {
        kind: HighlightUnitOutcomeKind.FAIL,
        errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE,
        endsStage: true,
      };
    }
    if (charged.kind === HighlightChargeOutcomeKind.PAUSED) {
      return { kind: HighlightUnitOutcomeKind.PAUSE, reason: charged.reason };
    }
    return {
      kind: HighlightUnitOutcomeKind.DONE,
      result: charged.value,
      degraded: charged.value.sheetsViewed < charged.value.sheetsTotal,
    };
  }

  /** Replaces the unit's observation rows, in the transaction that finishes it. */
  async persist(tx: FencedTx, jobId: string, unitKey: string, stored: unknown): Promise<void> {
    const { rows } = highlightObserveUnitResultSchema.parse(stored);
    await this.repository.replaceObservations(tx, jobId, unitKey, rows);
  }

  /**
   * The block's whole price: its source minutes times the plan's price a minute. Over all blocks the
   * minutes add up to exactly ceil(source minutes), so the total never passes that.
   */
  private chargeFor(
    ctx: StageContext,
    block: HighlightAnalysisBlock,
    signal: AbortSignal,
  ): HighlightFixedCharge {
    const minutes = highlightBlockMinutes(block);
    return {
      idempotencyKey: highlightAnalysisChargeKey(ctx.job.id, block.startSec, block.endSec),
      jobId: ctx.job.id,
      userId: ctx.job.userId,
      kind: HighlightChargeKind.ANALYSIS,
      units: minutes,
      amountMicroUsd: BigInt(minutes) * BigInt(ctx.plan.priceMicroUsdPerSourceMinute),
      policyVersion: ctx.job.policyVersion,
      signal,
    };
  }

  /** The work inside the hold: the vision requests under the deadline, then the local events. */
  private async view(
    ctx: StageContext,
    unitKey: string,
    material: HighlightObserveMaterial,
    sheets: readonly HighlightReadableSheet[],
    signal: AbortSignal,
  ): Promise<HighlightObserveUnitResult> {
    const viewing = await this.viewer.view({
      ctx,
      unitKey,
      material,
      sheets,
      signal: AbortSignal.any([signal, AbortSignal.timeout(HIGHLIGHT_OBSERVE_DEADLINE_MS)]),
    });
    signal.throwIfAborted();
    return { ...viewing, rows: [...viewing.rows, ...this.localRows(unitKey, material)] };
  }

  /** What the local detectors measured, stored beside the model rows for CANDIDATES. */
  private localRows(
    unitKey: string,
    material: HighlightObserveMaterial,
  ): HighlightObservationRow[] {
    const events = [...material.hints];
    const first = events.at(0);
    if (first === undefined) return [];
    return [
      {
        unitKey: `${unitKey}#${HIGHLIGHT_LOCAL_ROW_SUFFIX}`,
        modelKey: HIGHLIGHT_LOCAL_MODEL_KEY,
        startMs: first.fromMs,
        endMs: Math.max(...events.map((event) => event.toMs)),
        summary: HIGHLIGHT_LOCAL_SUMMARY,
        events,
      },
    ];
  }

  /** Null when any listed sheet is gone: SCAN can write it once more. */
  private async openSheets(
    jobId: string,
    listed: readonly HighlightStoredSheet[],
  ): Promise<HighlightReadableSheet[] | null> {
    const stored = await this.ports.workspace.listAssets(jobId, HighlightAssetKind.FRAMES);
    const byPath = new Map(stored.map((asset) => [asset.relativePath, asset]));
    const sheets: HighlightReadableSheet[] = [];
    for (const sheet of listed) {
      const asset = byPath.get(sheet.relativePath);
      const path = asset === undefined ? null : await this.assets.open(asset);
      if (path === null) return null;
      sheets.push({
        path,
        bytes: Number(sheet.bytes),
        startMs: sheet.startMs,
        endMs: sheet.endMs,
      });
    }
    return sheets;
  }

  private async material(
    ctx: StageContext,
    block: HighlightAnalysisBlock,
  ): Promise<HighlightObserveMaterial> {
    const around = HIGHLIGHT_DETECT_RADIUS_SECONDS;
    const bucket = HIGHLIGHT_SIGNAL_BUCKET_SECONDS;
    const signals = readHighlightSignals(
      await this.repository.listSignalData(
        ctx.job.id,
        Math.floor(Math.max(0, block.startSec - around) / bucket),
        Math.floor((block.endSec + around) / bucket),
      ),
    );
    return {
      categories: ctx.job.categories,
      userNote: ctx.job.userNote,
      brief: ctx.job.contextBrief,
      speech: highlightSentenceLines(
        await this.repository.listSpeech(ctx.job.id, {
          startMs: block.startSec * 1_000,
          endMs: block.endSec * 1_000,
        }),
      ),
      hints: detectHighlightSignalEvents(signals, block.startSec, block.endSec),
    };
  }
}
