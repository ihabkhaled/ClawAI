import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import {
  type HighlightClipView,
  HighlightErrorCode,
  type HighlightMaybeListResponse,
  type HighlightPickMaybeRequest,
  HighlightClipStatus as HighlightWireClipStatus,
} from '@claw/shared-types';

import { HighlightClipStatus } from '../../../../generated/prisma';
import {
  HIGHLIGHT_POLICY_PORT,
  HIGHLIGHT_START_GATE_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import type { HighlightStartGatePort } from '../../contracts/ports/highlight-start-gate.port';
import { highlightResearchBriefSchema } from '../../contracts/schemas/highlight-research-brief.schema';
import { isHighlightResultsExpired } from '../../contracts/utilities/highlight-result-retention.utility';
import { HighlightAccessService } from '../../shared/services/highlight-access.service';
import { HIGHLIGHT_MAYBE_LISTED_JOB_STATUSES } from '../constants/highlight-maybe.constants';
import { HighlightClipRepository } from '../repositories/highlight-clip.repository';
import { HighlightMaybeRepository } from '../repositories/highlight-maybe.repository';
import type { HighlightMaybeJobRow } from '../types/highlight-maybe.types';
import { highlightPlanAllowsCreate } from '../utilities/highlight-admission.utility';
import { toHighlightClipView } from '../utilities/highlight-clip-view.utility';
import {
  buildHighlightMaybeClip,
  decideHighlightMaybePick,
  highlightMaybeCostMicroUsd,
  highlightMaybeOpenPlaces,
  highlightMaybeRequiredApproval,
  highlightMaybeStateError,
  listHighlightMaybes,
  toHighlightMaybeView,
} from '../utilities/highlight-maybe.utility';
import { HighlightJobViewService } from './highlight-job-view.service';
import { HighlightLiveUpdatesService } from './highlight-live-updates.service';

/**
 * Maybe clips (owner decision 8): `GET /highlights/jobs/:id/maybes` lists the moments below the
 * quality bar that could fill the places the job has left; `POST .../maybes/:candidateId/pick`
 * renders one. A pick is new work, so it has the gate of creating a job, the plan's running-jobs and
 * storage limits, and the approved-maximum rule of a resume: the render is paid through the same
 * RENDER unit and fixed charge as every other clip, against the job's approved maximum, and when that
 * maximum does not cover it the pick must carry a higher one the user typed or confirmed.
 */
@Injectable()
export class HighlightMaybeService {
  private readonly logger = new Logger(HighlightMaybeService.name);

  constructor(
    private readonly access: HighlightAccessService,
    private readonly maybes: HighlightMaybeRepository,
    private readonly clips: HighlightClipRepository,
    private readonly views: HighlightJobViewService,
    private readonly updates: HighlightLiveUpdatesService,
    @Inject(HIGHLIGHT_POLICY_PORT) private readonly policy: HighlightPolicyPort,
    // Optional only so the control modules boot alone; without it nothing is picked.
    @Optional()
    @Inject(HIGHLIGHT_START_GATE_PORT)
    private readonly startGate?: HighlightStartGatePort,
  ) {}

  /** Open to the owner: a foreign id is a 404. Empty while the job has nothing to offer. */
  async list(userId: string, jobId: string): Promise<HighlightMaybeListResponse> {
    const job = await this.owned(userId, jobId);
    const cost = await this.costOf(job);
    const required = highlightMaybeRequiredApproval(job, cost);
    const base = {
      pickCostMicroUsd: Number(cost),
      approvedMaxMicroUsd: Number(job.approvedMaxMicroUsd),
      chargedMicroUsd: Number(job.chargedMicroUsd),
      requiredApprovedMaxMicroUsd: required === null ? null : Number(required),
    };
    const now = new Date();
    if (
      !HIGHLIGHT_MAYBE_LISTED_JOB_STATUSES.includes(job.status) ||
      isHighlightResultsExpired(job, now)
    ) {
      return { ...base, items: [], openPlaces: 0, canPick: false };
    }
    const ranges = await this.maybes.liveClipRanges(job.id);
    const openPlaces = highlightMaybeOpenPlaces(job.clipCount, ranges.length);
    const shown =
      openPlaces === 0
        ? []
        : listHighlightMaybes(await this.maybes.listRejectedCandidates(job.id), ranges, openPlaces);
    const votes = await this.maybes.listVotes(shown.map((candidate) => candidate.id));
    return {
      ...base,
      items: shown.map((candidate) =>
        toHighlightMaybeView(
          candidate,
          votes.filter((vote) => vote.candidateId === candidate.id),
          job.outputLanguage,
        ),
      ),
      openPlaces,
      canPick: openPlaces > 0 && highlightMaybeStateError(job, now) === null,
    };
  }

  /**
   * Idempotent: a candidate that already became a clip answers with that clip. A foreign job is a
   * 404, and so is a candidate that is not an unpicked maybe of this job.
   */
  async pick(
    userId: string,
    jobId: string,
    candidateId: string,
    body: HighlightPickMaybeRequest,
  ): Promise<HighlightClipView> {
    const job = await this.owned(userId, jobId);
    const existing = await this.maybes.findClipOfCandidate(jobId, candidateId);
    if (existing !== null && existing.status !== HighlightClipStatus.DELETED) {
      return this.clipView(userId, existing.id);
    }
    const caller = await this.access.requireNewWork(userId);
    if (!highlightPlanAllowsCreate(caller)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_PLAN_NOT_ALLOWED);
    }
    await this.assertMayBuyClip(userId, job);
    const cost = await this.costOf(job);
    const requested =
      body.approvedMaxMicroUsd === undefined ? null : BigInt(body.approvedMaxMicroUsd);
    const brief = highlightResearchBriefSchema.safeParse(job.contextBrief);
    const result = await this.maybes.pick({
      userId,
      jobId,
      candidateId,
      decide: (facts) =>
        decideHighlightMaybePick(facts, {
          now: new Date(),
          plan: caller.plan,
          costMicroUsd: cost,
          requested,
          maxApprovedMaxMicroUsd: caller.policy.config.maxApprovedMaxMicroUsd,
        }),
      build: (candidate, votes, rank) =>
        buildHighlightMaybeClip({
          candidate,
          votes,
          rank,
          job,
          brief: brief.success ? brief.data : null,
        }),
    });
    if (result.kind === 'REFUSED') throw new HighlightError(result.errorCode);
    // No title and no link: ids only.
    if (result.created) this.logger.log(`maybe picked jobId=${jobId} clipId=${result.clipId}`);
    const view = await this.clipView(userId, result.clipId);
    if (result.created) await this.announce(userId, jobId, view);
    return view;
  }

  /**
   * A pick is new paid work on a finished job, so it asks `may-start` once. A job that cannot take a
   * pick is not asked: the pick itself answers with why.
   */
  private async assertMayBuyClip(userId: string, job: HighlightMaybeJobRow): Promise<void> {
    if (highlightMaybeStateError(job, new Date()) !== null) return;
    if (this.startGate === undefined) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_BILLING_UNAVAILABLE);
    }
    await this.startGate.assertMayStart(userId);
  }

  private async owned(userId: string, jobId: string): Promise<HighlightMaybeJobRow> {
    const job = await this.maybes.findJob(userId, jobId);
    if (job === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
    return job;
  }

  /** The price of the plan the job was priced under, never today's: it is what RENDER will charge. */
  private async costOf(job: HighlightMaybeJobRow): Promise<bigint> {
    const { config } = await this.policy.byVersion(job.policyVersion);
    return highlightMaybeCostMicroUsd(this.policy.planPolicy(config, job.planSlug), job);
  }

  private async clipView(userId: string, clipId: string): Promise<HighlightClipView> {
    const row = await this.clips.findOwned(userId, clipId);
    if (row === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
    return toHighlightClipView(row, await this.clips.listPublications(userId, row.jobId));
  }

  /** Tells the page the job is working again and that a clip appeared. Best effort. */
  private async announce(userId: string, jobId: string, clip: HighlightClipView): Promise<void> {
    const detail = await this.views.detail(userId, jobId);
    await this.updates.jobStatus(jobId, {
      status: detail.status,
      progressPercent: detail.progressPercent,
      pauseReason: detail.pauseReason,
      failureCode: detail.failureCode,
    });
    await this.updates.clipUpdated(jobId, {
      clipId: clip.id,
      rank: clip.rank,
      status: HighlightWireClipStatus.PENDING,
      renditions: [],
    });
  }
}
