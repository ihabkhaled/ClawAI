import {
  type HighlightClipEditRequest,
  type HighlightClipView,
  HighlightErrorCode,
} from '@claw/shared-types';
import { Injectable } from '@nestjs/common';

import { HighlightClipStatus } from '../../../../generated/prisma';
import { HighlightError } from '../../contracts/errors/highlight.error';
import { isHighlightResultsExpired } from '../../contracts/utilities/highlight-result-retention.utility';
import { HighlightAccessService } from '../../shared/services/highlight-access.service';
import { HIGHLIGHT_CLIP_EDIT_JOB_STATUSES } from '../constants/highlight-clip-edit.constants';
import { HighlightClipEditRepository } from '../repositories/highlight-clip-edit.repository';
import { HighlightClipRepository } from '../repositories/highlight-clip.repository';
import type { HighlightClipRow } from '../types/highlight-clip-records.types';
import { toHighlightClipView } from '../utilities/highlight-clip-view.utility';

/**
 * A user asks for a clip again with another start and end, shape, framing or captions (ADR-280). It
 * is cut from the job's kept source, calls no model and costs nothing, so it is limited per clip and
 * per user instead. The new range must overlap the clip: this trims a clip, it does not make others.
 */
@Injectable()
export class HighlightClipEditService {
  constructor(
    private readonly clips: HighlightClipRepository,
    private readonly edits: HighlightClipEditRepository,
    private readonly access: HighlightAccessService,
  ) {}

  async request(
    userId: string,
    clipId: string,
    request: HighlightClipEditRequest,
  ): Promise<HighlightClipView> {
    const clip = await this.visible(userId, clipId);
    await this.access.requireNewWork(userId);
    await this.assertCanCut(clip, request, new Date());
    const refused = await this.edits.queue({
      jobId: clip.jobId,
      clipId,
      userId,
      startMs: request.startMs,
      endMs: request.endMs,
      aspect: request.aspect,
      framing: request.framing,
      captions: request.captions,
    });
    if (refused !== null) throw new HighlightError(refused);
    const row = await this.visible(userId, clipId);
    return toHighlightClipView(row, await this.clips.listPublications(userId, row.jobId));
  }

  /** A foreign, deleted or unknown clip is the same 404. */
  private async visible(userId: string, clipId: string): Promise<HighlightClipRow> {
    const row = await this.clips.findOwned(userId, clipId);
    if (row === null || row.status === HighlightClipStatus.DELETED) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_NOT_FOUND);
    }
    return row;
  }

  private async assertCanCut(
    clip: HighlightClipRow,
    request: HighlightClipEditRequest,
    now: Date,
  ): Promise<void> {
    const { job } = clip;
    if (isHighlightResultsExpired(job, now)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_RESULTS_EXPIRED);
    }
    if (
      clip.status !== HighlightClipStatus.READY ||
      !HIGHLIGHT_CLIP_EDIT_JOB_STATUSES.includes(job.status)
    ) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_CLIP_NOT_READY);
    }
    const kept = job.sourceExpiresAt !== null && job.sourceExpiresAt > now;
    if (!kept || !(await this.edits.hasSource(clip.jobId, now))) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_EXPIRED);
    }
    const inside = request.endMs <= job.durationMs;
    const overlaps = request.startMs < clip.endMs && request.endMs > clip.startMs;
    if (!inside || !overlaps) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_CLIP_RANGE_INVALID);
    }
  }
}
