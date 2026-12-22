import { setTimeout as pause } from 'node:timers/promises';

import { Inject, Injectable } from '@nestjs/common';

import {
  type HighlightTiktokAccount,
  HighlightYoutubeAccountStatus,
} from '../../../../generated/prisma';
import { HighlightSecretSealerService } from '../../shared/services/highlight-secret-sealer.service';
import { HighlightTiktokClient } from '../clients/highlight-tiktok.client';
import {
  HIGHLIGHT_TIKTOK_GRANT_GONE,
  HIGHLIGHT_TIKTOK_REFRESH_LEASE_MS,
  HIGHLIGHT_TIKTOK_REFRESH_WAIT_TRIES,
  HIGHLIGHT_TIKTOK_TIMINGS,
  HIGHLIGHT_TIKTOK_TOKEN_CACHE_MAX,
  HIGHLIGHT_TIKTOK_TOKEN_MARGIN_MS,
} from '../constants/highlight-tiktok.constants';
import { HighlightTiktokResultKind } from '../enums/highlight-tiktok-result-kind.enum';
import { HighlightTiktokAccountRepository } from '../repositories/highlight-tiktok-account.repository';
import type {
  HighlightTiktokCachedToken,
  HighlightTiktokResult,
  HighlightTiktokTimings,
  HighlightTiktokTokens,
} from '../types/highlight-tiktok.types';
import { highlightTiktokTokenAad } from '../utilities/highlight-tiktok-aad.utility';
import { HighlightTiktokAppService } from './highlight-tiktok-app.service';

/**
 * Access tokens live in memory only. TikTok rotates the refresh token on every refresh, so one
 * refresh runs at a time (one shared promise per process, a short database lease across replicas)
 * and the new token is stored before the access token is used.
 *
 * REFUSED means the user must connect again; UNKNOWN means try later.
 */
@Injectable()
export class HighlightTiktokTokenService {
  private readonly cache = new Map<string, HighlightTiktokCachedToken>();
  private readonly pending = new Map<string, Promise<HighlightTiktokResult<string>>>();

  constructor(
    private readonly accounts: HighlightTiktokAccountRepository,
    private readonly app: HighlightTiktokAppService,
    private readonly sealer: HighlightSecretSealerService,
    private readonly client: HighlightTiktokClient,
    @Inject(HIGHLIGHT_TIKTOK_TIMINGS) private readonly timings: HighlightTiktokTimings,
  ) {}

  async accessToken(accountId: string): Promise<HighlightTiktokResult<string>> {
    const account = await this.accounts.findById(accountId);
    if (account?.status !== HighlightYoutubeAccountStatus.ACTIVE) {
      this.forget(accountId);
      return this.gone();
    }
    const cached = this.cache.get(accountId);
    return cached?.tokenVersion === account.tokenVersion &&
      cached.expiresAtMs - HIGHLIGHT_TIKTOK_TOKEN_MARGIN_MS > Date.now()
      ? { kind: HighlightTiktokResultKind.OK, value: cached.accessToken }
      : this.refreshOnce(accountId);
  }

  forget(accountId: string): void {
    this.cache.delete(accountId);
  }

  private refreshOnce(accountId: string): Promise<HighlightTiktokResult<string>> {
    const running = this.pending.get(accountId);
    if (running !== undefined) return running;
    const started = this.refreshUnderLease(accountId).finally(() => {
      this.pending.delete(accountId);
    });
    this.pending.set(accountId, started);
    return started;
  }

  /** Waits for another replica's refresh, a bounded number of times. */
  private async refreshUnderLease(accountId: string): Promise<HighlightTiktokResult<string>> {
    for (let attempt = 0; attempt < HIGHLIGHT_TIKTOK_REFRESH_WAIT_TRIES; attempt += 1) {
      const account = await this.accounts.findById(accountId);
      if (account?.status !== HighlightYoutubeAccountStatus.ACTIVE) return this.gone();
      const now = new Date();
      const until = new Date(now.getTime() + HIGHLIGHT_TIKTOK_REFRESH_LEASE_MS);
      if (await this.accounts.claimRefresh(accountId, account.tokenVersion, now, until)) {
        return this.refresh(account);
      }
      await pause(this.timings.refreshWaitMs);
    }
    return { kind: HighlightTiktokResultKind.UNKNOWN };
  }

  private async refresh(account: HighlightTiktokAccount): Promise<HighlightTiktokResult<string>> {
    const credentials = await this.app.credentials();
    if (credentials === null) {
      await this.accounts.finishRefresh(account.id, account.tokenVersion, null);
      return { kind: HighlightTiktokResultKind.UNKNOWN };
    }
    const refreshToken = this.sealer.open(
      account.refreshTokenCipher,
      highlightTiktokTokenAad(account.userId, account.openId),
    );
    if (refreshToken === null) return this.reauth(account.id);
    const answer = await this.client.refresh({ ...credentials, refreshToken });
    if (answer.kind === HighlightTiktokResultKind.OK) return this.keep(account, answer.value);
    await this.accounts.finishRefresh(account.id, account.tokenVersion, null);
    return answer.kind === HighlightTiktokResultKind.REFUSED &&
      answer.code === HIGHLIGHT_TIKTOK_GRANT_GONE
      ? this.reauth(account.id)
      : { kind: HighlightTiktokResultKind.UNKNOWN };
  }

  private async keep(
    account: HighlightTiktokAccount,
    tokens: HighlightTiktokTokens,
  ): Promise<HighlightTiktokResult<string>> {
    const stored = await this.accounts.finishRefresh(
      account.id,
      account.tokenVersion,
      this.sealer.seal(
        tokens.refreshToken,
        highlightTiktokTokenAad(account.userId, account.openId),
      ),
    );
    // The row moved on (disconnected or connected again): this token belongs to the old grant.
    if (!stored) return { kind: HighlightTiktokResultKind.UNKNOWN };
    if (this.cache.size >= HIGHLIGHT_TIKTOK_TOKEN_CACHE_MAX) this.cache.clear();
    this.cache.set(account.id, {
      accessToken: tokens.accessToken,
      tokenVersion: account.tokenVersion + 1,
      expiresAtMs: Date.now() + tokens.expiresInSeconds * 1000,
    });
    return { kind: HighlightTiktokResultKind.OK, value: tokens.accessToken };
  }

  private async reauth(accountId: string): Promise<HighlightTiktokResult<string>> {
    this.forget(accountId);
    await this.accounts.requireReauth(accountId);
    return this.gone();
  }

  private gone(): HighlightTiktokResult<string> {
    return { kind: HighlightTiktokResultKind.REFUSED, code: HIGHLIGHT_TIKTOK_GRANT_GONE };
  }
}
