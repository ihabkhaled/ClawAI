import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { type HighlightYoutubeAvailability } from '@claw/shared-types';

import type { LivePlatform } from '../../../../generated/prisma';
import { HIGHLIGHT_PUBLICATION_PORT } from '../../contracts/constants/highlight-tokens.constants';
import type { PublicationPort } from '../../contracts/ports/highlight-publication.port';
import { fallbackYoutubeAvailability } from '../utilities/highlight-publish.utility';

/**
 * Whether uploading to YouTube is possible. A job read or the config must still answer when the
 * publication package is missing or failing, so both fall back to "not configured".
 */
@Injectable()
export class HighlightYoutubeStatusService {
  private readonly logger = new Logger(HighlightYoutubeStatusService.name);

  constructor(
    @Optional()
    @Inject(HIGHLIGHT_PUBLICATION_PORT)
    private readonly publications?: PublicationPort,
  ) {}

  async availability(
    userId: string,
    sourcePlatform: LivePlatform | null,
    ownJob = false,
  ): Promise<HighlightYoutubeAvailability> {
    if (this.publications === undefined) return fallbackYoutubeAvailability(sourcePlatform);
    try {
      return await this.publications.availability({ userId, sourcePlatform, ownJob });
    } catch {
      this.logger.warn('YouTube availability could not be read');
      return fallbackYoutubeAvailability(sourcePlatform);
    }
  }
}
