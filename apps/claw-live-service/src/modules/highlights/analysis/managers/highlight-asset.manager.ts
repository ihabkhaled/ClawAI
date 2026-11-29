import { Injectable } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightAssetKind } from '../../../../generated/prisma';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightAssetRef } from '../../contracts/types/highlight-media.types';
import { HighlightAnalysisPortsService } from '../services/highlight-analysis-ports.service';

/** Opening the files of a job. A missing or corrupt one is an answer, not a crash. */
@Injectable()
export class HighlightAssetManager {
  constructor(private readonly ports: HighlightAnalysisPortsService) {}

  /** The downloaded source, or null when it is gone: ACQUIRE can fetch it once more. */
  async sourcePath(jobId: string): Promise<string | null> {
    const asset = await this.ports.workspace.findAsset(jobId, HighlightAssetKind.SOURCE);
    return asset === null ? null : this.open(asset);
  }

  /** The path of an asset, or null when the file is missing or no longer matches its size. */
  async open(asset: HighlightAssetRef): Promise<string | null> {
    try {
      return await this.ports.workspace.openAsset(asset);
    } catch (error: unknown) {
      const missing =
        error instanceof HighlightError &&
        error.code === HighlightErrorCode.HIGHLIGHT_ASSET_MISSING;
      if (missing) return null;
      throw error;
    }
  }
}
