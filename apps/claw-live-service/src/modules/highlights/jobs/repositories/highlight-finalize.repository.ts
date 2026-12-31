import { and } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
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
  async listClips(tx: FencedTx, jobId: string): Promise<HighlightFinalizeClip[]> {
    return tx.orm.public.HighlightClip.where({ jobId })
      .select('id', 'rank', 'status', 'errorCode')
      .include('renditions', (renditions) => renditions.select('status'))
      .all();
  }

  async applyStatuses(
    tx: FencedTx,
    changes: readonly HighlightFinalizeStatusChange[],
  ): Promise<void> {
    for (const { id, status, errorCode } of changes) {
      requireRow(
        await tx.orm.public.HighlightClip.where({ id }).updateFirst({ status, errorCode }),
        'HighlightClip',
      );
    }
  }

  /** Nothing renders after FINALIZE: a rendition still waiting has failed. */
  async failUnfinishedRenditions(tx: FencedTx, jobId: string, errorCode: string): Promise<void> {
    await tx.orm.public.HighlightRendition.where((rendition) =>
      and(
        rendition.clip.some({ jobId }),
        rendition.status.in([HighlightRenditionStatus.PENDING, HighlightRenditionStatus.RENDERING]),
      ),
    ).updateAndCount({ status: HighlightRenditionStatus.FAILED, errorCode });
  }

  /** (jobId, rank) is unique, so the moved clips are parked on unused numbers first. */
  async applyRanks(tx: FencedTx, changes: readonly HighlightFinalizeRankChange[]): Promise<void> {
    for (const [index, change] of changes.entries()) {
      requireRow(
        await tx.orm.public.HighlightClip.where({ id: change.id }).updateFirst({
          rank: -(HIGHLIGHT_RANK_PARKING_OFFSET + index),
        }),
        'HighlightClip',
      );
    }
    for (const change of changes) {
      requireRow(
        await tx.orm.public.HighlightClip.where({ id: change.id }).updateFirst({
          rank: change.rank,
        }),
        'HighlightClip',
      );
    }
  }
}
