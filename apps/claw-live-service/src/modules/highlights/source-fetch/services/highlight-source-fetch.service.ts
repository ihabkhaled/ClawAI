import { HighlightErrorCode, type HighlightPolicySettings } from '@claw/shared-types';
import { Inject, Injectable, Logger } from '@nestjs/common';

import { isYoutubeWatchUrl } from '../../../sources/utilities/server-pull-url.utility';
import { HIGHLIGHT_POLICY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightSourceFactsFallbackPort } from '../../contracts/ports/highlight-source-facts-fallback.port';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import type { HighlightProbeFacts } from '../../media/types/highlight-media-module.types';
import { HIGHLIGHT_SOURCE_FETCH_MS_PER_SECOND } from '../constants/highlight-source-fetch-vendor.constants';
import { HighlightSourceFetchClient } from '../clients/highlight-source-fetch.client';
import { HighlightSourceFetchError } from '../errors/highlight-source-fetch.error';
import type { HighlightSourceFetchGate } from '../types/highlight-source-fetch-answer.types';
import type {
  HighlightSourceFetchCallKind,
  HighlightSourceFetchLink,
} from '../types/highlight-source-fetch.types';
import {
  highlightSourceFetchQualityInForce,
  highlightSourceFetchVideoIdOf,
} from '../utilities/highlight-source-fetch-quality.utility';
import { HighlightSourceFetchConfigService } from './highlight-source-fetch-config.service';
import { HighlightSourceFetchPauseService } from './highlight-source-fetch-pause.service';

/**
 * The paid fetch service for YouTube links our own server was refused on (ADR-302), API role only.
 * Every method answers null when the service is off, has no key, the policy forbids YouTube
 * downloads, the vendor refused the plan today, the daily cap is spent or the vendor gave nothing usable: the caller then keeps its own
 * original error. A log line carries a failure kind only, never the link, the token or an answer.
 */
@Injectable()
export class HighlightSourceFetchService implements HighlightSourceFactsFallbackPort {
  private readonly logger = new Logger(HighlightSourceFetchService.name);

  constructor(
    private readonly config: HighlightSourceFetchConfigService,
    private readonly client: HighlightSourceFetchClient,
    @Inject(HIGHLIGHT_POLICY_PORT) private readonly policy: HighlightPolicyPort,
    private readonly pauses: HighlightSourceFetchPauseService,
  ) {}

  /** The worker's PREFLIGHT asks this before it goes to the gateway: on, with a key, YouTube allowed. */
  async isReady(): Promise<boolean> {
    return (await this.allowedPolicy()) !== null && (await this.config.settings()) !== null;
  }

  /**
   * The facts for a YouTube link our own read was refused on, or null. A definite answer about the
   * video is a HighlightError: another video, live, private, or longer than `maxSeconds`.
   */
  async factsFor(
    watchUrl: string,
    maxSeconds: number,
    signal?: AbortSignal,
  ): Promise<HighlightProbeFacts | null> {
    const videoId = isYoutubeWatchUrl(watchUrl) ? highlightSourceFetchVideoIdOf(watchUrl) : null;
    const gate = videoId === null ? null : await this.gate('facts', Number.POSITIVE_INFINITY);
    if (videoId === null || gate === null) return null;
    const facts = await this.guarded('facts', () =>
      this.client.facts(
        gate.settings.apiToken,
        watchUrl,
        gate.settings.requestTimeoutMs,
        signal,
        gate.quality,
      ),
    );
    if (facts === null) return null;
    if (facts.videoId !== videoId) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED);
    }
    if (facts.isLive) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_IS_LIVE);
    if (facts.isPrivate) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_LOGIN_REQUIRED);
    }
    if (facts.durationMs > maxSeconds * HIGHLIGHT_SOURCE_FETCH_MS_PER_SECOND) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG);
    }
    return {
      durationMs: facts.durationMs,
      title: facts.title,
      width: facts.width,
      height: facts.height,
      reportedBytes: facts.reportedBytes,
    };
  }

  /**
   * A temporary download link at the quality in force, never above `maxHeight`, or null. The per-job
   * attempt count is the worker gateway's; the daily cap is counted here.
   */
  async linkFor(
    watchUrl: string,
    maxHeight: number,
    signal?: AbortSignal,
  ): Promise<HighlightSourceFetchLink | null> {
    if (!isYoutubeWatchUrl(watchUrl) || highlightSourceFetchVideoIdOf(watchUrl) === null)
      return null;
    const gate = await this.gate('link', maxHeight);
    return gate === null
      ? null
      : this.guarded('link', () =>
          this.client.downloadLink(
            gate.settings.apiToken,
            watchUrl,
            gate.quality,
            gate.settings.requestTimeoutMs,
            signal,
          ),
        );
  }

  /** The policy when it allows YouTube downloads; null when it forbids them or cannot be read. */
  private async allowedPolicy(): Promise<HighlightPolicySettings | null> {
    const active = await this.policy.active().catch(() => null);
    return active === null || active.config.youtubeDownloadEnabled === false ? null : active.config;
  }

  /**
   * Every gate in order, the daily count last so a refused call is never counted: policy, settings,
   * a quality that fits, then the cap. Null on the first one that does not pass.
   */
  private async gate(
    kind: HighlightSourceFetchCallKind,
    maxHeight: number,
  ): Promise<HighlightSourceFetchGate | null> {
    if (this.pauses.isPaused(kind)) return null;
    const policy = await this.allowedPolicy();
    if (policy === null) return null;
    const settings = await this.config.settings();
    if (settings === null) return null;
    const quality = highlightSourceFetchQualityInForce(
      settings.quality,
      Math.min(maxHeight, policy.maxSourceHeight),
    );
    if (quality === null) {
      this.logger.warn(`source fetch ${kind} skipped: no quality fits the source height limit`);
      return null;
    }
    const admitted = await this.config.admitCall(kind, settings.maxCallsPerDay).catch(() => false);
    if (!admitted) {
      this.logger.warn(`source fetch ${kind} skipped: daily cap`);
      return null;
    }
    return { settings, quality };
  }

  /** A vendor failure is a null answer; its kind is logged by the client. */
  private async guarded<TResult>(
    kind: HighlightSourceFetchCallKind,
    call: () => Promise<TResult>,
  ): Promise<TResult | null> {
    try {
      return await call();
    } catch (error: unknown) {
      if (error instanceof HighlightSourceFetchError) {
        if (error.failure === 'PLAN_LIMIT') await this.pauses.pause(kind);
        return null;
      }
      this.logger.warn('source fetch failed: UNEXPECTED');
      return null;
    }
  }
}
