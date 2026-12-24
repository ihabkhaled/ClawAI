import { Inject, Injectable, Logger } from '@nestjs/common';
import { HighlightErrorCode, HighlightYoutubeAvailability } from '@claw/shared-types';

import { HIGHLIGHT_POLICY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import type { HighlightTiktokGate } from '../types/highlight-tiktok.types';
import { HighlightTiktokAppService } from './highlight-tiktok-app.service';

/**
 * Whether TikTok publishing is open: the feature on, the kill switch off and a configured, enabled
 * TikTok app. Anything unreadable counts as closed.
 */
@Injectable()
export class HighlightTiktokGateService {
  private readonly logger = new Logger(HighlightTiktokGateService.name);

  constructor(
    @Inject(HIGHLIGHT_POLICY_PORT) private readonly policy: HighlightPolicyPort,
    private readonly app: HighlightTiktokAppService,
  ) {}

  /** The gate for new publishing: connect, creator info, publish and sending. */
  async requirePublishing(): Promise<HighlightTiktokGate> {
    const { config } = await this.policy.active();
    if (!config.featureEnabled || config.killSwitch) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_FEATURE_DISABLED);
    }
    const credentials = await this.app.credentials();
    if (credentials === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_TIKTOK_NOT_CONFIGURED);
    }
    if (!credentials.enabled) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_TIKTOK_DISABLED);
    }
    return { policy: config, credentials };
  }

  /** The same gate for the sender: null instead of an error. */
  async openGate(): Promise<HighlightTiktokGate | null> {
    try {
      return await this.requirePublishing();
    } catch (error: unknown) {
      if (!(error instanceof HighlightError)) this.logger.warn('tiktok gate could not be read');
      return null;
    }
  }

  async availability(): Promise<HighlightYoutubeAvailability> {
    if ((await this.app.credentials()) === null) return HighlightYoutubeAvailability.NOT_CONFIGURED;
    return (await this.openGate()) === null
      ? HighlightYoutubeAvailability.DISABLED
      : HighlightYoutubeAvailability.AVAILABLE;
  }
}
