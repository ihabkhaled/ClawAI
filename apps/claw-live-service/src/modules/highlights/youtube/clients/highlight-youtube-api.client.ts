import { Inject, Injectable, Logger } from '@nestjs/common';

import {
  HIGHLIGHT_CHANNEL_ID_PATTERN,
  HIGHLIGHT_CHANNEL_TITLE_MAX_CHARS,
  HIGHLIGHT_YOUTUBE_ENDPOINTS,
  HIGHLIGHT_YOUTUBE_TIMINGS,
} from '../constants/highlight-youtube.constants';
import {
  HIGHLIGHT_CHANNELS_PATH,
  HIGHLIGHT_VIDEO_OWNER_PARTS,
  HIGHLIGHT_VIDEO_STATUS_PARTS,
  HIGHLIGHT_VIDEOS_PATH,
} from '../constants/highlight-youtube-http.constants';
import { HighlightGoogleMethod } from '../enums/highlight-google-method.enum';
import { HighlightYoutubeFailure } from '../enums/highlight-youtube-failure.enum';
import { HighlightYoutubeResultKind } from '../enums/highlight-youtube-result-kind.enum';
import {
  highlightChannelListSchema,
  highlightVideoListSchema,
  highlightVideoOwnerListSchema,
} from '../schemas/highlight-google.schema';
import type {
  HighlightChannel,
  HighlightGoogleEndpoints,
  HighlightRemoteVideo,
  HighlightYoutubeResult,
  HighlightYoutubeTimings,
} from '../types/highlight-google.types';
import { highlightChannelTitle } from '../utilities/highlight-youtube-view.utility';
import { highlightJson, toHighlightRemoteVideo } from '../utilities/highlight-google-parse.utility';
import {
  highlightFailed,
  highlightOk,
  highlightRefusal,
  isHighlightSuccessStatus,
} from '../utilities/highlight-google-result.utility';
import { HighlightGoogleHttpClient } from './highlight-google-http.client';

/** The reads of the YouTube Data API (scope youtube.readonly): own channel, video status, a video's channel. */
@Injectable()
export class HighlightYoutubeApiClient {
  private readonly logger = new Logger(HighlightYoutubeApiClient.name);

  constructor(
    private readonly http: HighlightGoogleHttpClient,
    @Inject(HIGHLIGHT_YOUTUBE_ENDPOINTS) private readonly endpoints: HighlightGoogleEndpoints,
    @Inject(HIGHLIGHT_YOUTUBE_TIMINGS) private readonly timings: HighlightYoutubeTimings,
  ) {}

  /** The signed-in account's channel, or null when it has none. */
  async ownChannel(accessToken: string): Promise<HighlightYoutubeResult<HighlightChannel | null>> {
    const body = await this.read(accessToken, HIGHLIGHT_CHANNELS_PATH, {
      part: 'snippet',
      mine: 'true',
    });
    if (body.kind === HighlightYoutubeResultKind.FAILED) return body;
    const parsed = highlightChannelListSchema.safeParse(body.value);
    if (!parsed.success) return highlightFailed(HighlightYoutubeFailure.UNRECOGNIZED);
    const [channel] = parsed.data.items ?? [];
    if (channel === undefined || !HIGHLIGHT_CHANNEL_ID_PATTERN.test(channel.id)) {
      return highlightOk(null);
    }
    return highlightOk({
      id: channel.id,
      title: highlightChannelTitle(channel.snippet?.title, HIGHLIGHT_CHANNEL_TITLE_MAX_CHARS),
    });
  }

  /** The videos YouTube still lists, by id. A missing id means the video is gone. */
  async videoStatuses(
    accessToken: string,
    ids: readonly string[],
  ): Promise<HighlightYoutubeResult<ReadonlyMap<string, HighlightRemoteVideo>>> {
    const body = await this.read(accessToken, HIGHLIGHT_VIDEOS_PATH, {
      part: HIGHLIGHT_VIDEO_STATUS_PARTS,
      id: ids.join(','),
    });
    if (body.kind === HighlightYoutubeResultKind.FAILED) return body;
    const parsed = highlightVideoListSchema.safeParse(body.value);
    if (!parsed.success) return highlightFailed(HighlightYoutubeFailure.UNRECOGNIZED);
    const videos = new Map<string, HighlightRemoteVideo>();
    for (const item of parsed.data.items ?? []) {
      const video = toHighlightRemoteVideo(item);
      if (video !== null) videos.set(video.id, video);
    }
    return highlightOk(videos);
  }

  /**
   * The channel a video belongs to (videos.list, part=snippet, quota 1), or null when YouTube
   * lists no such video for this token. The only proof that a YouTube-link source is the user's own.
   */
  async videoChannel(
    accessToken: string,
    videoId: string,
  ): Promise<HighlightYoutubeResult<string | null>> {
    const body = await this.read(accessToken, HIGHLIGHT_VIDEOS_PATH, {
      part: HIGHLIGHT_VIDEO_OWNER_PARTS,
      id: videoId,
    });
    if (body.kind === HighlightYoutubeResultKind.FAILED) return body;
    const parsed = highlightVideoOwnerListSchema.safeParse(body.value);
    if (!parsed.success) return highlightFailed(HighlightYoutubeFailure.UNRECOGNIZED);
    const found = (parsed.data.items ?? []).find((item) => item.id === videoId);
    return highlightOk(found?.snippet?.channelId ?? null);
  }

  private async read(
    accessToken: string,
    path: string,
    query: Record<string, string>,
  ): Promise<HighlightYoutubeResult<unknown>> {
    const response = await this.http.send({
      url: `${this.endpoints.apiOrigin}${path}?${new URLSearchParams(query).toString()}`,
      allowedBase: this.endpoints.apiOrigin,
      method: HighlightGoogleMethod.GET,
      headers: { authorization: `Bearer ${accessToken}` },
      timeoutMs: this.timings.requestTimeoutMs,
    });
    if (response === null || !isHighlightSuccessStatus(response.status)) {
      const refusal = highlightRefusal(response);
      this.logger.warn(
        `youtube read ${path} refused status=${String(response?.status ?? 0)} reason=${refusal.reason ?? 'none'}`,
      );
      return refusal;
    }
    return highlightOk(highlightJson(response.text));
  }
}
