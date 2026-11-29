import { Injectable, Logger } from '@nestjs/common';

import { HighlightAssetKind } from '../../../../generated/prisma';
import { HighlightAnalysisFilesAdapter } from '../../analysis/adapters/highlight-analysis-files.adapter';
import { highlightScanSheetsSchema } from '../../analysis/schemas/highlight-analysis-unit.schema';
import {
  HIGHLIGHT_MODEL_MAX_IMAGE_BYTES,
  HIGHLIGHT_MODEL_MAX_TOTAL_IMAGE_BYTES,
} from '../../contracts/constants/highlight-limits.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightAssetRef } from '../../contracts/types/highlight-media.types';
import {
  HIGHLIGHT_JPEG_SIGNATURE_HEX,
  HIGHLIGHT_JUDGE_MAX_IMAGES,
} from '../constants/highlight-judge.constants';
import { HighlightSelectionRepository } from '../repositories/highlight-selection.repository';
import { HighlightSelectionPortsService } from '../services/highlight-selection-ports.service';
import type {
  HighlightJudgeImage,
  HighlightStoredCandidate,
  HighlightStoredSweepSheet,
} from '../types/highlight-selection.types';

/**
 * The frames a vision judge sees: for each candidate of its batch, the sweep sheet that holds the
 * payoff. A sheet that is gone, too large or not a JPEG is left out, and that candidate's frames
 * are then not confirmed by this judge.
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
    const stored = await this.ports.workspace.listAssets(jobId, HighlightAssetKind.FRAMES);
    const assets = new Map(stored.map((asset) => [asset.relativePath, asset]));
    const images: HighlightJudgeImage[] = [];
    let total = 0;
    for (const candidate of candidates.slice(0, HIGHLIGHT_JUDGE_MAX_IMAGES)) {
      const sheet = sheets.find(
        (item) => candidate.payoffMs >= item.startMs && candidate.payoffMs < item.endMs,
      );
      const asset = sheet === undefined ? undefined : assets.get(sheet.relativePath);
      if (sheet === undefined || asset === undefined) continue;
      const bytes = await this.read(asset);
      if (bytes === null || total + bytes.length > HIGHLIGHT_MODEL_MAX_TOTAL_IMAGE_BYTES) continue;
      total += bytes.length;
      images.push({
        candidateKey: candidate.candidateKey,
        base64: bytes.toString('base64'),
        startMs: sheet.startMs,
        endMs: sheet.endMs,
      });
    }
    if (images.length < candidates.length) {
      this.logger.warn(
        `frames missing for some candidates jobId=${jobId} sent=${String(images.length)}/${String(candidates.length)}`,
      );
    }
    return images;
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
