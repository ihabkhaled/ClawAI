import { Injectable } from '@nestjs/common';

import {
  HighlightClipStatus,
  HighlightRenditionStatus,
  type Prisma,
} from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { FencedTx } from '../../contracts/types/highlight-stage.types';
import { HIGHLIGHT_CAPTION_MAX_LINES } from '../constants/highlight-caption-text.constants';
import {
  HIGHLIGHT_GONE_CLIP_STATUSES,
  HIGHLIGHT_GONE_RENDITION_STATUSES,
  HIGHLIGHT_RENDER_CLIP_SELECT,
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
  listRenderableClips(jobId: string): Promise<HighlightRenderableClip[]> {
    return this.prisma.highlightClip.findMany({
      where: { jobId, status: { notIn: [...HIGHLIGHT_GONE_CLIP_STATUSES] } },
      orderBy: { rank: 'asc' },
      select: { id: true },
    });
  }

  /** The transcript lines that overlap the cut, in order. */
  listTranscript(jobId: string, cut: HighlightCutRange): Promise<HighlightTranscriptLine[]> {
    return this.prisma.highlightTranscriptSegment.findMany({
      where: {
        jobId,
        startMs: { lt: cut.startMs + cut.durationMs },
        endMs: { gt: cut.startMs },
      },
      orderBy: { startMs: 'asc' },
      take: HIGHLIGHT_CAPTION_MAX_LINES,
      select: {
        startMs: true,
        endMs: true,
        text: true,
        language: true,
        pauses: true,
        wordStops: true,
      },
    });
  }

  async isClipAlive(jobId: string, clipId: string): Promise<boolean> {
    const count = await this.prisma.highlightClip.count({
      where: { id: clipId, jobId, status: { notIn: [...HIGHLIGHT_GONE_CLIP_STATUSES] } },
    });
    return count > 0;
  }

  /** False when the clip is gone. Holds the clip row until the transaction ends. */
  async lockLiveClip(tx: FencedTx, jobId: string, clipId: string): Promise<boolean> {
    const result = await tx.highlightClip.updateMany({
      where: { id: clipId, jobId, status: { notIn: [...HIGHLIGHT_GONE_CLIP_STATUSES] } },
      data: { updatedAt: new Date() },
    });
    return result.count === 1;
  }

  /** The clip and its rendition, marked as rendering; null when either was removed. */
  async claimRendition(
    tx: FencedTx,
    request: HighlightClaimRequest,
  ): Promise<HighlightClaimedRendition | null> {
    const { jobId, clipId, aspect, renderVersion } = request;
    if (!(await this.lockLiveClip(tx, jobId, clipId))) return null;
    await tx.highlightClip.updateMany({
      where: { id: clipId, status: HighlightClipStatus.PENDING },
      data: { status: HighlightClipStatus.RENDERING },
    });
    const clip = await tx.highlightClip.findFirst({
      where: { id: clipId, jobId },
      select: HIGHLIGHT_RENDER_CLIP_SELECT,
    });
    if (clip === null) return null;
    const rendition = await tx.highlightRendition.upsert({
      where: { clipId_aspect_renderVersion: { clipId, aspect, renderVersion } },
      create: { clipId, aspect, renderVersion, status: HighlightRenditionStatus.RENDERING },
      update: {},
      select: { id: true, status: true },
    });
    if (HIGHLIGHT_GONE_RENDITION_STATUSES.includes(rendition.status)) return null;
    await tx.highlightRendition.updateMany({
      where: { id: rendition.id, status: { not: HighlightRenditionStatus.READY } },
      data: { status: HighlightRenditionStatus.RENDERING, errorCode: null },
    });
    return { clip, renditionId: rendition.id };
  }

  /** A rendition that will not be retried. A removed one stays removed. */
  async failRendition(tx: FencedTx, renditionId: string, errorCode: string): Promise<void> {
    await tx.highlightRendition.updateMany({
      where: { id: renditionId, status: { notIn: [...HIGHLIGHT_GONE_RENDITION_STATUSES] } },
      data: { status: HighlightRenditionStatus.FAILED, errorCode },
    });
  }

  /** False when the rendition was removed meanwhile: nothing is written then. */
  async markRenditionReady(tx: FencedTx, ready: HighlightRenditionReady): Promise<boolean> {
    const { renditionId, ...data } = ready;
    const result = await tx.highlightRendition.updateMany({
      where: { id: renditionId, status: { notIn: [...HIGHLIGHT_GONE_RENDITION_STATUSES] } },
      data: { ...data, status: HighlightRenditionStatus.READY, errorCode: null },
    });
    return result.count === 1;
  }

  /** A re-cut's finished file. Call only while holding the clip (`lockLiveClip`). */
  async createReadyRendition(
    tx: FencedTx,
    rendition: Prisma.HighlightRenditionUncheckedCreateInput,
  ): Promise<void> {
    await tx.highlightRendition.create({ data: rendition });
  }

  /** Call only while holding the clip (`lockLiveClip`). */
  async saveCaptions(tx: FencedTx, clipId: string, captions: Prisma.InputJsonValue): Promise<void> {
    await tx.highlightClip.updateMany({
      where: { id: clipId, status: { notIn: [...HIGHLIGHT_GONE_CLIP_STATUSES] } },
      data: { captions },
    });
  }
}
