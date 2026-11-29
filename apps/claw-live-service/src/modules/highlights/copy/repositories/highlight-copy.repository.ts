import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { FencedTx } from '../../contracts/types/highlight-stage.types';
import {
  HIGHLIGHT_COPY_CLIP_SELECT,
  HIGHLIGHT_COPY_GONE_CLIP_STATUSES,
} from '../constants/highlight-copy-query.constants';
import type { HighlightClipCopy, HighlightCopyClip } from '../types/highlight-copy.types';

/** What COPY reads and writes. It never touches a clip the user edited or removed. */
@Injectable()
export class HighlightCopyRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The clips that still exist, best first. */
  listClips(jobId: string): Promise<HighlightCopyClip[]> {
    return this.prisma.highlightClip.findMany({
      where: { jobId, status: { notIn: [...HIGHLIGHT_COPY_GONE_CLIP_STATUSES] } },
      orderBy: { rank: 'asc' },
      select: HIGHLIGHT_COPY_CLIP_SELECT,
    });
  }

  findClip(jobId: string, clipId: string): Promise<HighlightCopyClip | null> {
    return this.prisma.highlightClip.findFirst({
      where: { id: clipId, jobId },
      select: HIGHLIGHT_COPY_CLIP_SELECT,
    });
  }

  /**
   * Writes only while the user has not edited the text and the clip exists: the condition is part
   * of the update, so an edit made while the model was writing is never overwritten. The version
   * moves on, so an editor open on the old text gets a conflict instead of silently losing it.
   */
  async saveCopy(
    tx: FencedTx,
    jobId: string,
    clipId: string,
    copy: HighlightClipCopy,
    language: string,
  ): Promise<boolean> {
    const result = await tx.highlightClip.updateMany({
      where: {
        id: clipId,
        jobId,
        editedByUser: false,
        status: { notIn: [...HIGHLIGHT_COPY_GONE_CLIP_STATUSES] },
      },
      data: { ...copy, language, copyVersion: { increment: 1 } },
    });
    return result.count === 1;
  }
}
