import { and, or } from '@prisma/orm-postgres/orm-client';
import { HighlightErrorCode } from '@claw/shared-types';
import { Injectable } from '@nestjs/common';

import {
  HighlightClipStatus,
  HighlightPublicationStatus,
  HighlightRenditionStatus,
} from '../../../../generated/prisma';
import type { PrismaSession } from '../../../../generated/prisma/client';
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
    const { now, clipsEndedBefore } = cutoffs;
    const rows = await this.prisma.orm.public.HighlightJob.where({ resultsWipedAt: null })
      .where((job) =>
        and(
          job.status.in([...HIGHLIGHT_TERMINAL_JOB_STATUSES]),
          job.id.notIn([...skip]),
          or(
            job.clipsExpireAt.lte(now),
            // A job stored with no deadline of its own is dated by the old clip days.
            ...(clipsEndedBefore === null
              ? []
              : [and(job.clipsExpireAt.isNull(), job.finishedAt.lte(clipsEndedBefore))]),
          ),
        ),
      )
      .select('id')
      .orderBy((job) => job.clipsExpireAt.asc())
      .limit(take)
      .all();
    return rows.map((row) => row.id);
  }

  /**
   * Blanks every generated text and removes everything derived from the video, in one transaction.
   * Safe to run again. False when the job is no longer an ended one (it is being deleted).
   */
  scrub(jobId: string, now: Date): Promise<boolean> {
    return this.prisma.transaction(async (tx) => {
      // First, and it locks the job row: nothing else changes it until this commits.
      const held = await tx.orm.public.HighlightJob.where({ id: jobId, resultsWipedAt: null })
        .where((job) => job.status.in([...HIGHLIGHT_TERMINAL_JOB_STATUSES]))
        .updateAndCount({ contextBrief: null });
      if (held === 0) return false;
      await this.endWaitingUploads(tx, jobId, now);
      await this.blankClips(tx, jobId);
      await this.removeDerived(tx, jobId);
      return true;
    });
  }

  /** The job's clip files (video, thumbnail, captions) that are still recorded as present. */
  async listResultFiles(jobId: string): Promise<HighlightResultFile[]> {
    return this.prisma.orm.public.HighlightAsset.where({ jobId, deletedAt: null })
      .where((asset) => asset.kind.in([...HIGHLIGHT_CLIP_ASSET_KINDS]))
      .select('id', 'relativePath')
      .all();
  }

  async markFileDeleted(assetId: string, at: Date): Promise<void> {
    await this.prisma.orm.public.HighlightAsset.where({ id: assetId }).updateAndCount({
      deletedAt: at,
    });
  }

  async markWiped(jobId: string, at: Date): Promise<void> {
    await this.prisma.orm.public.HighlightJob.where({
      id: jobId,
      resultsWipedAt: null,
    }).updateAndCount({ resultsWipedAt: at });
  }

  /**
   * An upload still waiting, or one whose holder is gone, ends. One a live holder is sending ends
   * itself before its next chunk, and one whose whole file YouTube already received is only asked
   * about: neither is touched here.
   */
  private async endWaitingUploads(tx: PrismaSession, jobId: string, now: Date): Promise<void> {
    const open = await tx.orm.public.HighlightPublication.where({ jobId })
      .where((publication) =>
        or(
          publication.status.in([...HIGHLIGHT_WAITING_PUBLICATION_STATUSES]),
          and(
            publication.status.eq(HighlightPublicationStatus.UPLOADING),
            publication.leaseExpiresAt.lt(now),
          ),
        ),
      )
      .all();
    for (const row of open) {
      if (isHighlightFinalDispatched(row)) continue;
      await tx.orm.public.HighlightPublication.where({
        id: row.id,
        generation: row.generation,
      }).updateAndCount({
        ...highlightEndedPatch(
          HighlightPublicationStatus.FAILED,
          HighlightErrorCode.HIGHLIGHT_RESULTS_EXPIRED,
          now,
        ),
        // The filter pins the generation this was read at.
        generation: row.generation + 1,
      });
    }
  }

  private async blankClips(tx: PrismaSession, jobId: string): Promise<void> {
    await tx.orm.public.HighlightClip.where({ jobId })
      .where((clip) => clip.status.neq(HighlightClipStatus.DELETED))
      .updateAndCount({ status: HighlightClipStatus.EXPIRED });
    await tx.orm.public.HighlightClip.where({ jobId }).updateAndCount({
      title: '',
      description: '',
      tags: '',
      explanation: null,
      captions: null,
    });
    await tx.orm.public.HighlightRendition.where((rendition) =>
      and(rendition.clip.some({ jobId }), rendition.status.neq(HighlightRenditionStatus.DELETED)),
    ).updateAndCount({ status: HighlightRenditionStatus.EXPIRED });
    // The render plan holds the caption layout of the file.
    await tx.orm.public.HighlightRendition.where((rendition) =>
      rendition.clip.some({ jobId }),
    ).updateAndCount({ spec: null });
    // The copy of the text frozen into each upload record. The video id and status stay.
    await tx.orm.public.HighlightPublication.where({ jobId }).updateAndCount({
      title: '',
      description: '',
      tags: '',
    });
  }

  /** Transcript, observations, research, candidates, votes and every cached model reply. */
  private async removeDerived(tx: PrismaSession, jobId: string): Promise<void> {
    await tx.orm.public.HighlightTranscriptSegment.where({ jobId }).deleteAndCount();
    await tx.orm.public.HighlightObservation.where({ jobId }).deleteAndCount();
    await tx.orm.public.HighlightResearchNote.where({ jobId }).deleteAndCount();
    await tx.orm.public.HighlightSignalBucket.where({ jobId }).deleteAndCount();
    await tx.orm.public.HighlightCandidate.where({ jobId }).updateAndCount({
      reason: '',
      evidence: [],
      details: null,
    });
    await tx.orm.public.HighlightVote.where((vote) =>
      vote.candidate.some({ jobId }),
    ).updateAndCount({ comment: null, details: null });
    await tx.orm.public.HighlightWorkUnit.where({ jobId }).updateAndCount({
      input: {},
      result: null,
    });
    // The call's price stays (it is spend); what the model answered goes.
    await tx.orm.public.HighlightModelCall.where({ jobId }).updateAndCount({ reply: {} });
  }
}
