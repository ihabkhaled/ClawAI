import { Injectable, Logger } from '@nestjs/common';
import {
  type HighlightAdminTiktokAppUpdateRequest,
  type HighlightAdminTiktokAppView,
  HighlightErrorCode,
  HighlightYoutubeAppRequirement,
  HighlightYoutubeAppState,
} from '@claw/shared-types';

import { AppConfig } from '../../../../app/config/app.config';
import type { HighlightTiktokAppConfig } from '../../../../generated/prisma';
import { HighlightError } from '../../contracts/errors/highlight.error';
import { HIGHLIGHT_MEDIA_URL_PREFIX } from '../../delivery/constants/highlight-delivery.constants';
import { HighlightSecretSealerService } from '../../shared/services/highlight-secret-sealer.service';
import {
  HIGHLIGHT_TIKTOK_CALLBACK_PATH,
  HIGHLIGHT_TIKTOK_NO_APP,
} from '../constants/highlight-tiktok.constants';
import { HighlightTiktokAppRepository } from '../repositories/highlight-tiktok-app.repository';
import type { HighlightTiktokCredentials } from '../types/highlight-tiktok.types';
import { highlightTiktokSecretAad } from '../utilities/highlight-tiktok-aad.utility';

/**
 * The TikTok app an administrator enters. The secret is write-only and never returned. Until it is
 * entered, TikTok publishing is closed and the view says what is missing, with the two addresses to
 * register with TikTok.
 */
@Injectable()
export class HighlightTiktokAppService {
  private readonly logger = new Logger(HighlightTiktokAppService.name);

  constructor(
    private readonly repository: HighlightTiktokAppRepository,
    private readonly sealer: HighlightSecretSealerService,
  ) {}

  async view(): Promise<HighlightAdminTiktokAppView> {
    return this.toView(await this.repository.find());
  }

  async update(
    adminId: string,
    input: HighlightAdminTiktokAppUpdateRequest,
  ): Promise<HighlightAdminTiktokAppView> {
    if (!this.sealer.isReady()) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_TIKTOK_NOT_CONFIGURED);
    }
    const current = await this.repository.find();
    const saved = await this.repository.save({
      clientKey: input.clientKey,
      clientSecretCipher: this.secretCipher(input, current),
      redirectUri: this.redirectUri(),
      enabled: input.enabled,
      audited: input.audited,
      updatedBy: adminId,
    });
    this.logger.log(
      `tiktok app updated by admin ${adminId}: clientChanged=${String(current?.clientKey !== input.clientKey)} secretReplaced=${String(input.clientSecret !== undefined)} enabled=${String(input.enabled)} audited=${String(input.audited)}`,
    );
    return this.toView(saved);
  }

  /**
   * TikTok itself refused a public post as unaudited, so the `audited` claim is wrong: switch it off,
   * so that nobody can queue a public post again until an administrator turns it on after the audit.
   */
  async markUnaudited(): Promise<void> {
    if (await this.repository.clearAudited()) {
      this.logger.warn(
        'tiktok refused a public post as unaudited: the audited switch was turned off; turn it on only after TikTok passes the Content Posting API audit',
      );
    }
  }

  /** The usable app, or null while it is not fully configured or its secret cannot be opened. */
  async credentials(): Promise<HighlightTiktokCredentials | null> {
    const stored = await this.repository.find();
    if (typeof stored?.clientKey !== 'string' || stored.clientSecretCipher === null) return null;
    const { clientKey, enabled, audited } = stored;
    const clientSecret = this.sealer.open(
      stored.clientSecretCipher,
      highlightTiktokSecretAad(clientKey),
    );
    const redirectUri = this.redirectUri();
    return clientSecret === null || stored.redirectUri !== redirectUri
      ? null
      : { clientKey, clientSecret, redirectUri, enabled, audited };
  }

  /** A new secret is sealed. Keeping the stored one is allowed only for the same client key. */
  private secretCipher(
    input: HighlightAdminTiktokAppUpdateRequest,
    current: HighlightTiktokAppConfig | null,
  ): string {
    const aad = highlightTiktokSecretAad(input.clientKey);
    if (input.clientSecret !== undefined) return this.sealer.seal(input.clientSecret, aad);
    const kept = current?.clientKey === input.clientKey ? current.clientSecretCipher : null;
    if (kept === null || this.sealer.open(kept, aad) === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SETTINGS_INVALID);
    }
    return kept;
  }

  private redirectUri(): string {
    return `https://${AppConfig.get().CLAW_HOSTNAME}${HIGHLIGHT_TIKTOK_CALLBACK_PATH}`;
  }

  private toView(stored: HighlightTiktokAppConfig | null): HighlightAdminTiktokAppView {
    const missing = this.missing(stored);
    const saved = stored ?? HIGHLIGHT_TIKTOK_NO_APP;
    const { enabled, audited } = saved;
    const configured = missing.length === 0;
    const ready = enabled ? HighlightYoutubeAppState.READY : HighlightYoutubeAppState.DISABLED;
    return {
      clientKey: saved.clientKey,
      hasClientSecret: saved.clientSecretCipher !== null,
      redirectUri: this.redirectUri(),
      pullUrlPrefix: `https://${AppConfig.get().CLAW_HOSTNAME}${HIGHLIGHT_MEDIA_URL_PREFIX}`,
      enabled,
      audited,
      updatedAt: saved.updatedAt?.toISOString() ?? null,
      configured,
      state: configured ? ready : HighlightYoutubeAppState.NOT_CONFIGURED,
      missing,
    };
  }

  /** What `credentials()` would need, named one by one. */
  private missing(stored: HighlightTiktokAppConfig | null): HighlightYoutubeAppRequirement[] {
    const hasKey = this.sealer.isReady();
    const clientKey = stored?.clientKey ?? null;
    const cipher = stored?.clientSecretCipher ?? null;
    const isSecretUsable =
      clientKey !== null &&
      cipher !== null &&
      (!hasKey || this.sealer.open(cipher, highlightTiktokSecretAad(clientKey)) !== null);
    const isMovedAddress = clientKey !== null && stored?.redirectUri !== this.redirectUri();
    const checks: Array<[boolean, HighlightYoutubeAppRequirement]> = [
      [!hasKey, HighlightYoutubeAppRequirement.ENCRYPTION_KEY],
      [clientKey === null, HighlightYoutubeAppRequirement.CLIENT_ID],
      [!isSecretUsable, HighlightYoutubeAppRequirement.CLIENT_SECRET],
      [isMovedAddress, HighlightYoutubeAppRequirement.REDIRECT_URI],
    ];
    return checks.filter(([isMissing]) => isMissing).map(([, requirement]) => requirement);
  }
}
