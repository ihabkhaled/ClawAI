import { HighlightErrorCode } from '@claw/shared-types';
import { Injectable } from '@nestjs/common';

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
import { HIGHLIGHT_PROBE_MAX_CONCURRENT } from '../constants/highlight-source.constants';
import { HighlightProbeRunnerManager } from '../managers/highlight-probe-runner.manager';
import type {
  HighlightDetailedProbe,
  HighlightIdentifiedSource,
  HighlightInspectedSource,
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
 */
@Injectable()
export class HighlightSourceProbeService implements SourceProbePort {
  private running = 0;

  constructor(
    private readonly shareLinks: ShareLinkService,
    private readonly runner: HighlightProbeRunnerManager,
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
    const estimatedBytes = highlightSourceBytesEstimate(facts.durationMs, facts.reportedBytes);
    return { source, facts, estimatedBytes };
  }

  /** `inspect` plus the signed token the API hands to its user. */
  async probeDetailed(input: HighlightProbeRequestInput): Promise<HighlightDetailedProbe> {
    const { source, facts, estimatedBytes } = await this.inspect(input);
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
