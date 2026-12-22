import { Injectable } from '@nestjs/common';
import { HighlightErrorCode, type HighlightPolicySettings } from '@claw/shared-types';

import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightPublicationRow } from '../../shared/types/highlight-publication-row.types';
import { highlightActivePublishAt } from '../../shared/utilities/highlight-active-publish-at.utility';
import { HIGHLIGHT_UPLOAD_LEASE_MS } from '../constants/highlight-youtube-upload.constants';
import { HighlightSpacedWrite } from '../enums/highlight-spaced-write.enum';
import { HighlightPublicationRepository } from '../repositories/highlight-publication.repository';
import { HighlightScheduleRepository } from '../repositories/highlight-schedule.repository';
import type {
  HighlightMovedUpload,
  HighlightScheduleColumns,
} from '../types/highlight-publish-schedule.types';
import type {
  HighlightNewPublication,
  HighlightPublicationChoice,
  HighlightPublicationPatch,
  HighlightUploadRow,
} from '../types/highlight-publication.types';
import type { HighlightUploadRun } from '../types/highlight-upload.types';
import {
  highlightMovedPublishAt,
  highlightScheduleHash,
  highlightScheduleLimits,
  highlightScheduleRefusal,
  highlightScheduleTimes,
  isHighlightPublishLate,
} from '../utilities/highlight-publish-schedule.utility';
import { HighlightYoutubeGateService } from './highlight-youtube-gate.service';

/**
 * Spaced publishing (ADR-313). A request's times are checked against the policy and against the
 * channel before anything is written; an upload that starts too late gets a new time, spaced from
 * the rest of its channel.
 */
@Injectable()
export class HighlightPublicationScheduleService {
  constructor(
    private readonly gate: HighlightYoutubeGateService,
    private readonly publications: HighlightPublicationRepository,
    private readonly times: HighlightScheduleRepository,
  ) {}

  /** One entry per clip, in the order given; none for an unscheduled request. */
  async columns(
    choice: HighlightPublicationChoice,
    clipIds: readonly string[],
  ): Promise<HighlightScheduleColumns[]> {
    const { schedule, visibility } = choice;
    if (schedule === undefined) return [];
    const { policy } = await this.gate.requirePublishing();
    const times = highlightScheduleTimes(schedule, clipIds);
    const limits = highlightScheduleLimits(policy);
    const refusal = highlightScheduleRefusal({
      schedule,
      visibility,
      times,
      limits,
      now: new Date(),
    });
    if (refusal !== null) throw new HighlightError(refusal);
    const scheduleHash = highlightScheduleHash(schedule);
    return times.map((publishAt) => ({
      publishAt,
      scheduleGapMinutes: schedule.gapMinutes,
      scheduleHash,
    }));
  }

  /** All or none. False when a unique key refused the write, so the caller reads who won. */
  async create(
    choice: HighlightPublicationChoice,
    rows: readonly HighlightNewPublication[],
  ): Promise<boolean> {
    if (choice.schedule === undefined) return this.publications.createAll(rows);
    const { userId, accountId, idempotencyKey } = choice;
    const written = await this.times.createSpaced({ userId, accountId, idempotencyKey, rows });
    if (written === HighlightSpacedWrite.TIME_TAKEN) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SCHEDULE_TIME_TAKEN);
    }
    return written === HighlightSpacedWrite.CREATED;
  }

  /** A retried upload: a scheduled one keeps its time unless it was taken meanwhile. */
  requeue(
    row: HighlightPublicationRow,
    patch: HighlightPublicationPatch,
    policy: HighlightPolicySettings,
  ): Promise<boolean> {
    if (row.publishAt === null || row.accountId === null) {
      return this.publications.patchUnchanged(row, patch);
    }
    return this.times.requeue({
      row,
      accountId: row.accountId,
      patch,
      after: this.nextSlot(row.scheduleGapMinutes, policy),
    });
  }

  /** Whether this upload's time has passed or is too near to start on it. */
  isLate(row: HighlightUploadRow, policy: HighlightPolicySettings, now: Date): boolean {
    const publishAt = highlightActivePublishAt(row);
    return (
      publishAt !== null && isHighlightPublishLate(publishAt, highlightScheduleLimits(policy), now)
    );
  }

  /** Gives a late upload its new time and drops its session. Null when the lease is lost. */
  moveLate(run: HighlightUploadRun): Promise<HighlightMovedUpload | null> {
    return this.times.moveLate({
      fence: run.fence,
      accountId: run.row.accountId ?? '',
      leaseExpiresAt: new Date(Date.now() + HIGHLIGHT_UPLOAD_LEASE_MS),
      after: this.nextSlot(run.row.scheduleGapMinutes, run.gate.policy),
    });
  }

  private nextSlot(
    gapMinutes: number | null,
    policy: HighlightPolicySettings,
  ): (latest: Date | null) => Date {
    const limits = highlightScheduleLimits(policy);
    return (latest) =>
      highlightMovedPublishAt(latest, gapMinutes ?? limits.maxGapMinutes, limits, new Date());
  }
}
