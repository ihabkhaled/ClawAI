import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  type HighlightAdminYoutubeAppUpdateRequest,
  type HighlightAdminYoutubeAppView,
  HighlightErrorCode,
  HighlightYoutubeAppRequirement,
  HighlightYoutubeAppState,
} from '@claw/shared-types';

import { AppConfig } from '../../../../app/config/app.config';
import { HIGHLIGHT_POLICY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import { HighlightYoutubeAppRepository } from '../repositories/highlight-youtube-app.repository';
import type {
  HighlightStoredYoutubeApp,
  HighlightYoutubeCredentials,
} from '../types/highlight-youtube-account.types';
import { highlightClientSecretAad } from '../utilities/highlight-youtube-aad.utility';
import { highlightRedirectUri } from '../utilities/highlight-youtube-oauth.utility';
import { HighlightSecretSealerService } from '../../shared/services/highlight-secret-sealer.service';

/**
 * The Google OAuth app an administrator enters. The secret is write-only and never returned. Until
 * it is entered, publishing is present and waiting for keys: the view says what is missing and gives
 * the exact redirect address to register with Google.
 */
@Injectable()
export class HighlightYoutubeAppService {
  private readonly logger = new Logger(HighlightYoutubeAppService.name);

  constructor(
    private readonly repository: HighlightYoutubeAppRepository,
    private readonly sealer: HighlightSecretSealerService,
    @Inject(HIGHLIGHT_POLICY_PORT) private readonly policy: HighlightPolicyPort,
  ) {}

  async view(): Promise<HighlightAdminYoutubeAppView> {
    return this.toView(await this.repository.find());
  }

  async update(
    adminId: string,
    input: HighlightAdminYoutubeAppUpdateRequest,
  ): Promise<HighlightAdminYoutubeAppView> {
    // A fixed address, so nobody can point users' consent and codes at another host.
    if (input.redirectUri !== undefined && input.redirectUri !== this.redirectUri()) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SETTINGS_INVALID);
    }
    const current = await this.repository.find();
    const saved = await this.repository.save({
      clientId: input.clientId,
      clientSecretCipher: this.secretCipher(input, current),
      redirectUri: this.redirectUri(),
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

  private async toView(
    stored: HighlightStoredYoutubeApp | null,
  ): Promise<HighlightAdminYoutubeAppView> {
    const missing = this.missing(stored);
    const enabled = stored?.enabled ?? false;
    return {
      clientId: stored?.clientId ?? null,
      hasClientSecret: (stored?.clientSecretCipher ?? null) !== null,
      redirectUri: this.redirectUri(),
      enabled,
      updatedAt: stored?.updatedAt.toISOString() ?? null,
      configured: missing.length === 0,
      state: this.state(missing.length === 0, enabled),
      missing,
      uploadsEnabledByPolicy: await this.uploadsEnabledByPolicy(),
    };
  }

  /** What `credentials()` would need, named one by one. */
  private missing(stored: HighlightStoredYoutubeApp | null): HighlightYoutubeAppRequirement[] {
    const hasKey = this.sealer.isReady();
    const clientId = stored?.clientId ?? null;
    const cipher = stored?.clientSecretCipher ?? null;
    const isSecretUsable =
      clientId !== null &&
      cipher !== null &&
      (!hasKey || this.sealer.open(cipher, highlightClientSecretAad(clientId)) !== null);
    const isMovedAddress = clientId !== null && stored?.redirectUri !== this.redirectUri();
    const checks: Array<[boolean, HighlightYoutubeAppRequirement]> = [
      [!hasKey, HighlightYoutubeAppRequirement.ENCRYPTION_KEY],
      [clientId === null, HighlightYoutubeAppRequirement.CLIENT_ID],
      [!isSecretUsable, HighlightYoutubeAppRequirement.CLIENT_SECRET],
      [isMovedAddress, HighlightYoutubeAppRequirement.REDIRECT_URI],
    ];
    return checks.filter(([isMissing]) => isMissing).map(([, requirement]) => requirement);
  }

  private state(configured: boolean, enabled: boolean): HighlightYoutubeAppState {
    if (!configured) return HighlightYoutubeAppState.NOT_CONFIGURED;
    return enabled ? HighlightYoutubeAppState.READY : HighlightYoutubeAppState.DISABLED;
  }

  /** Null when the policy cannot be read. */
  private async uploadsEnabledByPolicy(): Promise<boolean | null> {
    try {
      return (await this.policy.active()).config.uploadsEnabled;
    } catch {
      return null;
    }
  }
}
