import { and } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import {
  HighlightClipStatus,
  type HighlightRenditionCreateInput,
  HighlightRenditionStatus,
} from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { InputJsonValue } from '../../contracts/types/highlight-json.types';
import type { FencedTx } from '../../contracts/types/highlight-stage.types';
import { HIGHLIGHT_CAPTION_MAX_LINES } from '../constants/highlight-caption-text.constants';
import {
  HIGHLIGHT_GONE_CLIP_STATUSES,
  HIGHLIGHT_GONE_RENDITION_STATUSES,
  HIGHLIGHT_RENDER_CLIP_FIELDS,
} from '../constants/highlight-render-query.constants';
import type {
  HighlightClaimedRendition,
  HighlightClaimRequest,
  HighlightRenderableClip,
  HighlightRenditionReady,
  HighlightTranscriptLine,
} from '../types/highlight-render-records.types';
import type { HighlightCutRange } from '../types/highlight-render.types';

/**
 * RENDER's reads and writes. A write takes the engine's fenced transaction and starts by locking
 * the clip row with a conditional update, so a deletion either happens first (and the write is
 * refused) or waits and then marks what was written as deleted. A removed clip is never revived.
 */
@Injectable()
export class HighlightRenderRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The clips to render, best first. */
  async listRenderableClips(jobId: string): Promise<HighlightRenderableClip[]> {
    return this.prisma.orm.public.HighlightClip.where({ jobId })
      .where((clip) => clip.status.notIn([...HIGHLIGHT_GONE_CLIP_STATUSES]))
      .select('id')
      .orderBy((clip) => clip.rank.asc())
      .all();
  }

  /** The transcript lines that overlap the cut, in order. */
  async listTranscript(jobId: string, cut: HighlightCutRange): Promise<HighlightTranscriptLine[]> {
    return this.prisma.orm.public.HighlightTranscriptSegment.where({ jobId })
      .where((segment) =>
        and(segment.startMs.lt(cut.startMs + cut.durationMs), segment.endMs.gt(cut.startMs)),
      )
      .select('startMs', 'endMs', 'text', 'language', 'pauses', 'wordStops')
      .orderBy((segment) => segment.startMs.asc())
      .limit(HIGHLIGHT_CAPTION_MAX_LINES)
      .all();
  }

  async isClipAlive(jobId: string, clipId: string): Promise<boolean> {
    const count = (
      await this.prisma.orm.public.HighlightClip.where({ id: clipId, jobId })
        .where((clip) => clip.status.notIn([...HIGHLIGHT_GONE_CLIP_STATUSES]))
        .aggregate((agg) => ({ total: agg.count() }))
    ).total;
    return count > 0;
  }

  /** False when the clip is gone. Holds the clip row until the transaction ends. */
  async lockLiveClip(tx: FencedTx, jobId: string, clipId: string): Promise<boolean> {
    const result = await tx.orm.public.HighlightClip.where({ id: clipId, jobId })
      .where((clip) => clip.status.notIn([...HIGHLIGHT_GONE_CLIP_STATUSES]))
      .updateAndCount({ updatedAt: new Date() });
    return result === 1;
  }

  /** The clip and its rendition, marked as rendering; null when either was removed. */
  async claimRendition(
    tx: FencedTx,
    request: HighlightClaimRequest,
  ): Promise<HighlightClaimedRendition | null> {
    const { jobId, clipId, aspect, renderVersion } = request;
    if (!(await this.lockLiveClip(tx, jobId, clipId))) return null;
    await tx.orm.public.HighlightClip.where({
      id: clipId,
      status: HighlightClipStatus.PENDING,
    }).updateAndCount({ status: HighlightClipStatus.RENDERING });
    const clip = await tx.orm.public.HighlightClip.where({ id: clipId, jobId })
      .select(...HIGHLIGHT_RENDER_CLIP_FIELDS)
      .first();
    if (clip === null) return null;
    const rendition = await tx.orm.public.HighlightRendition.select('id', 'status').upsert({
      create: { clipId, aspect, renderVersion, status: HighlightRenditionStatus.RENDERING },
      update: {},
      conflictOn: ['clipId', 'aspect', 'renderVersion'],
    });
    if (HIGHLIGHT_GONE_RENDITION_STATUSES.includes(rendition.status)) return null;
    await tx.orm.public.HighlightRendition.where({ id: rendition.id })
      .where((row) => row.status.neq(HighlightRenditionStatus.READY))
      .updateAndCount({ status: HighlightRenditionStatus.RENDERING, errorCode: null });
    return { clip, renditionId: rendition.id };
  }

  /** A rendition that will not be retried. A removed one stays removed. */
  async failRendition(tx: FencedTx, renditionId: string, errorCode: string): Promise<void> {
    await tx.orm.public.HighlightRendition.where({ id: renditionId })
      .where((rendition) => rendition.status.notIn([...HIGHLIGHT_GONE_RENDITION_STATUSES]))
      .updateAndCount({ status: HighlightRenditionStatus.FAILED, errorCode });
  }

  /** False when the rendition was removed meanwhile: nothing is written then. */
  async markRenditionReady(tx: FencedTx, ready: HighlightRenditionReady): Promise<boolean> {
    const { renditionId, ...data } = ready;
    const result = await tx.orm.public.HighlightRendition.where({ id: renditionId })
      .where((rendition) => rendition.status.notIn([...HIGHLIGHT_GONE_RENDITION_STATUSES]))
      .updateAndCount({ ...data, status: HighlightRenditionStatus.READY, errorCode: null });
    return result === 1;
  }

  /** A re-cut's finished file. Call only while holding the clip (`lockLiveClip`). */
  async createReadyRendition(
    tx: FencedTx,
    rendition: HighlightRenditionCreateInput,
  ): Promise<void> {
    await tx.orm.public.HighlightRendition.create(rendition);
  }

  /** Call only while holding the clip (`lockLiveClip`). */
  async saveCaptions(tx: FencedTx, clipId: string, captions: InputJsonValue): Promise<void> {
    await tx.orm.public.HighlightClip.where({ id: clipId })
      .where((clip) => clip.status.notIn([...HIGHLIGHT_GONE_CLIP_STATUSES]))
      .updateAndCount({ captions });
  }
}
