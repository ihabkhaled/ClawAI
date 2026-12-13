import { HighlightStage } from '@claw/shared-types';
import { Injectable, Logger } from '@nestjs/common';

import { HighlightAssetKind, HighlightWorkUnitStatus } from '../../../../generated/prisma';
import { HighlightAnalysisFilesAdapter } from '../../analysis/adapters/highlight-analysis-files.adapter';
import { highlightScanSheetsSchema } from '../../analysis/schemas/highlight-analysis-unit.schema';
import {
  HIGHLIGHT_MODEL_MAX_IMAGE_BYTES,
  HIGHLIGHT_MODEL_MAX_TOTAL_IMAGE_BYTES,
} from '../../contracts/constants/highlight-limits.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightAssetRef } from '../../contracts/types/highlight-media.types';
import {
  HIGHLIGHT_LOOK_UNIT_PREFIX,
  HIGHLIGHT_SWEEP_SHEET_FRAMES,
} from '../constants/highlight-close-look.constants';
import {
  HIGHLIGHT_JPEG_SIGNATURE_HEX,
  HIGHLIGHT_JUDGE_BATCH_SIZE,
  HIGHLIGHT_JUDGE_MAX_IMAGES,
} from '../constants/highlight-judge.constants';
import { highlightLookResultSchema } from '../schemas/highlight-selection-unit.schema';
import { HighlightSelectionRepository } from '../repositories/highlight-selection.repository';
import { HighlightSelectionPortsService } from '../services/highlight-selection-ports.service';
import type {
  HighlightJudgeImage,
  HighlightStoredCandidate,
  HighlightStoredLook,
  HighlightStoredSweepSheet,
} from '../types/highlight-selection.types';

/**
 * The frames a vision judge sees: for each candidate of its batch, the sweep sheet that holds the
 * payoff and the candidate's own close-look sheet (8 frames from its start to its end, ADR-237
 * amendment 2026-12-13). A sheet that is gone, too large, not a JPEG or no longer the candidate's own is
 * left out; a candidate left with no image is then not confirmed by this judge, and one left with the
 * sweep sheet only is judged as before.
 */
@Injectable()
export class HighlightJudgeImageManager {
  private readonly logger = new Logger(HighlightJudgeImageManager.name);

  constructor(
    private readonly repository: HighlightSelectionRepository,
    private readonly ports: HighlightSelectionPortsService,
    private readonly files: HighlightAnalysisFilesAdapter,
  ) {}

  async load(
    jobId: string,
    candidates: readonly HighlightStoredCandidate[],
  ): Promise<HighlightJudgeImage[]> {
    const sheets = await this.sheets(jobId);
    const looks = await this.looks(jobId);
    const stored = await this.ports.workspace.listAssets(jobId, HighlightAssetKind.FRAMES);
    const assets = new Map(stored.map((asset) => [asset.relativePath, asset]));
    const images: HighlightJudgeImage[] = [];
    let total = 0;
    const add = async (
      candidate: HighlightStoredCandidate,
      kind: HighlightJudgeImage['kind'],
      sheet: { startMs: number; endMs: number; relativePath: string; frames: number } | undefined,
    ): Promise<void> => {
      const asset = sheet === undefined ? undefined : assets.get(sheet.relativePath);
      if (sheet === undefined || asset === undefined) return;
      if (images.length >= HIGHLIGHT_JUDGE_MAX_IMAGES) return;
      const bytes = await this.read(asset);
      if (bytes === null || total + bytes.length > HIGHLIGHT_MODEL_MAX_TOTAL_IMAGE_BYTES) return;
      total += bytes.length;
      images.push({
        candidateKey: candidate.candidateKey,
        base64: bytes.toString('base64'),
        startMs: sheet.startMs,
        endMs: sheet.endMs,
        kind,
        frames: sheet.frames,
      });
    };
    for (const candidate of candidates.slice(0, HIGHLIGHT_JUDGE_BATCH_SIZE)) {
      const sweep = sheets.find(
        (item) => candidate.payoffMs >= item.startMs && candidate.payoffMs < item.endMs,
      );
      await add(
        candidate,
        'sweep',
        sweep === undefined ? undefined : { ...sweep, frames: HIGHLIGHT_SWEEP_SHEET_FRAMES },
      );
      // Only a sheet cut for this very span: a candidate whose cut changed since has no close look.
      const look = looks.get(candidate.candidateKey);
      const isOwn = look?.startMs === candidate.startMs && look.endMs === candidate.endMs;
      await add(candidate, 'look', isOwn ? look : undefined);
    }
    const imaged = new Set(images.map((image) => image.candidateKey)).size;
    if (imaged < candidates.length) {
      this.logger.warn(
        `frames missing for some candidates jobId=${jobId} sent=${String(imaged)}/${String(candidates.length)}`,
      );
    }
    return images;
  }

  /** The close-look sheets the CANDIDATES units cut, by candidate. */
  private async looks(jobId: string): Promise<Map<string, HighlightStoredLook>> {
    const units = await this.repository.listStageUnits(jobId, HighlightStage.CANDIDATES);
    const looks = new Map<string, HighlightStoredLook>();
    for (const unit of units) {
      if (!unit.unitKey.startsWith(HIGHLIGHT_LOOK_UNIT_PREFIX)) continue;
      if (unit.status !== HighlightWorkUnitStatus.DONE) continue;
      const parsed = highlightLookResultSchema.safeParse(unit.result);
      if (parsed.success) for (const look of parsed.data.looks) looks.set(look.candidateKey, look);
    }
    return looks;
  }

  private async sheets(jobId: string): Promise<HighlightStoredSweepSheet[]> {
    const results = await this.repository.listScanResults(jobId);
    return results.flatMap((result) => {
      const parsed = highlightScanSheetsSchema.safeParse(result);
      return parsed.success ? parsed.data.sheets : [];
    });
  }

  private async read(asset: HighlightAssetRef): Promise<Buffer | null> {
    let path: string;
    try {
      path = await this.ports.workspace.openAsset(asset);
    } catch (error: unknown) {
      if (error instanceof HighlightError) return null;
      throw error;
    }
    const bytes = await this.files.readBounded(path, HIGHLIGHT_MODEL_MAX_IMAGE_BYTES);
    return bytes?.subarray(0, 3).toString('hex') === HIGHLIGHT_JPEG_SIGNATURE_HEX ? bytes : null;
  }
}
