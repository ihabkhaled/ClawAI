import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import {
  HighlightCandidateStatus,
  HighlightClipStatus,
  HighlightJobStatus,
  HighlightStage,
  HighlightStageStatus,
  HighlightWorkUnitStatus,
} from '../../../../generated/prisma';
import { type PrismaSession } from '../../../../generated/prisma/client';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HIGHLIGHT_ADMISSION_LOCK_PREFIX } from '../constants/highlight-job.constants';
import {
  HIGHLIGHT_MAYBE_CANDIDATE_COLUMNS,
  HIGHLIGHT_MAYBE_CANDIDATE_STATUS,
  HIGHLIGHT_MAYBE_JOB_COLUMNS,
  HIGHLIGHT_MAYBE_PICKABLE_JOB_STATUSES,
  HIGHLIGHT_MAYBE_REOPENED_STAGES,
} from '../constants/highlight-maybe.constants';
import type {
  HighlightMaybeCandidateRow,
  HighlightMaybeJobRow,
  HighlightMaybePickRequest,
  HighlightMaybePickResult,
  HighlightMaybeRange,
  HighlightMaybeVoteRow,
} from '../types/highlight-maybe.types';
import { highlightUsageWindow } from '../utilities/highlight-admission.utility';
import { isHighlightMaybeCandidate } from '../utilities/highlight-maybe.utility';
import { HighlightJobRepository } from './highlight-job.repository';

/** Thrown inside the transaction only, so that everything it already wrote is rolled back. */
class HighlightMaybeRaced extends Error {}

/**
 * The reads of the maybe list and the one write of a pick (owner decision 8). A pick runs in one
 * transaction under the user's admission lock: it creates the clip as PENDING and puts the job back
 * to QUEUED with only RENDER and FINALIZE open, so the engine renders that one clip through its own
 * RENDER unit (the unit that holds, charges and stores one rendition) and settles the ranks again.
 */
@Injectable()
export class HighlightMaybeRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobs: HighlightJobRepository,
  ) {}

  findJob(userId: string, jobId: string): Promise<HighlightMaybeJobRow | null> {
    return this.ownedJob(this.prisma, userId, jobId);
  }

  /** The time ranges of the clips the job has (a deleted clip no longer holds its moment). */
  async liveClipRanges(jobId: string): Promise<HighlightMaybeRange[]> {
    return this.prisma.orm.public.HighlightClip.where({ jobId })
      .where((clip) => clip.status.neq(HighlightClipStatus.DELETED))
      .select('startMs', 'endMs')
      .all();
  }

  async listRejectedCandidates(jobId: string): Promise<HighlightMaybeCandidateRow[]> {
    return this.prisma.orm.public.HighlightCandidate.where({
      jobId,
      status: HIGHLIGHT_MAYBE_CANDIDATE_STATUS,
    })
      .select(...HIGHLIGHT_MAYBE_CANDIDATE_COLUMNS)
      .all();
  }

  async listVotes(candidateIds: readonly string[]): Promise<HighlightMaybeVoteRow[]> {
    return candidateIds.length === 0
      ? []
      : this.prisma.orm.public.HighlightVote.where((vote) => vote.candidateId.in([...candidateIds]))
          .select('candidateId', 'score', 'comment')
          .orderBy((vote) => vote.modelPosition.asc())
          .all();
  }

  /** The clip a candidate became, if any: a picked maybe asked for again answers with it. */
  findClipOfCandidate(
    jobId: string,
    candidateId: string,
  ): Promise<{ id: string; status: HighlightClipStatus } | null> {
    return this.prisma.orm.public.HighlightClip.where({ jobId, candidateId })
      .select('id', 'status')
      .first();
  }

  async pick(request: HighlightMaybePickRequest): Promise<HighlightMaybePickResult> {
    try {
      return await this.prisma.transaction((tx) => this.pickLocked(tx, request));
    } catch (error: unknown) {
      return error instanceof HighlightMaybeRaced
        ? { kind: 'REFUSED', errorCode: HighlightErrorCode.HIGHLIGHT_INVALID_STATE }
        : Promise.reject(error);
    }
  }

  private async pickLocked(
    tx: PrismaSession,
    request: HighlightMaybePickRequest,
  ): Promise<HighlightMaybePickResult> {
    const { userId, jobId, candidateId } = request;
    await tx.execute(
      tx.raw
        .sql`SELECT pg_advisory_xact_lock(hashtextextended(${`${HIGHLIGHT_ADMISSION_LOCK_PREFIX}${userId}`}, 0))`
        .affectedCount()
        .build(),
    );
    const job = await this.ownedJob(tx, userId, jobId);
    if (job === null) return this.refused(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
    // Asked twice (or at once twice): the second answer is the first clip.
    const existing = await tx.orm.public.HighlightClip.where({ jobId, candidateId })
      .select('id', 'status')
      .first();
    if (existing !== null) {
      return existing.status === HighlightClipStatus.DELETED
        ? this.refused(HighlightErrorCode.HIGHLIGHT_NOT_FOUND)
        : { kind: 'PICKED', clipId: existing.id, created: false };
    }
    const candidate = await tx.orm.public.HighlightCandidate.where({ id: candidateId, jobId })
      .select(...HIGHLIGHT_MAYBE_CANDIDATE_COLUMNS)
      .first();
    const live = await tx.orm.public.HighlightClip.where({ jobId })
      .where((clip) => clip.status.neq(HighlightClipStatus.DELETED))
      .select('startMs', 'endMs')
      .all();
    const isMaybe =
      candidate !== null &&
      candidate.status === HighlightCandidateStatus.REJECTED &&
      isHighlightMaybeCandidate(candidate) &&
      !live.some((range) => range.startMs < candidate.endMs && candidate.startMs < range.endMs);
    const decision = request.decide({
      job,
      usage: await this.jobs.usage(tx, userId, highlightUsageWindow(new Date())),
      liveClips: live.length,
      isMaybe,
    });
    if (!decision.allowed) return this.refused(decision.errorCode);
    if (candidate === null) return this.refused(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
    const votes = await tx.orm.public.HighlightVote.where({ candidateId })
      .select('candidateId', 'score', 'comment')
      .orderBy((vote) => vote.modelPosition.asc())
      .all();
    // (jobId, rank) is unique and FINALIZE only moves ranks between clips: the next number is free.
    const top = await tx.orm.public.HighlightClip.where({ jobId }).aggregate((agg) => ({
      maxRank: agg.max('rank'),
    }));
    const rank = (top.maxRank ?? 0) + 1;
    const clip = await tx.orm.public.HighlightClip.select('id').create({
      ...request.build(candidate, votes, rank),
      jobId,
      candidateId,
      rank,
      status: HighlightClipStatus.PENDING,
    });
    requireRow(
      await tx.orm.public.HighlightCandidate.where({ id: candidateId }).updateFirst({
        status: HighlightCandidateStatus.SELECTED,
        rank,
      }),
      'HighlightCandidate',
    );
    // Somebody changed the job after the check: reject so the clip written above is rolled back too.
    const reopened = await this.reopen(tx, request, decision.approvedMaxMicroUsd);
    return reopened
      ? { kind: 'PICKED', clipId: clip.id, created: true }
      : Promise.reject(new HighlightMaybeRaced());
  }

  /**
   * The job goes back to QUEUED with RENDER and FINALIZE open; every finished unit stays finished.
   * False when the job or its stage runs were not as a finished job's are (nothing is kept).
   */
  private async reopen(
    tx: PrismaSession,
    request: HighlightMaybePickRequest,
    approvedMaxMicroUsd: bigint,
  ): Promise<boolean> {
    const { userId, jobId } = request;
    const reopened = await tx.orm.public.HighlightJob.where({
      id: jobId,
      userId,
      leaseOwner: null,
      resultsWipedAt: null,
      deleteRequestedAt: null,
    })
      .where((job) => job.status.in([...HIGHLIGHT_MAYBE_PICKABLE_JOB_STATUSES]))
      .updateAndCount({
        status: HighlightJobStatus.QUEUED,
        approvedMaxMicroUsd,
        failureCode: null,
        failureReasons: null,
        currentStage: null,
        // A fresh run budget: the job finished long ago and must not time out at once.
        startedAt: null,
        finishedAt: null,
        sourceExpiresAt: null,
        clipsExpireAt: null,
        finishedEventPendingAt: null,
        resumeAt: null,
        pauseReason: null,
        staleClaims: 0,
      });
    if (reopened !== 1) return false;
    const stages = [...HIGHLIGHT_MAYBE_REOPENED_STAGES];
    const runs = await tx.orm.public.HighlightStageRun.where({ jobId })
      .where((run) => run.stage.in(stages))
      .updateAndCount({ status: HighlightStageStatus.PENDING, errorCode: null, finishedAt: null });
    if (runs !== stages.length) return false;
    // FINALIZE has one unit and it is done: it has to run again to settle the new clip and the ranks.
    await tx.orm.public.HighlightWorkUnit.where({
      jobId,
      stage: HighlightStage.FINALIZE,
    }).updateAndCount({
      status: HighlightWorkUnitStatus.PENDING,
      attempts: 0,
      nextAttemptAt: null,
      errorCode: null,
    });
    return true;
  }

  private ownedJob(
    db: PrismaSession,
    userId: string,
    jobId: string,
  ): Promise<HighlightMaybeJobRow | null> {
    return db.orm.public.HighlightJob.where({ id: jobId, userId })
      .where((job) => job.status.neq(HighlightJobStatus.DELETING))
      .select(...HIGHLIGHT_MAYBE_JOB_COLUMNS)
      .first();
  }

  private refused(errorCode: HighlightErrorCode): HighlightMaybePickResult {
    return { kind: 'REFUSED', errorCode };
  }
}
