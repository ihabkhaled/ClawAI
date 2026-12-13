import { Inject, Injectable, Logger } from '@nestjs/common';

import { HighlightSourceKind } from '../../../../generated/prisma';
import { isYoutubeWatchUrl } from '../../../sources/utilities/server-pull-url.utility';
import { HIGHLIGHT_POLICY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import { HIGHLIGHT_SOURCE_FETCH_LINK_COUNTER } from '../../source-fetch/constants/highlight-source-fetch.constants';
import { HighlightSourceFetchConfigService } from '../../source-fetch/services/highlight-source-fetch-config.service';
import { HighlightSourceFetchService } from '../../source-fetch/services/highlight-source-fetch.service';
import {
  highlightSourceFetchQualityInForce,
  highlightSourceFetchStepDown,
} from '../../source-fetch/utilities/highlight-source-fetch-quality.utility';
import { HighlightGatewayCounterService } from '../services/highlight-gateway-counter.service';
import type { HighlightGatewayJob } from '../types/highlight-gateway-record.types';
import type {
  HighlightGatewaySourceLink,
  HighlightGatewaySourceLinkReply,
  HighlightGatewaySourceReady,
  HighlightGatewaySourceReadyReply,
} from '../types/highlight-gateway.types';
import { highlightScopeRefusal } from '../utilities/highlight-gateway-refusal.utility';
import { HighlightGatewayLeaseManager } from './highlight-gateway-lease.manager';

/**
 * The paid fetch service for a YouTube link our own server was refused on (ADR-302), for the worker that
 * holds no key. Only a running job under its own lease may ask, and only for a LINK job whose watch address
 * is a YouTube one. Each link is a paid call, so a job has a count ceiling (a setting) and the vendor call
 * itself stops at the daily cap. A counter that cannot be read throws: an uncountable call is never made.
 * The link is a signed address and is never logged; the vendor sees only the video address.
 */
@Injectable()
export class HighlightGatewaySourceFetchManager {
  private readonly logger = new Logger(HighlightGatewaySourceFetchManager.name);

  constructor(
    private readonly leases: HighlightGatewayLeaseManager,
    private readonly counter: HighlightGatewayCounterService,
    private readonly fetchService: HighlightSourceFetchService,
    private readonly settings: HighlightSourceFetchConfigService,
    @Inject(HIGHLIGHT_POLICY_PORT) private readonly policy: HighlightPolicyPort,
  ) {}

  async ready(body: HighlightGatewaySourceReady): Promise<HighlightGatewaySourceReadyReply> {
    await this.youtubeJob(body);
    return { ready: await this.fetchService.isReady() };
  }

  async link(
    body: HighlightGatewaySourceLink,
    signal: AbortSignal,
  ): Promise<HighlightGatewaySourceLinkReply> {
    const job = await this.youtubeJob(body);
    // Before the count: a switched-off feature burns none of the job's attempts.
    if (!(await this.fetchService.isReady())) return { link: null };
    const settings = await this.settings.settings();
    if (settings === null) return { link: null };
    // The policy the job pinned: a download is never asked for a picture its media check would refuse.
    const { config } = await this.policy.byVersion(job.policyVersion);
    let maxHeight = Math.min(body.maxHeight, config.maxSourceHeight);
    // A miss is asked again while the run has attempts left, one quality lower: the vendor refused 720p of a
    // 98-minute video every time and gave 480p and 360p at once (2026-12-13). Every ask is one counted attempt.
    // The count is per run (`startedAt`, reset by a continue), so a continued job may ask the vendor again.
    const runKey = `${job.id}:${String(job.startedAt?.getTime() ?? 0)}`;
    while (!signal.aborted) {
      const isAllowed = await this.counter.admit(
        HIGHLIGHT_SOURCE_FETCH_LINK_COUNTER,
        runKey,
        settings.maxAttemptsPerJob,
      );
      if (!isAllowed) {
        this.logger.warn(`the job used its paid link attempts jobId=${job.id}`);
        return { link: null };
      }
      const link = await this.fetchService.linkFor(job.watchUrl, maxHeight, signal);
      this.logger.log(`paid link ${link === null ? 'not given' : 'given'} jobId=${job.id}`);
      if (link !== null) {
        return { link: { url: link.url, extension: link.extension, height: link.height } };
      }
      if (!(await this.fetchService.isReady())) return { link: null };
      const tried = highlightSourceFetchQualityInForce(settings.quality, maxHeight);
      const lower = tried === null ? null : highlightSourceFetchStepDown(tried);
      if (lower !== null) maxHeight = lower;
    }
    return { link: null };
  }

  /** The running job of a lease, and only when it is a LINK job on a YouTube watch address. */
  private async youtubeJob(body: HighlightGatewaySourceReady): Promise<HighlightGatewayJob> {
    const job = await this.leases.runningJob(body.lease);
    if (job.sourceKind !== HighlightSourceKind.LINK || !isYoutubeWatchUrl(job.watchUrl)) {
      throw highlightScopeRefusal('not a YouTube link job');
    }
    return job;
  }
}
