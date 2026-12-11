import { HIGHLIGHT_CLIP_EDITS_PER_CLIP, HighlightErrorCode } from '@claw/shared-types';
import { Injectable } from '@nestjs/common';

import { HighlightAssetKind, Prisma } from '../../../../generated/prisma';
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
    const count = await this.prisma.highlightAsset.count({
      where: {
        jobId,
        kind: HighlightAssetKind.SOURCE,
        deletedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
    });
    return count > 0;
  }

  /**
   * Queues one re-cut, under a per-user lock so two requests cannot both pass a limit. Returns the
   * code of the limit that refused it, or null when it was queued.
   */
  queue(edit: HighlightNewClipEdit): Promise<HighlightErrorCode | null> {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`highlight-clip-edit:${edit.userId}`}))`,
      );
      const { clipId, userId } = edit;
      const running = await tx.highlightClipEdit.count({
        where: { clipId, status: { in: HIGHLIGHT_ACTIVE_CLIP_EDIT_STATUSES } },
      });
      const mine = await tx.highlightClipEdit.count({
        where: { userId, status: { in: HIGHLIGHT_ACTIVE_CLIP_EDIT_STATUSES } },
      });
      if (running > 0 || mine >= HIGHLIGHT_ACTIVE_CLIP_EDITS_PER_USER) {
        return HighlightErrorCode.HIGHLIGHT_CLIP_EDIT_RUNNING;
      }
      const made = await tx.highlightClipEdit.count({ where: { clipId } });
      if (made >= HIGHLIGHT_CLIP_EDITS_PER_CLIP)
        return HighlightErrorCode.HIGHLIGHT_CLIP_EDIT_LIMIT;
      const [rendition, earlier] = await Promise.all([
        tx.highlightRendition.aggregate({ where: { clipId }, _max: { renderVersion: true } }),
        tx.highlightClipEdit.aggregate({ where: { clipId }, _max: { renderVersion: true } }),
      ]);
      const renderVersion =
        Math.max(rendition._max.renderVersion ?? 0, earlier._max.renderVersion ?? 0) + 1;
      await tx.highlightClipEdit.create({ data: { ...edit, renderVersion, activeKey: clipId } });
      return null;
    });
  }
}
