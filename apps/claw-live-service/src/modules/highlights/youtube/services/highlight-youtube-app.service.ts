import { Injectable, Logger } from '@nestjs/common';
import {
  type HighlightAdminYoutubeAppUpdateRequest,
  type HighlightAdminYoutubeAppView,
  HighlightErrorCode,
} from '@claw/shared-types';

import { AppConfig } from '../../../../app/config/app.config';
import { HighlightError } from '../../contracts/errors/highlight.error';
import { HighlightYoutubeAppRepository } from '../repositories/highlight-youtube-app.repository';
import type {
  HighlightStoredYoutubeApp,
  HighlightYoutubeCredentials,
} from '../types/highlight-youtube-account.types';
import { highlightClientSecretAad } from '../utilities/highlight-youtube-aad.utility';
import { highlightRedirectUri } from '../utilities/highlight-youtube-oauth.utility';
import { HighlightYoutubeSealerService } from './highlight-youtube-sealer.service';

/** The Google OAuth app an administrator enters. The secret is write-only and never returned. */
@Injectable()
export class HighlightYoutubeAppService {
  private readonly logger = new Logger(HighlightYoutubeAppService.name);

  constructor(
    private readonly repository: HighlightYoutubeAppRepository,
    private readonly sealer: HighlightYoutubeSealerService,
  ) {}

  async view(): Promise<HighlightAdminYoutubeAppView> {
    return this.toView(await this.repository.find());
  }

  async update(
    adminId: string,
    input: HighlightAdminYoutubeAppUpdateRequest,
  ): Promise<HighlightAdminYoutubeAppView> {
    // A fixed address, so nobody can point users' consent and codes at another host.
    if (input.redirectUri !== this.redirectUri()) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SETTINGS_INVALID);
    }
    const current = await this.repository.find();
    const saved = await this.repository.save({
      clientId: input.clientId,
      clientSecretCipher: this.secretCipher(input, current),
      redirectUri: input.redirectUri,
      enabled: input.enabled,
      updatedBy: adminId,
    });
    this.logger.log(
      `youtube app updated by admin ${adminId}: clientChanged=${String(current?.clientId !== input.clientId)} secretReplaced=${String(input.clientSecret !== undefined)} enabled=${String(input.enabled)}`,
    );
    return this.toView(saved);
  }

  /** The usable app, or null while it is not fully configured or its secret cannot be opened. */
  async credentials(): Promise<HighlightYoutubeCredentials | null> {
    const stored = await this.repository.find();
    if (typeof stored?.clientId !== 'string' || stored.clientSecretCipher === null) return null;
    const clientSecret = this.sealer.open(
      stored.clientSecretCipher,
      highlightClientSecretAad(stored.clientId),
    );
    const redirectUri = this.redirectUri();
    return clientSecret === null || stored.redirectUri !== redirectUri
      ? null
      : { clientId: stored.clientId, clientSecret, redirectUri, enabled: stored.enabled };
  }

  /** A new secret is sealed. Keeping the stored one is allowed only for the same client id. */
  private secretCipher(
    input: HighlightAdminYoutubeAppUpdateRequest,
    current: HighlightStoredYoutubeApp | null,
  ): string {
    const aad = highlightClientSecretAad(input.clientId);
    if (input.clientSecret !== undefined) return this.sealer.seal(input.clientSecret, aad);
    const kept = current?.clientId === input.clientId ? current.clientSecretCipher : null;
    if (kept === null || this.sealer.open(kept, aad) === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SETTINGS_INVALID);
    }
    return kept;
  }

  private redirectUri(): string {
    return highlightRedirectUri(AppConfig.get().CLAW_HOSTNAME);
  }

  private toView(stored: HighlightStoredYoutubeApp | null): HighlightAdminYoutubeAppView {
    return {
      clientId: stored?.clientId ?? null,
      hasClientSecret: (stored?.clientSecretCipher ?? null) !== null,
      redirectUri: this.redirectUri(),
      enabled: stored?.enabled ?? false,
      updatedAt: stored?.updatedAt.toISOString() ?? null,
    };
  }
}
