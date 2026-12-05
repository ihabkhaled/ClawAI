import { Injectable } from '@nestjs/common';
import { HighlightErrorCode, type HighlightYoutubeVideosResponse } from '@claw/shared-types';

import { HighlightError } from '../../contracts/errors/highlight.error';
import { HighlightAccessService } from '../../shared/services/highlight-access.service';
import { HighlightYoutubeApiClient } from '../clients/highlight-youtube-api.client';
import { HighlightYoutubeFailure } from '../enums/highlight-youtube-failure.enum';
import { HighlightYoutubeResultKind } from '../enums/highlight-youtube-result-kind.enum';
import { HighlightYoutubeAccountRepository } from '../repositories/highlight-youtube-account.repository';
import type { HighlightYoutubeResult } from '../types/highlight-google.types';
import type { HighlightStoredAccount } from '../types/highlight-youtube-account.types';
import { HighlightYoutubeTokenService } from './highlight-youtube-token.service';

/**
 * The wizard's "pick one of my YouTube videos" (ADR-260): one page of the connected channel's own
 * uploads, or of its finished live streams, read through the official API with the channel's own token. It is new work (the full
 * feature-access rule), reads only a channel the caller owns, and keeps nothing: titles and ids are
 * passed through and never stored, so the 30-day rule for YouTube API data has nothing to age out.
 */
@Injectable()
export class HighlightOwnVideosService {
  constructor(
    private readonly access: HighlightAccessService,
    private readonly accounts: HighlightYoutubeAccountRepository,
    private readonly tokens: HighlightYoutubeTokenService,
    private readonly api: HighlightYoutubeApiClient,
  ) {}

  /** `accountId` null means the caller's first working channel. */
  async list(
    userId: string,
    accountId: string | null,
    cursor: string | null,
  ): Promise<HighlightYoutubeVideosResponse> {
    await this.access.requireNewWork(userId);
    const { account, token } = await this.channel(userId, accountId);
    return this.answered(await this.api.ownUploads(token, account.channelId, cursor));
  }

  /** The finished live streams of the same channel, under the same rules. */
  async listLiveStreams(
    userId: string,
    accountId: string | null,
    cursor: string | null,
  ): Promise<HighlightYoutubeVideosResponse> {
    await this.access.requireNewWork(userId);
    const { account, token } = await this.channel(userId, accountId);
    return this.answered(await this.api.ownCompletedBroadcasts(token, account.channelId, cursor));
  }

  private async channel(
    userId: string,
    accountId: string | null,
  ): Promise<{ account: HighlightStoredAccount; token: string }> {
    const account = await this.account(userId, accountId);
    const token = await this.tokens.accessToken(account.id, false);
    if (token.kind === HighlightYoutubeResultKind.FAILED) throw this.refused(token.failure);
    return { account, token: token.value };
  }

  private answered(
    page: HighlightYoutubeResult<HighlightYoutubeVideosResponse>,
  ): HighlightYoutubeVideosResponse {
    if (page.kind === HighlightYoutubeResultKind.FAILED) throw this.refused(page.failure);
    return page.value;
  }

  /** The caller's own channel; one that is not theirs is the same 404 as one that does not exist. */
  private async account(userId: string, accountId: string | null): Promise<HighlightStoredAccount> {
    const found =
      accountId === null
        ? (await this.accounts.listVisible(userId)).at(0)
        : await this.accounts.findOwned(userId, accountId);
    if (found === undefined || found === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_YOUTUBE_ACCOUNT_NOT_FOUND);
    }
    return found;
  }

  /** A refused token asks the user to connect again; anything else is "YouTube failed". */
  private refused(failure: HighlightYoutubeFailure): HighlightError {
    return new HighlightError(
      failure === HighlightYoutubeFailure.AUTH
        ? HighlightErrorCode.HIGHLIGHT_YOUTUBE_REAUTH_REQUIRED
        : HighlightErrorCode.HIGHLIGHT_YOUTUBE_FAILED,
    );
  }
}
