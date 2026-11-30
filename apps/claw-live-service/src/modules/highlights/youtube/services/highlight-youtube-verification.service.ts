import { Injectable } from '@nestjs/common';

import { HighlightYoutubeApiClient } from '../clients/highlight-youtube-api.client';
import {
  HIGHLIGHT_ACCOUNT_BATCH,
  HIGHLIGHT_ACCOUNT_PURGE_AFTER_MS,
  HIGHLIGHT_ACCOUNT_VERIFY_AFTER_MS,
  HIGHLIGHT_ACCOUNT_VERIFY_CANDIDATES,
  HIGHLIGHT_ACCOUNT_VERIFY_RETRY_MS,
} from '../constants/highlight-youtube.constants';
import { HighlightYoutubeFailure } from '../enums/highlight-youtube-failure.enum';
import { HighlightYoutubeResultKind } from '../enums/highlight-youtube-result-kind.enum';
import { HighlightYoutubeAccountRepository } from '../repositories/highlight-youtube-account.repository';
import type { HighlightStoredAccount } from '../types/highlight-youtube-account.types';
import { HighlightYoutubeAccountService } from './highlight-youtube-account.service';
import { HighlightYoutubeReauthService } from './highlight-youtube-reauth.service';
import { HighlightYoutubeTokenService } from './highlight-youtube-token.service';

/**
 * Google allows stored API data only while it is kept fresh: each channel is checked weekly, and
 * one that could not be checked for 25 days is disconnected and its data removed.
 */
@Injectable()
export class HighlightYoutubeVerificationService {
  /**
   * When this replica last tried each channel. Not a column: every token refresh writes the row,
   * so a database timestamp would keep a busy channel from ever being due.
   */
  private readonly tried = new Map<string, number>();

  constructor(
    private readonly accounts: HighlightYoutubeAccountRepository,
    private readonly links: HighlightYoutubeAccountService,
    private readonly tokens: HighlightYoutubeTokenService,
    private readonly reauth: HighlightYoutubeReauthService,
    private readonly api: HighlightYoutubeApiClient,
  ) {}

  /** Checks first and removes after, so a channel due today gets its check before the deadline. */
  async run(now: Date): Promise<void> {
    for (const account of await this.due(now)) await this.verify(account, now);
    await this.removeUnverifiable(now);
  }

  private async due(now: Date): Promise<HighlightStoredAccount[]> {
    const retryAfter = now.getTime() - HIGHLIGHT_ACCOUNT_VERIFY_RETRY_MS;
    for (const [id, at] of this.tried) if (at <= retryAfter) this.tried.delete(id);
    const candidates = await this.accounts.listVerificationDue(
      new Date(now.getTime() - HIGHLIGHT_ACCOUNT_VERIFY_AFTER_MS),
      HIGHLIGHT_ACCOUNT_VERIFY_CANDIDATES,
    );
    return candidates
      .filter((account) => !this.tried.has(account.id))
      .slice(0, HIGHLIGHT_ACCOUNT_BATCH);
  }

  /** Deleting needs no key and no Google. */
  async removeUnverifiable(now: Date): Promise<void> {
    const before = new Date(now.getTime() - HIGHLIGHT_ACCOUNT_PURGE_AFTER_MS);
    for (const stale of await this.accounts.listUnverifiable(before, HIGHLIGHT_ACCOUNT_BATCH)) {
      await this.links.disconnect(stale.userId, stale.id, now);
    }
  }

  private async verify(account: HighlightStoredAccount, now: Date): Promise<void> {
    this.tried.set(account.id, now.getTime());
    const token = await this.tokens.accessToken(account.id, false);
    if (token.kind === HighlightYoutubeResultKind.FAILED) return;
    const channel = await this.api.ownChannel(token.value);
    if (channel.kind === HighlightYoutubeResultKind.OK) {
      if (channel.value?.id === account.channelId) {
        await this.accounts.recordVerified(account.id, channel.value.title, now);
      } else {
        await this.reauth.require(account);
      }
      return;
    }
    if (channel.failure === HighlightYoutubeFailure.AUTH) await this.reauth.require(account);
  }
}
