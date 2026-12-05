import { HighlightErrorCode } from '@claw/shared-types';
import { Injectable, Logger, Optional } from '@nestjs/common';

import { AppConfig } from '../../../../app/config/app.config';
import { ShareLinkService } from '../../../sources/services/share-link.service';
import { HIGHLIGHT_PROBE_TOKEN_TTL_MS } from '../../contracts/constants/highlight-limits.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { SourceProbePort } from '../../contracts/ports/highlight-source-probe.port';
import type {
  HighlightProbeClaims,
  HighlightProbeInput,
  HighlightSourceProbe,
} from '../../contracts/types/highlight-media.types';
import { HIGHLIGHT_PROBE_CACHEABLE_FAILURES } from '../constants/highlight-probe-resilience.constants';
import { HIGHLIGHT_PROBE_MAX_CONCURRENT } from '../constants/highlight-source.constants';
import { HighlightProbeRunnerManager } from '../managers/highlight-probe-runner.manager';
import { HighlightProbeCacheRepository } from '../repositories/highlight-probe-cache.repository';
import type {
  HighlightDetailedProbe,
  HighlightIdentifiedSource,
  HighlightInspectedSource,
  HighlightProbeFacts,
  HighlightProbeRequestInput,
} from '../types/highlight-media-module.types';
import { highlightSourceBytesEstimate } from '../utilities/highlight-disk.utility';
import {
  highlightProbeTokenKey,
  readHighlightProbeTokenClaims,
  signHighlightProbeToken,
} from '../utilities/highlight-probe-token.utility';
import { parseHighlightSource, toHighlightSource } from '../utilities/highlight-source-url.utility';

/**
 * The recorded-video probe. It reads no Live policy: the caller gives the length limit and the
 * refused platforms. It answers with the canonical URL and a token bound to the user for 10 minutes.
 *
 * The API role remembers what it learned about a video (`HighlightProbeCacheRepository`: facts 10
 * minutes, a failure 2 minutes, keyed by the hashed video id) and runs one read per video and length
 * limit at a time. The worker's PREFLIGHT (`inspect`) never reads the cache: it checks the source
 * as it is now, and the worker has no Redis.
 */
@Injectable()
export class HighlightSourceProbeService implements SourceProbePort {
  private readonly logger = new Logger(HighlightSourceProbeService.name);
  private running = 0;
  private readonly reading = new Map<string, Promise<HighlightProbeFacts>>();

  constructor(
    private readonly shareLinks: ShareLinkService,
    private readonly runner: HighlightProbeRunnerManager,
    @Optional() private readonly cache?: HighlightProbeCacheRepository,
  ) {}

  async probe(input: HighlightProbeInput): Promise<HighlightSourceProbe> {
    const detailed = await this.probeDetailed({ ...input, deniedPlatforms: [] });
    return detailed.probe;
  }

  /**
   * Looks at the source without signing anything, so it works on the worker, which holds no
   * secret. A refused platform is refused before anything is fetched.
   */
  async inspect(input: HighlightProbeRequestInput): Promise<HighlightInspectedSource> {
    const source = await this.identify(input.url, input.deniedPlatforms);
    const facts = await this.inSlot(() =>
      this.runner.read(source.watchUrl, input.maxSeconds, input.signal),
    );
    return this.inspected(source, facts);
  }

  /** `inspect` through the short cache, plus the signed token the API hands to its user. */
  async probeDetailed(input: HighlightProbeRequestInput): Promise<HighlightDetailedProbe> {
    const source = await this.identify(input.url, input.deniedPlatforms);
    const { facts, estimatedBytes } = this.inspected(
      source,
      await this.factsThroughCache(source, input),
    );
    const claims: HighlightProbeClaims = {
      userId: input.userId,
      sourceUrl: source.sourceUrl,
      platform: source.platform,
      watchUrl: source.watchUrl,
      sourceIdentity: source.sourceIdentity,
      durationMs: facts.durationMs,
      title: facts.title,
      expiresAt: new Date(Date.now() + HIGHLIGHT_PROBE_TOKEN_TTL_MS),
    };
    const probeToken = signHighlightProbeToken(claims, this.tokenKey());
    if (probeToken === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED);
    }
    return {
      estimatedBytes,
      probe: {
        platform: source.platform,
        watchUrl: source.watchUrl,
        sourceIdentity: source.sourceIdentity,
        durationMs: facts.durationMs,
        title: facts.title,
        width: facts.width,
        height: facts.height,
        probeToken,
        expiresAt: claims.expiresAt,
      },
    };
  }

  private inspected(
    source: HighlightIdentifiedSource,
    facts: HighlightProbeFacts,
  ): HighlightInspectedSource {
    const estimatedBytes = highlightSourceBytesEstimate(facts.durationMs, facts.reportedBytes);
    return { source, facts, estimatedBytes };
  }

  /**
   * A remembered answer first (the length limit is the caller's, so it is checked again), else one
   * read per video and limit at a time; every other caller of that read waits for it instead of asking
   * the site too. A failure that says something about the source or the server's address is
   * remembered; the caller's own refusals (length, capacity, an abort) never are.
   */
  private async factsThroughCache(
    source: HighlightIdentifiedSource,
    { maxSeconds, signal, youtubeBlocked }: HighlightProbeRequestInput,
  ): Promise<HighlightProbeFacts> {
    // Facts of a page that embeds YouTube must not outlive the switch (ADR-272).
    const cache = youtubeBlocked === true ? undefined : this.cache;
    if (cache === undefined) {
      return this.inSlot(() => this.runner.read(source.watchUrl, maxSeconds, signal));
    }
    const remembered = await cache.read(source.sourceIdentity);
    if (remembered?.ok === true) {
      if (remembered.facts.durationMs > maxSeconds * 1000) {
        throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LONG);
      }
      return remembered.facts;
    }
    if (remembered?.ok === false) throw new HighlightError(remembered.code);
    const key = `${source.sourceIdentity}:${String(maxSeconds)}`;
    const running = this.reading.get(key);
    if (running !== undefined) return running;
    const read = this.readAndRemember(cache, source, maxSeconds, signal);
    this.reading.set(key, read);
    try {
      return await read;
    } finally {
      this.reading.delete(key);
    }
  }

  private async readAndRemember(
    cache: HighlightProbeCacheRepository,
    source: HighlightIdentifiedSource,
    maxSeconds: number,
    signal: AbortSignal | undefined,
  ): Promise<HighlightProbeFacts> {
    try {
      const facts = await this.inSlot(() => this.runner.read(source.watchUrl, maxSeconds, signal));
      await cache.storeFacts(source.sourceIdentity, facts);
      return facts;
    } catch (error: unknown) {
      if (error instanceof HighlightError && HIGHLIGHT_PROBE_CACHEABLE_FAILURES.has(error.code)) {
        await cache.storeFailure(source.sourceIdentity, error.code);
        this.logger.log(`a failed probe is remembered for 2 minutes: ${error.code}`);
      }
      throw error;
    }
  }

  readProbeToken(token: string, userId: string): HighlightProbeClaims | null {
    return readHighlightProbeTokenClaims(token, userId, this.tokenKey(), new Date());
  }

  private async identify(
    rawUrl: string,
    deniedPlatforms: readonly string[],
  ): Promise<HighlightIdentifiedSource> {
    const { url, resolution } = parseHighlightSource(rawUrl);
    if (deniedPlatforms.includes(resolution.definition.platform)) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED);
    }
    // A share link names no video: its one redirect is followed through the SSRF guard.
    return toHighlightSource(url, await this.shareLinks.follow(resolution));
  }

  /** Refuses past the cap instead of queueing: a probe is a person waiting. */
  private async inSlot<TResult>(work: () => Promise<TResult>): Promise<TResult> {
    if (this.running >= HIGHLIGHT_PROBE_MAX_CONCURRENT) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_CAPACITY);
    }
    this.running += 1;
    try {
      return await work();
    } finally {
      this.running -= 1;
    }
  }

  /** The API signs and reads tokens. The worker has no secret and never needs one. */
  private tokenKey(): Buffer {
    return highlightProbeTokenKey(AppConfig.jwtSecret());
  }
}
