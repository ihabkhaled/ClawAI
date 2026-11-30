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
import { HIGHLIGHT_PROBES_PER_USER_PER_DAY } from '../constants/highlight-source.constants';
import { HighlightProbeQuotaRepository } from '../repositories/highlight-probe-quota.repository';
import { HighlightSourceProbeService } from './highlight-source-probe.service';

/**
 * `POST /highlights/sources/probe`. It is new work: refused while the feature is off or killed. The
 * length limit is the caller's plan; a platform the policy denies is refused before any fetch. A
 * disabled plan still probes (it only refuses creating a job). One probe per user at a time and 60
 * per user per UTC day; a counter that cannot be kept refuses the probe.
 */
@Injectable()
export class HighlightProbeRouteService {
  private readonly logger = new Logger(HighlightProbeRouteService.name);
  private readonly probing = new Set<string>();

  constructor(
    private readonly probes: HighlightSourceProbeService,
    private readonly quota: HighlightProbeQuotaRepository,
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
    await this.countAgainstToday(userId);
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

  /** Counted just before the source is read, so every probe that reaches it counts. */
  private async countAgainstToday(userId: string): Promise<void> {
    const count = await this.quota
      .countProbe(userId, new Date().toISOString().slice(0, 10))
      .catch(() => null);
    if (count === null) {
      this.logger.warn('the daily probe counter is unavailable');
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_CAPACITY);
    }
    if (count > HIGHLIGHT_PROBES_PER_USER_PER_DAY) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_DAILY_PROBE_LIMIT);
    }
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
