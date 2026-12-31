import { withRelation } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { FencedTx } from '../../contracts/types/highlight-stage.types';
import {
  HIGHLIGHT_COPY_CLIP_FIELDS,
  HIGHLIGHT_COPY_GONE_CLIP_STATUSES,
} from '../constants/highlight-copy-query.constants';
import type { HighlightClipCopy, HighlightCopyClip } from '../types/highlight-copy.types';

/** What COPY reads and writes. It never touches a clip the user edited or removed. */
@Injectable()
export class HighlightCopyRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The clips that still exist, best first. */
  async listClips(jobId: string): Promise<HighlightCopyClip[]> {
    const rows = await this.prisma.orm.public.HighlightClip.where({ jobId })
      .select(...HIGHLIGHT_COPY_CLIP_FIELDS)
      .include('candidate', (candidate) => candidate.select('reason'))
      .where((clip) => clip.status.notIn([...HIGHLIGHT_COPY_GONE_CLIP_STATUSES]))
      .orderBy((clip) => clip.rank.asc())
      .all();
    return rows.map((row) => withRelation(row, 'candidate'));
  }

  async findClip(jobId: string, clipId: string): Promise<HighlightCopyClip | null> {
    const row = await this.prisma.orm.public.HighlightClip.where({ id: clipId, jobId })
      .select(...HIGHLIGHT_COPY_CLIP_FIELDS)
      .include('candidate', (candidate) => candidate.select('reason'))
      .first();
    return row === null ? null : withRelation(row, 'candidate');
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
    const result = await tx.orm.public.HighlightClip.where({
      id: clipId,
      jobId,
      editedByUser: false,
    })
      .where((clip) => clip.status.notIn([...HIGHLIGHT_COPY_GONE_CLIP_STATUSES]))
      .updateAndCount((clip, { fns }) => ({
        ...copy,
        language,
        copyVersion: fns.add(clip.copyVersion, 1),
      }));
    return result === 1;
  }
}
