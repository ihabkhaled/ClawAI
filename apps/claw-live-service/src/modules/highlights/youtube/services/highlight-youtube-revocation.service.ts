import { Injectable, Logger } from '@nestjs/common';

import { HighlightGoogleOauthClient } from '../clients/highlight-google-oauth.client';
import {
  HIGHLIGHT_ACCOUNT_BATCH,
  HIGHLIGHT_REVOCATION_DEADLINE_MS,
  HIGHLIGHT_REVOCATION_RETRY_MS,
} from '../constants/highlight-youtube.constants';
import { HighlightYoutubeAccountRepository } from '../repositories/highlight-youtube-account.repository';
import type { HighlightStoredAccount } from '../types/highlight-youtube-account.types';
import { highlightRefreshTokenAad } from '../utilities/highlight-youtube-aad.utility';
import { HighlightSecretSealerService } from '../../shared/services/highlight-secret-sealer.service';

/** Ends a Google grant. YouTube videos already uploaded stay on YouTube. */
@Injectable()
export class HighlightYoutubeRevocationService {
  private readonly logger = new Logger(HighlightYoutubeRevocationService.name);

  constructor(
    private readonly accounts: HighlightYoutubeAccountRepository,
    private readonly sealer: HighlightSecretSealerService,
    private readonly oauth: HighlightGoogleOauthClient,
  ) {}

  /** True when the grant is gone, or the stored token cannot be read and so cannot be sent. */
  async revoke(account: HighlightStoredAccount): Promise<boolean> {
    const grant = this.sealer.open(
      account.refreshTokenCipher,
      highlightRefreshTokenAad(account.userId, account.channelId),
    );
    if (grant === null) {
      this.logger.error(`channel link ${account.id}: the stored token cannot be opened`);
      return true;
    }
    return this.oauth.revoke(grant);
  }

  /**
   * A disconnected row: revoke and delete it. A failure is retried hourly; after seven days the
   * token is destroyed anyway (the user can remove the access in their Google account).
   */
  async finish(account: HighlightStoredAccount, now: Date): Promise<void> {
    const revoked = await this.revoke(account);
    const disconnectedAt = account.lastVerifiedAt ?? account.updatedAt;
    const expired = now.getTime() - disconnectedAt.getTime() >= HIGHLIGHT_REVOCATION_DEADLINE_MS;
    if (revoked || expired) {
      if (!revoked)
        this.logger.error(`channel link ${account.id}: grant not revoked, token destroyed`);
      await this.accounts.deleteRevoked(account.id);
      return;
    }
    await this.accounts.deferRevocation(
      account.id,
      new Date(now.getTime() + HIGHLIGHT_REVOCATION_RETRY_MS),
    );
  }

  async retryDue(now: Date): Promise<void> {
    for (const account of await this.accounts.listRevocationsDue(now, HIGHLIGHT_ACCOUNT_BATCH)) {
      await this.finish(account, now);
    }
  }
}
