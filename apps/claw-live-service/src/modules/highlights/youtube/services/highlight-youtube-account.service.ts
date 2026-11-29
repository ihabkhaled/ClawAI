import { Injectable, Logger } from '@nestjs/common';
import { HighlightErrorCode, type HighlightYoutubeAccountsResponse } from '@claw/shared-types';

import { HighlightError } from '../../contracts/errors/highlight.error';
import { HIGHLIGHT_PURGE_REVOKE_TRIES } from '../constants/highlight-youtube.constants';
import { HighlightYoutubeAccountRepository } from '../repositories/highlight-youtube-account.repository';
import type { HighlightStoredAccount } from '../types/highlight-youtube-account.types';
import { toHighlightAccountView } from '../utilities/highlight-youtube-view.utility';
import { HighlightYoutubeGateService } from './highlight-youtube-gate.service';
import { HighlightYoutubeRevocationService } from './highlight-youtube-revocation.service';
import { HighlightYoutubeTokenService } from './highlight-youtube-token.service';

/**
 * A user's linked channels. Reading and disconnecting always work, also with the feature off, so
 * people can always take their grant back.
 */
@Injectable()
export class HighlightYoutubeAccountService {
  private readonly logger = new Logger(HighlightYoutubeAccountService.name);

  constructor(
    private readonly accounts: HighlightYoutubeAccountRepository,
    private readonly gate: HighlightYoutubeGateService,
    private readonly revocations: HighlightYoutubeRevocationService,
    private readonly tokens: HighlightYoutubeTokenService,
  ) {}

  async list(userId: string): Promise<HighlightYoutubeAccountsResponse> {
    const [availability, rows] = await Promise.all([
      this.gate.availability({ userId, sourcePlatform: null }),
      this.accounts.listVisible(userId),
    ]);
    return { availability, items: rows.map(toHighlightAccountView) };
  }

  /** Cancels the channel's uploads, deletes its data now and revokes the grant. */
  async disconnect(userId: string, accountId: string, now: Date = new Date()): Promise<void> {
    const owned = await this.accounts.findOwned(userId, accountId);
    if (owned === null || !(await this.accounts.markRevoked(userId, accountId, now))) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_YOUTUBE_ACCOUNT_NOT_FOUND);
    }
    this.tokens.forget(accountId);
    const revoked = await this.accounts.findById(accountId);
    if (revoked !== null) await this.revocations.finish(revoked, now);
  }

  /**
   * A deleted user: every grant is revoked (a few tries; an unreachable Google is logged, never
   * thrown, as the port requires) and every row removed. Running it again finds nothing.
   */
  async purgeUser(userId: string): Promise<void> {
    for (const account of await this.accounts.listAllForUser(userId)) {
      if (!(await this.revokeWithTries(account))) {
        this.logger.error('account purge: a YouTube grant could not be revoked');
      }
      this.tokens.forget(account.id);
    }
    await this.accounts.deleteAllForUser(userId);
  }

  private async revokeWithTries(account: HighlightStoredAccount): Promise<boolean> {
    for (let attempt = 0; attempt < HIGHLIGHT_PURGE_REVOKE_TRIES; attempt += 1) {
      if (await this.revocations.revoke(account)) return true;
    }
    return false;
  }
}
