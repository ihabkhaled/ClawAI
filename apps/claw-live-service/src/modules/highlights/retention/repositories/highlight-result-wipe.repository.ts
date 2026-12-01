import { HighlightErrorCode } from '@claw/shared-types';
import { Injectable } from '@nestjs/common';

import {
  HighlightClipStatus,
  HighlightPublicationStatus,
  HighlightRenditionStatus,
  Prisma,
} from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import {
  HIGHLIGHT_CLIP_ASSET_KINDS,
  HIGHLIGHT_TERMINAL_JOB_STATUSES,
} from '../../jobs/constants/highlight-job.constants';
import { HIGHLIGHT_WAITING_PUBLICATION_STATUSES } from '../../youtube/constants/highlight-youtube-upload.constants';
import {
  highlightEndedPatch,
  isHighlightFinalDispatched,
} from '../../youtube/utilities/highlight-publication-state.utility';
import type {
  HighlightResultFile,
  HighlightRetentionCutoffs,
} from '../types/highlight-retention.types';

/**
 * The database side of the result wipe (ADR-249). It blanks what a job made and keeps what it was
 * and what it cost: the job row, its charges, spend reservations, platform costs, rights
 * attestations and the record of each clip, file and upload all stay.
 */
@Injectable()
export class HighlightResultWipeRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Ended jobs whose download time is over and whose results are not yet gone. */
  async findDue(
    cutoffs: HighlightRetentionCutoffs,
    skip: readonly string[],
    take: number,
  ): Promise<string[]> {
    // A job stored with no deadline of its own is dated by the old clip days.
    const fallback: Prisma.HighlightJobWhereInput[] =
      cutoffs.clipsEndedBefore === null
        ? []
        : [{ clipsExpireAt: null, finishedAt: { lte: cutoffs.clipsEndedBefore } }];
    const rows = await this.prisma.highlightJob.findMany({
      where: {
        status: { in: [...HIGHLIGHT_TERMINAL_JOB_STATUSES] },
        resultsWipedAt: null,
        id: { notIn: [...skip] },
        OR: [{ clipsExpireAt: { lte: cutoffs.now } }, ...fallback],
      },
      select: { id: true },
      orderBy: { clipsExpireAt: 'asc' },
      take,
    });
    return rows.map((row) => row.id);
  }

  /**
   * Blanks every generated text and removes everything derived from the video, in one transaction.
   * Safe to run again. False when the job is no longer an ended one (it is being deleted).
   */
  scrub(jobId: string, now: Date): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      // First, and it locks the job row: nothing else changes it until this commits.
      const held = await tx.highlightJob.updateMany({
        where: {
          id: jobId,
          status: { in: [...HIGHLIGHT_TERMINAL_JOB_STATUSES] },
          resultsWipedAt: null,
        },
        data: { contextBrief: Prisma.DbNull },
      });
      if (held.count === 0) return false;
      await this.endWaitingUploads(tx, jobId, now);
      await this.blankClips(tx, jobId);
      await this.removeDerived(tx, jobId);
      return true;
    });
  }

  /** The job's clip files (video, thumbnail, captions) that are still recorded as present. */
  listResultFiles(jobId: string): Promise<HighlightResultFile[]> {
    return this.prisma.highlightAsset.findMany({
      where: { jobId, kind: { in: [...HIGHLIGHT_CLIP_ASSET_KINDS] }, deletedAt: null },
      select: { id: true, relativePath: true },
    });
  }

  async markFileDeleted(assetId: string, at: Date): Promise<void> {
    await this.prisma.highlightAsset.updateMany({
      where: { id: assetId },
      data: { deletedAt: at },
    });
  }

  async markWiped(jobId: string, at: Date): Promise<void> {
    await this.prisma.highlightJob.updateMany({
      where: { id: jobId, resultsWipedAt: null },
      data: { resultsWipedAt: at },
    });
  }

  /**
   * An upload still waiting, or one whose holder is gone, ends. One a live holder is sending ends
   * itself before its next chunk, and one whose whole file YouTube already received is only asked
   * about: neither is touched here.
   */
  private async endWaitingUploads(
    tx: Prisma.TransactionClient,
    jobId: string,
    now: Date,
  ): Promise<void> {
    const open = await tx.highlightPublication.findMany({
      where: {
        jobId,
        OR: [
          { status: { in: [...HIGHLIGHT_WAITING_PUBLICATION_STATUSES] } },
          { status: HighlightPublicationStatus.UPLOADING, leaseExpiresAt: { lt: now } },
        ],
      },
    });
    for (const row of open) {
      if (isHighlightFinalDispatched(row)) continue;
      await tx.highlightPublication.updateMany({
        where: { id: row.id, generation: row.generation },
        data: {
          ...highlightEndedPatch(
            HighlightPublicationStatus.FAILED,
            HighlightErrorCode.HIGHLIGHT_RESULTS_EXPIRED,
            now,
          ),
          generation: { increment: 1 },
        },
      });
    }
  }

  private async blankClips(tx: Prisma.TransactionClient, jobId: string): Promise<void> {
    await tx.highlightClip.updateMany({
      where: { jobId, status: { not: HighlightClipStatus.DELETED } },
      data: { status: HighlightClipStatus.EXPIRED },
    });
    await tx.highlightClip.updateMany({
      where: { jobId },
      data: {
        title: '',
        description: '',
        tags: '',
        explanation: Prisma.DbNull,
        captions: Prisma.DbNull,
      },
    });
    await tx.highlightRendition.updateMany({
      where: { clip: { jobId }, status: { not: HighlightRenditionStatus.DELETED } },
      data: { status: HighlightRenditionStatus.EXPIRED },
    });
    // The render plan holds the caption layout of the file.
    await tx.highlightRendition.updateMany({
      where: { clip: { jobId } },
      data: { spec: Prisma.DbNull },
    });
    // The copy of the text frozen into each upload record. The video id and status stay.
    await tx.highlightPublication.updateMany({
      where: { jobId },
      data: { title: '', description: '', tags: '' },
    });
  }

  /** Transcript, observations, research, candidates, votes and every cached model reply. */
  private async removeDerived(tx: Prisma.TransactionClient, jobId: string): Promise<void> {
    await tx.highlightTranscriptSegment.deleteMany({ where: { jobId } });
    await tx.highlightObservation.deleteMany({ where: { jobId } });
    await tx.highlightResearchNote.deleteMany({ where: { jobId } });
    await tx.highlightSignalBucket.deleteMany({ where: { jobId } });
    await tx.highlightCandidate.updateMany({
      where: { jobId },
      data: { reason: '', evidence: [], details: Prisma.DbNull },
    });
    await tx.highlightVote.updateMany({
      where: { candidate: { jobId } },
      data: { comment: null, details: Prisma.DbNull },
    });
    await tx.highlightWorkUnit.updateMany({
      where: { jobId },
      data: { input: {}, result: Prisma.DbNull },
    });
    // The call's price stays (it is spend); what the model answered goes.
    await tx.highlightModelCall.updateMany({ where: { jobId }, data: { reply: {} } });
  }
}
