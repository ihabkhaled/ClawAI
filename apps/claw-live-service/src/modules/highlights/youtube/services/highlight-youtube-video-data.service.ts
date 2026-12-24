import { Injectable, Logger } from '@nestjs/common';

import { highlightActivePublishAt } from '../../shared/utilities/highlight-active-publish-at.utility';
import { HighlightYoutubeApiClient } from '../clients/highlight-youtube-api.client';
import { HIGHLIGHT_VIDEO_STATUS_BATCH } from '../constants/highlight-youtube-upload.constants';
import {
  HIGHLIGHT_VIDEO_DATA_CANDIDATES,
  HIGHLIGHT_VIDEO_DATA_PURGE_AFTER_MS,
  HIGHLIGHT_VIDEO_DATA_REFRESH_AFTER_MS,
  HIGHLIGHT_VIDEO_DATA_RETRY_MS,
} from '../constants/highlight-youtube.constants';
import { HighlightYoutubeFailure } from '../enums/highlight-youtube-failure.enum';
import { HighlightYoutubeResultKind } from '../enums/highlight-youtube-result-kind.enum';
import { HighlightVideoDataRepository } from '../repositories/highlight-video-data.repository';
import type { HighlightStoredVideo } from '../types/highlight-video-data.types';
import { highlightRemoteVisibility } from '../utilities/highlight-publication-state.utility';
import { highlightKeptVisibility } from '../utilities/highlight-publish-schedule.utility';
import { HighlightYoutubeTokenService } from './highlight-youtube-token.service';

/**
 * YouTube API Services policy III.E.4: stored API data is refreshed or deleted within 30 days. Each
 * uploaded video id is asked about weekly; a video YouTube no longer lists loses its id at once,
 * and an id nobody could confirm for 25 days is deleted.
 */
@Injectable()
export class HighlightYoutubeVideoDataService {
  private readonly logger = new Logger(HighlightYoutubeVideoDataService.name);

  /** When this replica last asked about each upload, so a failing one is not asked every tick. */
  private readonly tried = new Map<string, number>();

  constructor(
    private readonly videos: HighlightVideoDataRepository,
    private readonly tokens: HighlightYoutubeTokenService,
    private readonly api: HighlightYoutubeApiClient,
  ) {}

  /** Needs the sealed tokens, so it runs only with ENCRYPTION_KEY. */
  async refresh(now: Date): Promise<void> {
    const channels = new Map<string, HighlightStoredVideo[]>();
    for (const video of await this.due(now)) {
      if (video.accountId === null) continue;
      this.tried.set(video.id, now.getTime());
      channels.set(video.accountId, [...(channels.get(video.accountId) ?? []), video]);
    }
    for (const [accountId, rows] of channels) await this.refreshChannel(accountId, rows, now);
  }

  /** Deleting needs no key and no Google: it must happen even when nothing else works. */
  async expire(now: Date): Promise<void> {
    const before = new Date(now.getTime() - HIGHLIGHT_VIDEO_DATA_PURGE_AFTER_MS);
    const removed = await this.videos.forgetOlderThan(before, now);
    if (removed > 0) this.logger.log(`stored video ids removed unrefreshed: ${String(removed)}`);
  }

  private async due(now: Date): Promise<HighlightStoredVideo[]> {
    const retryAfter = now.getTime() - HIGHLIGHT_VIDEO_DATA_RETRY_MS;
    for (const [id, at] of this.tried) if (at <= retryAfter) this.tried.delete(id);
    const candidates = await this.videos.listRefreshDue(
      new Date(now.getTime() - HIGHLIGHT_VIDEO_DATA_REFRESH_AFTER_MS),
      HIGHLIGHT_VIDEO_DATA_CANDIDATES,
    );
    return candidates
      .filter((video) => !this.tried.has(video.id))
      .slice(0, HIGHLIGHT_VIDEO_STATUS_BATCH);
  }

  private async refreshChannel(
    accountId: string,
    rows: readonly HighlightStoredVideo[],
    now: Date,
  ): Promise<void> {
    const token = await this.tokens.accessToken(accountId, false);
    if (token.kind === HighlightYoutubeResultKind.FAILED) return;
    const ids = rows.flatMap((row) => (row.videoId === null ? [] : [row.videoId]));
    const answer = await this.api.videoStatuses(token.value, ids);
    if (answer.kind === HighlightYoutubeResultKind.FAILED) {
      // A forced refresh finds a dead grant and asks the user to connect again.
      if (answer.failure === HighlightYoutubeFailure.AUTH) {
        await this.tokens.accessToken(accountId, true);
      }
      return;
    }
    for (const row of rows) {
      const video = answer.value.get(row.videoId ?? '');
      await (video === undefined
        ? this.videos.forget(row.id, now)
        : this.videos.recordSeen(
            row.id,
            highlightKeptVisibility(
              highlightActivePublishAt(row),
              highlightRemoteVisibility(video.privacyStatus),
              now,
            ),
            now,
          ));
    }
  }
}
