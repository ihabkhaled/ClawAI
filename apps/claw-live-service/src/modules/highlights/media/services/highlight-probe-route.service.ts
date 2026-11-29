import { ENTITLEMENTS_ADAPTER, type EntitlementsAdapter } from '@claw/shared-entitlements';
import {
  HighlightErrorCode,
  type HighlightPolicyConfig,
  type HighlightProbeResponse,
  HighlightYoutubeAvailability,
} from '@claw/shared-types';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';

import { LivePlatform } from '../../../../generated/prisma';
import { HIGHLIGHT_SOURCE_SECONDS_CEILING } from '../../contracts/constants/highlight-limits.constants';
import {
  HIGHLIGHT_POLICY_PORT,
  HIGHLIGHT_PUBLICATION_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import type { PublicationPort } from '../../contracts/ports/highlight-publication.port';
import { highlightCallerPlanSlug } from '../../shared/utilities/highlight-plan-slug.utility';
import { HighlightSourceProbeService } from './highlight-source-probe.service';

/**
 * `POST /highlights/sources/probe`. It is new work: refused while the feature is off or killed. The
 * length limit is the caller's plan; a platform the policy denies is refused before any fetch. A
 * disabled plan still probes (it only refuses creating a job). One probe per user at a time.
 */
@Injectable()
export class HighlightProbeRouteService {
  private readonly logger = new Logger(HighlightProbeRouteService.name);
  private readonly probing = new Set<string>();

  constructor(
    private readonly probes: HighlightSourceProbeService,
    @Inject(HIGHLIGHT_POLICY_PORT) private readonly policy: HighlightPolicyPort,
    @Inject(ENTITLEMENTS_ADAPTER) private readonly entitlements: EntitlementsAdapter,
    @Optional()
    @Inject(HIGHLIGHT_PUBLICATION_PORT)
    private readonly publications?: PublicationPort,
  ) {}

  async probe(userId: string, url: string): Promise<HighlightProbeResponse> {
    const { config } = await this.policy.active();
    if (!config.featureEnabled || config.killSwitch) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_FEATURE_DISABLED);
    }
    if (this.probing.has(userId)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_CONCURRENCY_LIMIT);
    }
    this.probing.add(userId);
    try {
      return await this.probeAs(userId, url, config);
    } finally {
      this.probing.delete(userId);
    }
  }

  private async probeAs(
    userId: string,
    url: string,
    config: HighlightPolicyConfig,
  ): Promise<HighlightProbeResponse> {
    const planSlug = await highlightCallerPlanSlug(this.entitlements, userId, this.logger);
    const plan = this.policy.planPolicy(config, planSlug);
    const { probe } = await this.probes.probeDetailed({
      userId,
      url,
      maxSeconds: Math.min(plan.maxSourceSeconds, HIGHLIGHT_SOURCE_SECONDS_CEILING),
      deniedPlatforms: config.deniedPlatforms,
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

  /** A YouTube-link source is never uploaded, whatever the publishing package would say. */
  private async youtubeAvailability(
    userId: string,
    sourcePlatform: LivePlatform,
  ): Promise<HighlightYoutubeAvailability> {
    if (sourcePlatform === LivePlatform.YOUTUBE) {
      return HighlightYoutubeAvailability.SOURCE_IS_YOUTUBE;
    }
    try {
      const answer = await this.publications?.availability({ userId, sourcePlatform });
      return answer ?? HighlightYoutubeAvailability.NOT_CONFIGURED;
    } catch {
      this.logger.warn('YouTube availability could not be read');
      return HighlightYoutubeAvailability.NOT_CONFIGURED;
    }
  }
}
