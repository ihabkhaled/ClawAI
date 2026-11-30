import { connect as tlsConnect } from 'node:tls';

import { Inject, Injectable, Logger, Optional } from '@nestjs/common';

import { pinnedGet, PinnedRequestError } from '../../../common/utilities/pinned-request.utility';
import { EGRESS_CONNECT_TIMEOUT_MS, EGRESS_UPSTREAM } from '../constants/egress.constants';
import {
  SHARE_REDIRECT_MAX_BYTES,
  SHARE_REDIRECT_TIMEOUT_MS,
  SHARE_REDIRECT_USER_AGENT,
} from '../constants/platforms.constants';
import type { EgressTarget } from '../types/egress.types';
import type { PlatformResolution } from '../types/platform.types';
import { openEgressTunnel } from '../utilities/egress-upstream.utility';
import { resolvePlatformUrl } from '../utilities/platform-registry.utility';
import { SourceUrlGuardService } from './source-url-guard.service';
import { logSafeId } from '../utilities/log-redaction.utility';

/**
 * An app share link (`facebook.com/share/v/<code>`) names no video: the platform answers it with
 * one redirect to the real page, and yt-dlp's own extractors only know the real page. This follows
 * that ONE redirect through the SSRF guard (public address, DNS pinned, host on the platform's
 * suffix) and re-parses the target with the registry; the result must be the same platform and
 * not another share link. Anything else keeps the share link as it was (the server then cannot read
 * it and the viewer falls back, exactly as before).
 */
@Injectable()
export class ShareLinkService {
  private readonly logger = new Logger(ShareLinkService.name);

  constructor(
    private readonly guard: SourceUrlGuardService,
    @Optional()
    @Inject(EGRESS_UPSTREAM)
    private readonly upstream?: EgressTarget,
  ) {}

  async follow(resolution: PlatformResolution): Promise<PlatformResolution> {
    const suffix = resolution.match.shareRedirectSuffix;
    if (suffix === undefined) return resolution;
    const location = await this.redirectTarget(new URL(resolution.match.watchUrl), suffix);
    const target = location === null ? null : resolvePlatformUrl(location);
    const usable =
      target !== null &&
      target.definition.platform === resolution.definition.platform &&
      target.match.shareRedirectSuffix === undefined;
    if (!usable) {
      this.logger.warn(`share link ${logSafeId(resolution.match.id)} did not lead to a video page`);
      return resolution;
    }
    return target;
  }

  /** The Location of the share link's redirect when it stays on `suffix`, else null. */
  private async redirectTarget(url: URL, suffix: string): Promise<URL | null> {
    try {
      await this.askOnce(url, suffix);
      return null;
    } catch (error: unknown) {
      if (!(error instanceof PinnedRequestError) || error.location === null) return null;
      const target = new URL(error.location, url);
      const host = target.hostname.toLowerCase();
      const onSuffix = host === suffix || host.endsWith(`.${suffix}`);
      return onSuffix && target.protocol === 'https:' ? target : null;
    }
  }

  /**
   * One GET that follows nothing. Directly, pinned to the addresses the guard checked; in the
   * highlight worker, which has no route out, through the egress proxy (it checks the addresses),
   * with TLS verified against the URL's own host.
   */
  private async askOnce(url: URL, suffix: string): Promise<void> {
    const options = {
      timeoutMs: SHARE_REDIRECT_TIMEOUT_MS,
      maxBytes: SHARE_REDIRECT_MAX_BYTES,
      headers: { 'user-agent': SHARE_REDIRECT_USER_AGENT },
    };
    if (this.upstream === undefined) {
      const addresses = await this.guard.assertSafeOnSuffixes(url, [suffix]);
      await pinnedGet(url, addresses, options);
      return;
    }
    this.guard.assertShapeOnSuffixes(url, [suffix]);
    const target = { host: url.hostname, port: Number(url.port === '' ? '443' : url.port) };
    const tunnel = await openEgressTunnel(this.upstream, target, EGRESS_CONNECT_TIMEOUT_MS);
    if (tunnel.socket === null) throw new PinnedRequestError('FAILED');
    const connection = tlsConnect({ socket: tunnel.socket, servername: url.hostname });
    // The request reports a failed handshake; this only keeps a late socket error handled.
    connection.on('error', () => connection.destroy());
    try {
      await pinnedGet(url, [], { ...options, connection });
    } finally {
      connection.destroy();
    }
  }
}
