import { and } from '@prisma/orm-postgres/orm-client';
import { withRelation } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import type { HighlightErrorCode } from '@claw/shared-types';

import {
  HighlightClipStatus,
  HighlightJobStatus,
  HighlightRenditionStatus,
} from '../../../../generated/prisma';
import { type PrismaModels } from '../../../../generated/prisma/client';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { highlightLiveResultsCondition } from '../../contracts/utilities/highlight-result-retention.utility';
import {
  HIGHLIGHT_AUTO_JOB_COLUMNS,
  HIGHLIGHT_PUBLISH_CLIP_COLUMNS,
  HIGHLIGHT_PUBLISH_DEADLINE_COLUMNS,
  HIGHLIGHT_PUBLISH_RENDITION_COLUMNS,
  HIGHLIGHT_PUBLISH_SOURCE_COLUMNS,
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
  async findOwnedClip(userId: string, clipId: string): Promise<HighlightPublishClipRow | null> {
    const [row] = await this.ownedClipRows(
      userId,
      this.prisma.orm.public.HighlightClip.where({ id: clipId }).limit(1),
    );
    return row ?? null;
  }

  /** Records the channel that was proven to own a YouTube-link source (ADR-258). */
  async recordSourceChannel(jobId: string, channelId: string): Promise<void> {
    await this.prisma.orm.public.HighlightJob.where({ id: jobId }).updateAndCount({
      sourceChannelId: channelId,
    });
  }

  /** Records why a creation-time auto-upload sent nothing: an error code, never a link or an id (ADR-260). */
  async recordAutoUploadNote(jobId: string, code: HighlightErrorCode): Promise<void> {
    await this.prisma.orm.public.HighlightJob.where({ id: jobId }).updateAndCount({
      autoUploadNote: code,
    });
  }

  async ownsJob(userId: string, jobId: string): Promise<boolean> {
    const count = (
      await this.prisma.orm.public.HighlightJob.where({ id: jobId, userId })
        .where((job) => job.status.neq(HighlightJobStatus.DELETING))
        .aggregate((agg) => ({ total: agg.count() }))
    ).total;
    return count > 0;
  }

  async listJobClips(userId: string, jobId: string): Promise<HighlightPublishClipRow[]> {
    return this.ownedClipRows(
      userId,
      this.prisma.orm.public.HighlightClip.where({ jobId }).orderBy((clip) => clip.rank.asc()),
    );
  }

  findAutoJob(jobId: string): Promise<HighlightAutoJobRow | null> {
    return (
      this.prisma.orm.public.HighlightJob.where({ id: jobId })
        .select(...HIGHLIGHT_AUTO_JOB_COLUMNS)
        // The explanation decides whether a clip may upload by itself.
        .include('clips', (clips) =>
          clips
            .where((clip) => clip.status.eq(HighlightClipStatus.READY))
            .orderBy((clip) => clip.rank.asc())
            .select(...HIGHLIGHT_PUBLISH_CLIP_COLUMNS, 'explanation')
            .include('renditions', (renditions) =>
              renditions
                .where((rendition) => rendition.status.eq(HighlightRenditionStatus.READY))
                .orderBy((rendition) => rendition.renderVersion.desc())
                .select(...HIGHLIGHT_PUBLISH_RENDITION_COLUMNS),
            ),
        )
        .first()
    );
  }

  /** The rendered file of one job, while it exists and the job's results may still be read. */
  async findVideoFile(jobId: string, assetId: string): Promise<HighlightUploadFile | null> {
    const live = highlightLiveResultsCondition(new Date());
    const asset = await this.prisma.orm.public.HighlightAsset.where({
      id: assetId,
      jobId,
      deletedAt: null,
    })
      .where((file) => file.job.some((job) => live(job)))
      .select('relativePath', 'bytes')
      .first();
    return asset === null
      ? null
      : { relativePath: asset.relativePath, totalBytes: Number(asset.bytes) };
  }

  /** Runs a narrowed clip query over the clips this user may publish. */
  private async ownedClipRows(
    userId: string,
    clips: PrismaModels['HighlightClip'],
  ): Promise<HighlightPublishClipRow[]> {
    const rows = await clips
      .where((clip) =>
        and(
          clip.status.neq(HighlightClipStatus.DELETED),
          clip.job.some((job) =>
            and(job.userId.eq(userId), job.status.neq(HighlightJobStatus.DELETING)),
          ),
        ),
      )
      .select(...HIGHLIGHT_PUBLISH_CLIP_COLUMNS)
      .include('renditions', (renditions) =>
        renditions
          .where((rendition) => rendition.status.eq(HighlightRenditionStatus.READY))
          .orderBy((rendition) => rendition.renderVersion.desc())
          .select(...HIGHLIGHT_PUBLISH_RENDITION_COLUMNS),
      )
      .include('job', (job) =>
        job.select(
          'platform',
          'watchUrl',
          'sourceUrl',
          ...HIGHLIGHT_PUBLISH_SOURCE_COLUMNS,
          ...HIGHLIGHT_PUBLISH_DEADLINE_COLUMNS,
        ),
      )
      .all();
    return rows.map((row) => withRelation(row, 'job'));
  }
}
