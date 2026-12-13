import { setTimeout as pause } from 'node:timers/promises';

import { Inject, Injectable } from '@nestjs/common';

import { HighlightYoutubeAccountStatus } from '../../../../generated/prisma';
import { HighlightGoogleOauthClient } from '../clients/highlight-google-oauth.client';
import {
  HIGHLIGHT_ACCESS_TOKEN_CACHE_MAX,
  HIGHLIGHT_ACCESS_TOKEN_MARGIN_MS,
  HIGHLIGHT_REFRESH_LEASE_MS,
  HIGHLIGHT_REFRESH_WAIT_TRIES,
  HIGHLIGHT_YOUTUBE_TIMINGS,
} from '../constants/highlight-youtube.constants';
import { HighlightYoutubeFailure } from '../enums/highlight-youtube-failure.enum';
import { HighlightYoutubeResultKind } from '../enums/highlight-youtube-result-kind.enum';
import { HighlightYoutubeAccountRepository } from '../repositories/highlight-youtube-account.repository';
import type {
  HighlightGoogleTokens,
  HighlightYoutubeTimings,
} from '../types/highlight-google.types';
import type { HighlightAccessTokenResult } from '../types/highlight-upload.types';
import type {
  HighlightCachedAccessToken,
  HighlightStoredAccount,
} from '../types/highlight-youtube-account.types';
import { highlightFailed, highlightOk } from '../utilities/highlight-google-result.utility';
import { highlightRefreshTokenAad } from '../utilities/highlight-youtube-aad.utility';
import { HighlightYoutubeAppService } from './highlight-youtube-app.service';
import { HighlightYoutubeReauthService } from './highlight-youtube-reauth.service';
import { HighlightSecretSealerService } from '../../shared/services/highlight-secret-sealer.service';

/**
 * Access tokens live in memory only. One refresh runs at a time: per process through one shared
 * promise, across replicas through a short database lease. A dead grant asks the user to connect
 * again.
 */
@Injectable()
export class HighlightYoutubeTokenService {
  private readonly cache = new Map<string, HighlightCachedAccessToken>();
  private readonly pending = new Map<string, Promise<HighlightAccessTokenResult>>();

  constructor(
    private readonly accounts: HighlightYoutubeAccountRepository,
    private readonly app: HighlightYoutubeAppService,
    private readonly sealer: HighlightSecretSealerService,
    private readonly oauth: HighlightGoogleOauthClient,
    private readonly reauth: HighlightYoutubeReauthService,
    @Inject(HIGHLIGHT_YOUTUBE_TIMINGS) private readonly timings: HighlightYoutubeTimings,
  ) {}

  async accessToken(accountId: string, forceRefresh: boolean): Promise<HighlightAccessTokenResult> {
    const account = await this.accounts.findById(accountId);
    if (account?.status !== HighlightYoutubeAccountStatus.ACTIVE) {
      this.forget(accountId);
      return highlightFailed(HighlightYoutubeFailure.AUTH);
    }
    const cached = forceRefresh ? null : this.fresh(account);
    return cached === null ? this.refreshOnce(accountId) : highlightOk(cached);
  }

  forget(accountId: string): void {
    this.cache.delete(accountId);
  }

  private fresh(account: HighlightStoredAccount): string | null {
    const cached = this.cache.get(account.id);
    return cached?.tokenVersion === account.tokenVersion &&
      cached.expiresAtMs - HIGHLIGHT_ACCESS_TOKEN_MARGIN_MS > Date.now()
      ? cached.accessToken
      : null;
  }

  private refreshOnce(accountId: string): Promise<HighlightAccessTokenResult> {
    const running = this.pending.get(accountId);
    if (running !== undefined) return running;
    const started = this.refreshUnderLease(accountId).finally(() => {
      this.pending.delete(accountId);
    });
    this.pending.set(accountId, started);
    return started;
  }

  /** Waits for another replica's refresh, a bounded number of times. */
  private async refreshUnderLease(accountId: string): Promise<HighlightAccessTokenResult> {
    for (let attempt = 0; attempt < HIGHLIGHT_REFRESH_WAIT_TRIES; attempt += 1) {
      const account = await this.accounts.findById(accountId);
      if (account?.status !== HighlightYoutubeAccountStatus.ACTIVE) {
        return highlightFailed(HighlightYoutubeFailure.AUTH);
      }
      const now = new Date();
      const until = new Date(now.getTime() + HIGHLIGHT_REFRESH_LEASE_MS);
      if (await this.accounts.claimRefresh(accountId, account.tokenVersion, now, until)) {
        return this.refresh(account);
      }
      await pause(this.timings.refreshWaitMs);
    }
    return highlightFailed(HighlightYoutubeFailure.TRANSIENT);
  }

  private async refresh(account: HighlightStoredAccount): Promise<HighlightAccessTokenResult> {
    const release = { accountId: account.id, tokenVersion: account.tokenVersion };
    const credentials = await this.app.credentials();
    const refreshToken = this.sealer.open(
      account.refreshTokenCipher,
      highlightRefreshTokenAad(account.userId, account.channelId),
    );
    if (credentials === null) {
      await this.accounts.finishRefresh({ ...release, refreshTokenCipher: null });
      return highlightFailed(HighlightYoutubeFailure.APP);
    }
    if (refreshToken === null) {
      await this.reauth.require(account);
      return highlightFailed(HighlightYoutubeFailure.AUTH);
    }
    const answer = await this.oauth.refresh({ ...credentials, refreshToken });
    if (answer.kind === HighlightYoutubeResultKind.FAILED) {
      await this.accounts.finishRefresh({ ...release, refreshTokenCipher: null });
      if (answer.failure === HighlightYoutubeFailure.AUTH) await this.reauth.require(account);
      return answer;
    }
    return this.keep(account, refreshToken, answer.value);
  }

  /** Stores a replacement refresh token before the access token is used. */
  private async keep(
    account: HighlightStoredAccount,
    previous: string,
    tokens: HighlightGoogleTokens,
  ): Promise<HighlightAccessTokenResult> {
    const replaced = tokens.refreshToken !== null && tokens.refreshToken !== previous;
    const finished = await this.accounts.finishRefresh({
      accountId: account.id,
      tokenVersion: account.tokenVersion,
      refreshTokenCipher: replaced
        ? this.sealer.seal(
            tokens.refreshToken ?? previous,
            highlightRefreshTokenAad(account.userId, account.channelId),
          )
        : null,
    });
    // The row moved on (disconnected or connected again): this token belongs to the old grant.
    if (!finished) return highlightFailed(HighlightYoutubeFailure.TRANSIENT);
    if (this.cache.size >= HIGHLIGHT_ACCESS_TOKEN_CACHE_MAX) this.cache.clear();
    this.cache.set(account.id, {
      accessToken: tokens.accessToken,
      tokenVersion: account.tokenVersion + (replaced ? 1 : 0),
      expiresAtMs: Date.now() + tokens.expiresInSeconds * 1000,
    });
    return highlightOk(tokens.accessToken);
  }
}
