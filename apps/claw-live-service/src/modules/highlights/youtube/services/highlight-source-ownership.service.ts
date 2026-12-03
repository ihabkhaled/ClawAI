import { Injectable, Logger } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import { extractYoutubeId } from '../../../sources/utilities/youtube-url.utility';
import { HIGHLIGHT_YOUTUBE_SOURCE_PLATFORM } from '../../contracts/constants/highlight-policy.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import { HighlightYoutubeApiClient } from '../clients/highlight-youtube-api.client';
import { HighlightYoutubeFailure } from '../enums/highlight-youtube-failure.enum';
import { HighlightYoutubeResultKind } from '../enums/highlight-youtube-result-kind.enum';
import { HighlightPublishSourceRepository } from '../repositories/highlight-publish-source.repository';
import type {
  HighlightOwnedSource,
  HighlightOwnerCandidate,
} from '../types/highlight-publication.types';
import { isHighlightYoutubeSource } from '../utilities/highlight-youtube-content.utility';
import { HighlightYoutubeTokenService } from './highlight-youtube-token.service';

/**
 * Clips of a YouTube video may be uploaded only to the channel that owns the video (ADR-258). The
 * proof is YouTube's own answer (videos.list, part=snippet, the channel's token), never anything the
 * user typed, and it is recorded once on the job (`source_channel_id`) so the uploader does not ask
 * Google before every chunk. A source that is not a YouTube link passes untouched.
 */
@Injectable()
export class HighlightSourceOwnershipService {
  private readonly logger = new Logger(HighlightSourceOwnershipService.name);

  constructor(
    private readonly tokens: HighlightYoutubeTokenService,
    private readonly api: HighlightYoutubeApiClient,
    private readonly jobs: HighlightPublishSourceRepository,
  ) {}

  /**
   * null when the source may go to this channel; otherwise the refusal. A definite answer from
   * YouTube that the video is not the channel's is NOT_OWNED. A lookup that could not be made THROWS
   * (the upload checks wait, a request is refused with OWNERSHIP_UNVERIFIED, or REAUTH_REQUIRED for a
   * refused token): never a silent allow.
   */
  async refusal(
    jobId: string,
    source: HighlightOwnedSource,
    account: HighlightOwnerCandidate,
  ): Promise<HighlightErrorCode | null> {
    if (!isHighlightYoutubeSource(source)) return null;
    if (source.platform !== HIGHLIGHT_YOUTUBE_SOURCE_PLATFORM) {
      return HighlightErrorCode.HIGHLIGHT_YOUTUBE_SOURCE_FORBIDDEN;
    }
    if (source.sourceChannelId === account.channelId) return null;
    const videoId = this.videoIdOf(source.watchUrl);
    if (videoId === null) return HighlightErrorCode.HIGHLIGHT_YOUTUBE_SOURCE_NOT_OWNED;
    const owner = await this.lookup(account.id, videoId);
    const owned = owner === account.channelId;
    this.logger.log(`source ownership checked owned=${String(owned)}`);
    if (!owned) return HighlightErrorCode.HIGHLIGHT_YOUTUBE_SOURCE_NOT_OWNED;
    await this.jobs.recordSourceChannel(jobId, account.channelId);
    return null;
  }

  private videoIdOf(watchUrl: string): string | null {
    try {
      return extractYoutubeId(new URL(watchUrl));
    } catch {
      return null;
    }
  }

  /** The channel that owns the video, or null when YouTube lists no such video. */
  private async lookup(accountId: string, videoId: string): Promise<string | null> {
    const token = await this.tokens.accessToken(accountId, false);
    if (token.kind === HighlightYoutubeResultKind.FAILED) throw this.unreadable(token.failure);
    const answer = await this.api.videoChannel(token.value, videoId);
    if (answer.kind === HighlightYoutubeResultKind.FAILED) throw this.unreadable(answer.failure);
    return answer.value;
  }

  private unreadable(failure: HighlightYoutubeFailure): HighlightError {
    this.logger.warn('source ownership could not be verified');
    return new HighlightError(
      failure === HighlightYoutubeFailure.AUTH
        ? HighlightErrorCode.HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED
        : HighlightErrorCode.HIGHLIGHT_YOUTUBE_OWNERSHIP_UNVERIFIED,
    );
  }
}
