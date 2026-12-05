import {
  HighlightErrorCode,
  type HighlightProbeResponse,
  HighlightYoutubeAvailability,
} from '@claw/shared-types';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';

import { LivePlatform } from '../../../../generated/prisma';
import { HIGHLIGHT_SOURCE_SECONDS_CEILING } from '../../contracts/constants/highlight-limits.constants';
import { HIGHLIGHT_DEFAULT_PROBES_PER_USER_PER_DAY } from '../../contracts/constants/highlight-policy.constants';
import { HIGHLIGHT_PUBLICATION_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { requireHighlightYoutubeDownload } from '../../contracts/utilities/highlight-youtube-download.utility';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { PublicationPort } from '../../contracts/ports/highlight-publication.port';
import { HighlightAccessService } from '../../shared/services/highlight-access.service';
import type { HighlightCallerAccess } from '../../shared/types/highlight-access.types';
import { HighlightProbeQuotaRepository } from '../repositories/highlight-probe-quota.repository';
import { HighlightSourceProbeService } from './highlight-source-probe.service';

/**
 * `POST /highlights/sources/probe`. It is new work: it needs the feature-access rule. The length
 * limit is the caller's plan; a platform the policy denies is refused before any fetch. The retired
 * plan `enabled` flag does not stop a probe. One probe per user at a time and the policy's
 * `probesPerUserPerDay` (60 when unset) per UTC day; a counter that cannot be kept refuses.
 */
@Injectable()
export class HighlightProbeRouteService {
  private readonly logger = new Logger(HighlightProbeRouteService.name);
  private readonly probing = new Set<string>();

  constructor(
    private readonly probes: HighlightSourceProbeService,
    private readonly quota: HighlightProbeQuotaRepository,
    private readonly access: HighlightAccessService,
    @Optional()
    @Inject(HIGHLIGHT_PUBLICATION_PORT)
    private readonly publications?: PublicationPort,
  ) {}

  async probe(userId: string, url: string): Promise<HighlightProbeResponse> {
    if (this.probing.has(userId)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_CONCURRENCY_LIMIT);
    }
    this.probing.add(userId);
    try {
      return await this.probeAs(userId, url, await this.access.requireNewWork(userId));
    } finally {
      this.probing.delete(userId);
    }
  }

  private async probeAs(
    userId: string,
    url: string,
    { plan, policy }: HighlightCallerAccess,
  ): Promise<HighlightProbeResponse> {
    const { config } = policy;
    // A refused YouTube link is not counted: nothing is read for it (ADR-272).
    requireHighlightYoutubeDownload(config, url);
    await this.countAgainstToday(userId, config.probesPerUserPerDay);
    const { probe } = await this.probes.probeDetailed({
      userId,
      url,
      maxSeconds: Math.min(plan.maxSourceSeconds, HIGHLIGHT_SOURCE_SECONDS_CEILING),
      deniedPlatforms: config.deniedPlatforms,
      youtubeBlocked: config.youtubeDownloadEnabled === false,
    });
    return {
      probeToken: probe.probeToken,
      expiresAt: probe.expiresAt.toISOString(),
      platform: probe.platform,
      watchUrl: probe.watchUrl,
      title: probe.title,
      durationMs: probe.durationMs,
      width: probe.width,
      height: probe.height,
      youtubeUpload: await this.youtubeAvailability(userId, probe.platform),
    };
  }

  /** Counted just before the source is read, so every probe that reaches it counts. */
  private async countAgainstToday(userId: string, allowed: number | undefined): Promise<void> {
    const count = await this.quota
      .countProbe(userId, new Date().toISOString().slice(0, 10))
      .catch(() => null);
    if (count === null) {
      this.logger.warn('the daily probe counter is unavailable');
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_CAPACITY);
    }
    if (count > (allowed ?? HIGHLIGHT_DEFAULT_PROBES_PER_USER_PER_DAY)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_DAILY_PROBE_LIMIT);
    }
  }

  /**
   * Whether the clips of this source may be uploaded to the user's channel. A YouTube link is asked
   * with the own-channel rule (ADR-260): the publishing package answers AVAILABLE only when the user
   * has a working connected channel, and the owner of the video is proven when the job finishes. With
   * no answer a YouTube link stays SOURCE_IS_YOUTUBE (no auto-upload on a guess).
   */
  private async youtubeAvailability(
    userId: string,
    sourcePlatform: LivePlatform,
  ): Promise<HighlightYoutubeAvailability> {
    const isYoutube = sourcePlatform === LivePlatform.YOUTUBE;
    const unanswered = isYoutube
      ? HighlightYoutubeAvailability.SOURCE_IS_YOUTUBE
      : HighlightYoutubeAvailability.NOT_CONFIGURED;
    try {
      const answer = await this.publications?.availability(
        isYoutube ? { userId, sourcePlatform, ownJob: true } : { userId, sourcePlatform },
      );
      return answer ?? unanswered;
    } catch {
      this.logger.warn('YouTube availability could not be read');
      return unanswered;
    }
  }
}
