import { Injectable } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightPublicationStatus } from '../../../../generated/prisma';
import { highlightActivePublishAt } from '../../shared/utilities/highlight-active-publish-at.utility';
import { HighlightYoutubeApiClient } from '../clients/highlight-youtube-api.client';
import {
  HIGHLIGHT_PROCESSING_GIVE_UP_MS,
  HIGHLIGHT_UPLOAD_SWEEP_BATCH,
  HIGHLIGHT_VIDEO_STATUS_BATCH,
} from '../constants/highlight-youtube-upload.constants';
import { HighlightYoutubeFailure } from '../enums/highlight-youtube-failure.enum';
import { HighlightYoutubeResultKind } from '../enums/highlight-youtube-result-kind.enum';
import { HighlightUploadQueueRepository } from '../repositories/highlight-upload-queue.repository';
import type { HighlightRemoteVideo } from '../types/highlight-google.types';
import type { HighlightUploadRow } from '../types/highlight-publication.types';
import {
  highlightEndedPatch,
  highlightProcessingVerdict,
  highlightRemoteVisibility,
  highlightVerdictPatch,
} from '../utilities/highlight-publication-state.utility';
import { highlightKeptVisibility } from '../utilities/highlight-publish-schedule.utility';
import { highlightRequeueAt } from '../utilities/highlight-upload-schedule.utility';
import { HighlightPublicationEventService } from '../services/highlight-publication-event.service';
import { HighlightYoutubeTokenService } from '../services/highlight-youtube-token.service';

/**
 * Asks YouTube what became of uploaded videos, one videos.list call per channel, each time less
 * often. After nine days it stops and the user checks YouTube Studio.
 */
@Injectable()
export class HighlightProcessingManager {
  constructor(
    private readonly queue: HighlightUploadQueueRepository,
    private readonly tokens: HighlightYoutubeTokenService,
    private readonly api: HighlightYoutubeApiClient,
    private readonly events: HighlightPublicationEventService,
  ) {}

  async poll(now: Date): Promise<void> {
    await this.giveUp(now);
    const channels = new Map<string, HighlightUploadRow[]>();
    for (const row of await this.queue.listProcessingDue(now, HIGHLIGHT_VIDEO_STATUS_BATCH)) {
      const next = highlightRequeueAt(row.createdAt, now);
      if (row.accountId === null || row.videoId === null) continue;
      if (!(await this.queue.claimPoll(row.id, row.nextAttemptAt, next))) continue;
      channels.set(row.accountId, [...(channels.get(row.accountId) ?? []), row]);
    }
    for (const [accountId, rows] of channels) await this.pollChannel(accountId, rows, now);
  }

  private async pollChannel(
    accountId: string,
    rows: readonly HighlightUploadRow[],
    now: Date,
  ): Promise<void> {
    const videos = await this.statuses(
      accountId,
      rows.flatMap((row) => (row.videoId === null ? [] : [row.videoId])),
    );
    if (videos === null) return;
    for (const row of rows) {
      const video = videos.get(row.videoId ?? '') ?? null;
      const patch = highlightVerdictPatch(
        highlightProcessingVerdict(video),
        highlightKeptVisibility(
          highlightActivePublishAt(row),
          highlightRemoteVisibility(video?.privacyStatus ?? null),
          now,
        ),
        now,
      );
      // A listed video is a fresh confirmation of the id we keep (YouTube's 30-day rule).
      const seen = video === null ? {} : { videoCheckedAt: now };
      if (patch !== null && (await this.queue.settleProcessing(row.id, { ...patch, ...seen }))) {
        await this.events.announce(row.id);
      }
    }
  }

  /** Null when YouTube could not be asked: the next check is already scheduled. */
  private async statuses(
    accountId: string,
    ids: readonly string[],
  ): Promise<ReadonlyMap<string, HighlightRemoteVideo> | null> {
    const token = await this.tokens.accessToken(accountId, false);
    if (token.kind === HighlightYoutubeResultKind.FAILED) return null;
    const answer = await this.api.videoStatuses(token.value, ids);
    if (answer.kind === HighlightYoutubeResultKind.OK) return answer.value;
    // A forced refresh finds a dead grant and asks the user to connect again.
    if (answer.failure === HighlightYoutubeFailure.AUTH) {
      await this.tokens.accessToken(accountId, true);
    }
    return null;
  }

  private async giveUp(now: Date): Promise<void> {
    const before = new Date(now.getTime() - HIGHLIGHT_PROCESSING_GIVE_UP_MS);
    for (const id of await this.queue.listStuckProcessing(before, HIGHLIGHT_UPLOAD_SWEEP_BATCH)) {
      const patch = highlightEndedPatch(
        HighlightPublicationStatus.OUTCOME_UNKNOWN,
        HighlightErrorCode.HIGHLIGHT_YOUTUBE_OUTCOME_UNKNOWN,
        now,
      );
      if (await this.queue.settleProcessing(id, patch)) await this.events.announce(id);
    }
  }
}
