import { Injectable } from '@nestjs/common';

import { HighlightRenditionStatus } from '../../../../generated/prisma';
import type { FencedTx } from '../../contracts/types/highlight-stage.types';
import { HIGHLIGHT_RANK_PARKING_OFFSET } from '../constants/highlight-finalize.constants';
import type {
  HighlightFinalizeClip,
  HighlightFinalizeRankChange,
  HighlightFinalizeStatusChange,
} from '../types/highlight-finalize.types';

/** FINALIZE's writes. Every method takes the engine's fenced transaction. */
@Injectable()
export class HighlightFinalizeRepository {
  listClips(tx: FencedTx, jobId: string): Promise<HighlightFinalizeClip[]> {
    return tx.highlightClip.findMany({
      where: { jobId },
      select: {
        id: true,
        rank: true,
        status: true,
        errorCode: true,
        renditions: { select: { status: true } },
      },
    });
  }

  async applyStatuses(
    tx: FencedTx,
    changes: readonly HighlightFinalizeStatusChange[],
  ): Promise<void> {
    for (const { id, status, errorCode } of changes) {
      await tx.highlightClip.update({ where: { id }, data: { status, errorCode } });
    }
  }

  /** Nothing renders after FINALIZE: a rendition still waiting has failed. */
  async failUnfinishedRenditions(tx: FencedTx, jobId: string, errorCode: string): Promise<void> {
    await tx.highlightRendition.updateMany({
      where: {
        clip: { jobId },
        status: { in: [HighlightRenditionStatus.PENDING, HighlightRenditionStatus.RENDERING] },
      },
      data: { status: HighlightRenditionStatus.FAILED, errorCode },
    });
  }

  /** (jobId, rank) is unique, so the moved clips are parked on unused numbers first. */
  async applyRanks(tx: FencedTx, changes: readonly HighlightFinalizeRankChange[]): Promise<void> {
    for (const [index, change] of changes.entries()) {
      await tx.highlightClip.update({
        where: { id: change.id },
        data: { rank: -(HIGHLIGHT_RANK_PARKING_OFFSET + index) },
      });
    }
    for (const change of changes) {
      await tx.highlightClip.update({ where: { id: change.id }, data: { rank: change.rank } });
    }
  }
}
