import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  HighlightErrorCode,
  type HighlightPolicyConfig,
  HighlightYoutubeAvailability,
} from '@claw/shared-types';

import { HIGHLIGHT_YOUTUBE_SOURCE_PLATFORM } from '../../contracts/constants/highlight-policy.constants';
import { HIGHLIGHT_POLICY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import type { HighlightAvailabilityQuery } from '../../contracts/types/highlight-publication.types';
import type { HighlightPublishingGate } from '../types/highlight-youtube-account.types';
import { HighlightYoutubeAppService } from './highlight-youtube-app.service';

/**
 * Whether publishing is open: the feature on, the kill switch off, uploads on in the policy and a
 * configured, enabled Google app. Anything unreadable counts as closed.
 */
@Injectable()
export class HighlightYoutubeGateService {
  private readonly logger = new Logger(HighlightYoutubeGateService.name);

  constructor(
    @Inject(HIGHLIGHT_POLICY_PORT) private readonly policy: HighlightPolicyPort,
    private readonly app: HighlightYoutubeAppService,
  ) {}

  async availability(query: HighlightAvailabilityQuery): Promise<HighlightYoutubeAvailability> {
    if (query.sourcePlatform === HIGHLIGHT_YOUTUBE_SOURCE_PLATFORM) {
      return HighlightYoutubeAvailability.SOURCE_IS_YOUTUBE;
    }
    const credentials = await this.app.credentials();
    if (credentials === null) return HighlightYoutubeAvailability.NOT_CONFIGURED;
    const gate = await this.openGate();
    return gate === null
      ? HighlightYoutubeAvailability.DISABLED
      : HighlightYoutubeAvailability.AVAILABLE;
  }

  /** The gate for new publishing: connect, publish, retry and visibility. */
  async requirePublishing(): Promise<HighlightPublishingGate> {
    const { config } = await this.policy.active();
    const refusal = this.policyRefusal(config);
    if (refusal !== null) throw new HighlightError(refusal);
    const credentials = await this.app.credentials();
    if (credentials === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_YOUTUBE_NOT_CONFIGURED);
    }
    if (!credentials.enabled) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_YOUTUBE_UPLOADS_DISABLED);
    }
    return { policy: config, credentials };
  }

  /** The same gate for the uploader: null instead of an error. */
  async openGate(): Promise<HighlightPublishingGate | null> {
    try {
      return await this.requirePublishing();
    } catch (error: unknown) {
      if (!(error instanceof HighlightError)) this.logger.warn('publishing gate could not be read');
      return null;
    }
  }

  private policyRefusal(config: HighlightPolicyConfig): HighlightErrorCode | null {
    if (!config.featureEnabled || config.killSwitch) {
      return HighlightErrorCode.HIGHLIGHT_FEATURE_DISABLED;
    }
    return config.uploadsEnabled ? null : HighlightErrorCode.HIGHLIGHT_YOUTUBE_UPLOADS_DISABLED;
  }
}
