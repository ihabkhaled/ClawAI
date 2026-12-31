import { or } from '@prisma/orm-postgres/orm-client';
import { HIGHLIGHT_CLIP_EDITS_PER_CLIP, HighlightErrorCode } from '@claw/shared-types';
import { Injectable } from '@nestjs/common';

import { HighlightAssetKind } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  HIGHLIGHT_ACTIVE_CLIP_EDIT_STATUSES,
  HIGHLIGHT_ACTIVE_CLIP_EDITS_PER_USER,
} from '../constants/highlight-clip-edit.constants';
import type { HighlightNewClipEdit } from '../types/highlight-clip-records.types';

/** The API's side of the re-cuts (ADR-280): it queues them; the worker renders them. */
@Injectable()
export class HighlightClipEditRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Whether the job's source video is still there to cut from. */
  async hasSource(jobId: string, now: Date): Promise<boolean> {
    const count = (
      await this.prisma.orm.public.HighlightAsset.where({
        jobId,
        kind: HighlightAssetKind.SOURCE,
        deletedAt: null,
      })
        .where((asset) => or(asset.expiresAt.isNull(), asset.expiresAt.gt(now)))
        .aggregate((agg) => ({ total: agg.count() }))
    ).total;
    return count > 0;
  }

  /**
   * Queues one re-cut, under a per-user lock so two requests cannot both pass a limit. Returns the
   * code of the limit that refused it, or null when it was queued.
   */
  queue(edit: HighlightNewClipEdit): Promise<HighlightErrorCode | null> {
    return this.prisma.transaction(async (tx) => {
      await tx.execute(
        tx.raw.sql`SELECT pg_advisory_xact_lock(hashtext(${`highlight-clip-edit:${edit.userId}`}))`
          .affectedCount()
          .build(),
      );
      const { clipId, userId } = edit;
      const running = (
        await tx.orm.public.HighlightClipEdit.where({ clipId })
          .where((row) => row.status.in(HIGHLIGHT_ACTIVE_CLIP_EDIT_STATUSES))
          .aggregate((agg) => ({ total: agg.count() }))
      ).total;
      const mine = (
        await tx.orm.public.HighlightClipEdit.where({ userId })
          .where((row) => row.status.in(HIGHLIGHT_ACTIVE_CLIP_EDIT_STATUSES))
          .aggregate((agg) => ({ total: agg.count() }))
      ).total;
      if (running > 0 || mine >= HIGHLIGHT_ACTIVE_CLIP_EDITS_PER_USER) {
        return HighlightErrorCode.HIGHLIGHT_CLIP_EDIT_RUNNING;
      }
      const made = (
        await tx.orm.public.HighlightClipEdit.where({ clipId }).aggregate((agg) => ({
          total: agg.count(),
        }))
      ).total;
      if (made >= HIGHLIGHT_CLIP_EDITS_PER_CLIP)
        return HighlightErrorCode.HIGHLIGHT_CLIP_EDIT_LIMIT;
      const rendition = await tx.orm.public.HighlightRendition.where({ clipId }).aggregate(
        (agg) => ({ version: agg.max('renderVersion') }),
      );
      const earlier = await tx.orm.public.HighlightClipEdit.where({ clipId }).aggregate((agg) => ({
        version: agg.max('renderVersion'),
      }));
      const renderVersion = Math.max(rendition.version ?? 0, earlier.version ?? 0) + 1;
      await tx.orm.public.HighlightClipEdit.create({ ...edit, renderVersion, activeKey: clipId });
      return null;
    });
  }
}
