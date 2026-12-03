import { Injectable } from '@nestjs/common';
import type { HighlightErrorCode } from '@claw/shared-types';

import { HighlightClipStatus, HighlightJobStatus } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { highlightLiveResultsWhere } from '../../contracts/utilities/highlight-result-retention.utility';
import {
  HIGHLIGHT_AUTO_JOB_SELECT,
  HIGHLIGHT_PUBLISH_CLIP_SELECT,
} from '../constants/highlight-publication-select.constants';
import type {
  HighlightAutoJobRow,
  HighlightPublishClipRow,
} from '../types/highlight-publication.types';
import type { HighlightUploadFile } from '../types/highlight-upload.types';

/** What publishing reads of jobs, clips and files. It writes only the proven source channel and the auto-upload note of a job. */
@Injectable()
export class HighlightPublishSourceRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** A clip reached only through a job its caller owns and is not deleting. */
  findOwnedClip(userId: string, clipId: string): Promise<HighlightPublishClipRow | null> {
    return this.prisma.highlightClip.findFirst({
      where: {
        id: clipId,
        status: { not: HighlightClipStatus.DELETED },
        job: { userId, status: { not: HighlightJobStatus.DELETING } },
      },
      select: HIGHLIGHT_PUBLISH_CLIP_SELECT,
    });
  }

  /** Records the channel that was proven to own a YouTube-link source (ADR-258). */
  async recordSourceChannel(jobId: string, channelId: string): Promise<void> {
    await this.prisma.highlightJob.updateMany({
      where: { id: jobId },
      data: { sourceChannelId: channelId },
    });
  }

  /** Records why a creation-time auto-upload sent nothing: an error code, never a link or an id (ADR-260). */
  async recordAutoUploadNote(jobId: string, code: HighlightErrorCode): Promise<void> {
    await this.prisma.highlightJob.updateMany({
      where: { id: jobId },
      data: { autoUploadNote: code },
    });
  }

  async ownsJob(userId: string, jobId: string): Promise<boolean> {
    const count = await this.prisma.highlightJob.count({
      where: { id: jobId, userId, status: { not: HighlightJobStatus.DELETING } },
    });
    return count > 0;
  }

  listJobClips(userId: string, jobId: string): Promise<HighlightPublishClipRow[]> {
    return this.prisma.highlightClip.findMany({
      where: {
        jobId,
        status: { not: HighlightClipStatus.DELETED },
        job: { userId, status: { not: HighlightJobStatus.DELETING } },
      },
      orderBy: { rank: 'asc' },
      select: HIGHLIGHT_PUBLISH_CLIP_SELECT,
    });
  }

  findAutoJob(jobId: string): Promise<HighlightAutoJobRow | null> {
    return this.prisma.highlightJob.findUnique({
      where: { id: jobId },
      select: HIGHLIGHT_AUTO_JOB_SELECT,
    });
  }

  /** The rendered file of one job, while it exists and the job's results may still be read. */
  async findVideoFile(jobId: string, assetId: string): Promise<HighlightUploadFile | null> {
    const asset = await this.prisma.highlightAsset.findFirst({
      where: { id: assetId, jobId, deletedAt: null, job: highlightLiveResultsWhere(new Date()) },
      select: { relativePath: true, bytes: true },
    });
    return asset === null
      ? null
      : { relativePath: asset.relativePath, totalBytes: Number(asset.bytes) };
  }
}
