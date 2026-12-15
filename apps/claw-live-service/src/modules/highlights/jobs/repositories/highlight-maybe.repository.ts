import { Injectable } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import {
  HighlightCandidateStatus,
  HighlightClipStatus,
  HighlightJobStatus,
  HighlightStage,
  HighlightStageStatus,
  HighlightWorkUnitStatus,
  Prisma,
} from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HIGHLIGHT_ADMISSION_LOCK_PREFIX } from '../constants/highlight-job.constants';
import {
  HIGHLIGHT_MAYBE_CANDIDATE_SELECT,
  HIGHLIGHT_MAYBE_CANDIDATE_STATUS,
  HIGHLIGHT_MAYBE_JOB_SELECT,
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
    return this.prisma.highlightJob.findFirst({
      where: { id: jobId, userId, status: { not: HighlightJobStatus.DELETING } },
      select: HIGHLIGHT_MAYBE_JOB_SELECT,
    });
  }

  /** The time ranges of the clips the job has (a deleted clip no longer holds its moment). */
  liveClipRanges(jobId: string): Promise<HighlightMaybeRange[]> {
    return this.prisma.highlightClip.findMany({
      where: { jobId, status: { not: HighlightClipStatus.DELETED } },
      select: { startMs: true, endMs: true },
    });
  }

  listRejectedCandidates(jobId: string): Promise<HighlightMaybeCandidateRow[]> {
    return this.prisma.highlightCandidate.findMany({
      where: { jobId, status: HIGHLIGHT_MAYBE_CANDIDATE_STATUS },
      select: HIGHLIGHT_MAYBE_CANDIDATE_SELECT,
    });
  }

  listVotes(candidateIds: readonly string[]): Promise<HighlightMaybeVoteRow[]> {
    if (candidateIds.length === 0) return Promise.resolve([]);
    return this.prisma.highlightVote.findMany({
      where: { candidateId: { in: [...candidateIds] } },
      orderBy: { modelPosition: 'asc' },
      select: { candidateId: true, score: true, comment: true },
    });
  }

  /** The clip a candidate became, if any: a picked maybe asked for again answers with it. */
  findClipOfCandidate(
    jobId: string,
    candidateId: string,
  ): Promise<{ id: string; status: HighlightClipStatus } | null> {
    return this.prisma.highlightClip.findFirst({
      where: { jobId, candidateId },
      select: { id: true, status: true },
    });
  }

  async pick(request: HighlightMaybePickRequest): Promise<HighlightMaybePickResult> {
    try {
      return await this.prisma.$transaction((tx) => this.pickLocked(tx, request));
    } catch (error: unknown) {
      return error instanceof HighlightMaybeRaced
        ? { kind: 'REFUSED', errorCode: HighlightErrorCode.HIGHLIGHT_INVALID_STATE }
        : Promise.reject(error);
    }
  }

  private async pickLocked(
    tx: Prisma.TransactionClient,
    request: HighlightMaybePickRequest,
  ): Promise<HighlightMaybePickResult> {
    const { userId, jobId, candidateId } = request;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`${HIGHLIGHT_ADMISSION_LOCK_PREFIX}${userId}`}, 0))`;
    const job = await tx.highlightJob.findFirst({
      where: { id: jobId, userId, status: { not: HighlightJobStatus.DELETING } },
      select: HIGHLIGHT_MAYBE_JOB_SELECT,
    });
    if (job === null) return this.refused(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
    // Asked twice (or at once twice): the second answer is the first clip.
    const existing = await tx.highlightClip.findFirst({
      where: { jobId, candidateId },
      select: { id: true, status: true },
    });
    if (existing !== null) {
      return existing.status === HighlightClipStatus.DELETED
        ? this.refused(HighlightErrorCode.HIGHLIGHT_NOT_FOUND)
        : { kind: 'PICKED', clipId: existing.id, created: false };
    }
    const candidate = await tx.highlightCandidate.findFirst({
      where: { id: candidateId, jobId },
      select: HIGHLIGHT_MAYBE_CANDIDATE_SELECT,
    });
    const live = await tx.highlightClip.findMany({
      where: { jobId, status: { not: HighlightClipStatus.DELETED } },
      select: { startMs: true, endMs: true },
    });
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
    const votes = await tx.highlightVote.findMany({
      where: { candidateId },
      orderBy: { modelPosition: 'asc' },
      select: { candidateId: true, score: true, comment: true },
    });
    // (jobId, rank) is unique and FINALIZE only moves ranks between clips: the next number is free.
    const top = await tx.highlightClip.aggregate({ where: { jobId }, _max: { rank: true } });
    const rank = (top._max.rank ?? 0) + 1;
    const clip = await tx.highlightClip.create({
      data: {
        ...request.build(candidate, votes, rank),
        jobId,
        candidateId,
        rank,
        status: HighlightClipStatus.PENDING,
      },
      select: { id: true },
    });
    await tx.highlightCandidate.update({
      where: { id: candidateId },
      data: { status: HighlightCandidateStatus.SELECTED, rank },
    });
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
    tx: Prisma.TransactionClient,
    request: HighlightMaybePickRequest,
    approvedMaxMicroUsd: bigint,
  ): Promise<boolean> {
    const { userId, jobId } = request;
    const reopened = await tx.highlightJob.updateMany({
      where: {
        id: jobId,
        userId,
        status: { in: [...HIGHLIGHT_MAYBE_PICKABLE_JOB_STATUSES] },
        leaseOwner: null,
        resultsWipedAt: null,
        deleteRequestedAt: null,
      },
      data: {
        status: HighlightJobStatus.QUEUED,
        approvedMaxMicroUsd,
        failureCode: null,
        failureReasons: Prisma.DbNull,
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
      },
    });
    if (reopened.count !== 1) return false;
    const stages = [...HIGHLIGHT_MAYBE_REOPENED_STAGES];
    const runs = await tx.highlightStageRun.updateMany({
      where: { jobId, stage: { in: stages } },
      data: { status: HighlightStageStatus.PENDING, errorCode: null, finishedAt: null },
    });
    if (runs.count !== stages.length) return false;
    // FINALIZE has one unit and it is done: it has to run again to settle the new clip and the ranks.
    await tx.highlightWorkUnit.updateMany({
      where: { jobId, stage: HighlightStage.FINALIZE },
      data: {
        status: HighlightWorkUnitStatus.PENDING,
        attempts: 0,
        nextAttemptAt: null,
        errorCode: null,
      },
    });
    return true;
  }

  private refused(errorCode: HighlightErrorCode): HighlightMaybePickResult {
    return { kind: 'REFUSED', errorCode };
  }
}
