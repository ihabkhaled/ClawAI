import { Inject, Injectable, Logger } from '@nestjs/common';
import { HighlightErrorCode, HighlightYoutubeAvailability } from '@claw/shared-types';

import { HIGHLIGHT_YOUTUBE_SOURCE_PLATFORM } from '../../contracts/constants/highlight-policy.constants';
import { HIGHLIGHT_POLICY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import type { HighlightAvailabilityQuery } from '../../contracts/types/highlight-publication.types';
import type { HighlightPublishingGate } from '../types/highlight-youtube-account.types';
import { HighlightYoutubeAccountRepository } from '../repositories/highlight-youtube-account.repository';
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
    private readonly accounts: HighlightYoutubeAccountRepository,
  ) {}

  async availability(query: HighlightAvailabilityQuery): Promise<HighlightYoutubeAvailability> {
    if (query.sourcePlatform === HIGHLIGHT_YOUTUBE_SOURCE_PLATFORM && !(await this.ownJob(query))) {
      return HighlightYoutubeAvailability.SOURCE_IS_YOUTUBE;
    }
    const credentials = await this.app.credentials();
    if (credentials === null) return HighlightYoutubeAvailability.NOT_CONFIGURED;
    const gate = await this.openGate();
    return gate === null
      ? HighlightYoutubeAvailability.DISABLED
      : HighlightYoutubeAvailability.AVAILABLE;
  }

  /**
   * A YouTube-link job, finished or being created, may offer the upload when the user has a connected
   * channel: the video's owner is proven when an upload is asked for (ADR-258, ADR-260). A user with
   * no channel connected is not offered it, and a caller that does not say it is about the user's own
   * video (`ownJob`) is not either.
   */
  private async ownJob(query: HighlightAvailabilityQuery): Promise<boolean> {
    return query.ownJob === true && (await this.accounts.hasActive(query.userId));
  }

  /**
   * The gate for new publishing: connect, publish, retry and visibility. Missing keys are said
   * first: until an administrator enters them, uploading is waiting for keys, not switched off.
   */
  async requirePublishing(): Promise<HighlightPublishingGate> {
    const { config } = await this.policy.active();
    if (!config.featureEnabled || config.killSwitch) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_FEATURE_DISABLED);
    }
    const credentials = await this.app.credentials();
    if (credentials === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_YOUTUBE_NOT_CONFIGURED);
    }
    if (!config.uploadsEnabled || !credentials.enabled) {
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
}
