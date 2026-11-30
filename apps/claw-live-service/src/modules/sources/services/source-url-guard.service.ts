import { lookup } from 'node:dns/promises';
import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { assertSafeRequestUrl } from '@claw/shared-utilities';

import { AppConfig } from '../../../app/config/app.config';
import {
  isIpLiteral,
  isPublicIpAddress,
  unbracketHost,
} from '../../../common/utilities/network-address.utility';
import { HLS_DNS_TIMEOUT_MS } from '../constants/sources.constants';
import { SourceUnsafeException } from '../errors/source-unsafe.exception';
import { sourceUrlShapeError } from '../utilities/source-url.utility';

/**
 * SSRF guard for every HLS origin request (architecture section 1): https only (http in
 * dev when LIVE_ALLOW_HTTP_SOURCES), no userinfo, allowed ports, an optional host pin,
 * and every address the host resolves to must be public. Returns the validated
 * addresses: the fetcher connects ONLY to them (no second DNS lookup, so no rebinding).
 *
 * A refusal is a `SourceUnsafeException`; its `internalTarget` flag says whether the host points
 * inside our network (ADR-233). It is set for a URL with no pin (what a user pasted), and only
 * there: a pinned fetch is the platform's own, never a user's act.
 */
@Injectable()
export class SourceUrlGuardService {
  async assertSafe(url: URL, pinnedHost?: string | null): Promise<string[]> {
    const shape = sourceUrlShapeError(url, AppConfig.get().LIVE_ALLOW_HTTP_SOURCES);
    if (shape) throw this.unsafe(pinnedHost === undefined && (await this.pointsInside(url)));
    if (pinnedHost !== undefined) {
      if (!pinnedHost || url.host !== pinnedHost) throw this.unsafe();
      // Proxy/worker fetch: the shared guard checks against the stream's declared host.
      try {
        assertSafeRequestUrl(url.href, new Set([pinnedHost]));
      } catch {
        throw this.unsafe();
      }
    }
    return this.publicAddresses(url);
  }

  /**
   * Server-pull fetch: the platform's CDN spreads a stream over many hosts of its own domain, so
   * the pin is a host suffix list (`ttvnw.net` admits `x.playlist.ttvnw.net`), never one host.
   */
  async assertSafeOnSuffixes(url: URL, suffixes: readonly string[]): Promise<string[]> {
    this.assertShapeOnSuffixes(url, suffixes);
    return this.publicAddresses(url);
  }

  /**
   * The shape and host-suffix half of `assertSafeOnSuffixes`, with no DNS lookup: for a request
   * that goes through the egress proxy, which resolves and judges the name itself.
   */
  assertShapeOnSuffixes(url: URL, suffixes: readonly string[]): void {
    const shape = sourceUrlShapeError(url, false);
    if (shape) throw new UnprocessableEntityException(shape);
    const host = url.hostname.toLowerCase();
    if (!suffixes.some((suffix) => host === suffix || host.endsWith(`.${suffix}`))) {
      throw this.unsafe();
    }
  }

  /** Every address of the URL's host, all checked public (an IP literal must be public itself). */
  private async publicAddresses(url: URL): Promise<string[]> {
    const host = unbracketHost(url.hostname);
    if (isIpLiteral(host)) {
      if (!isPublicIpAddress(host)) throw this.unsafe(true);
      return [host];
    }
    const addresses = await this.resolveHost(host).catch(() => []);
    // An empty answer is a typo or a dead name, not a probe: only a NON-PUBLIC answer is "inside".
    const inside = addresses.some((address) => !isPublicIpAddress(address));
    if (addresses.length === 0 || inside) throw this.unsafe(inside);
    return addresses;
  }

  /**
   * Whether the host is, or resolves to, a non-public address. Runs only on the refusal path of a
   * URL whose shape was refused before any lookup (plain http, an odd port, userinfo), so
   * `http://internal-service:4001/x.m3u8` is told apart from a mistyped link. Never throws.
   */
  private async pointsInside(url: URL): Promise<boolean> {
    const host = unbracketHost(url.hostname);
    if (host === '') return false;
    if (isIpLiteral(host)) return !isPublicIpAddress(host);
    const addresses = await this.resolveHost(host).catch(() => []);
    return addresses.some((address) => !isPublicIpAddress(address));
  }

  /** Every A/AAAA answer for a host name, bounded by a timeout. */
  async resolveHost(hostname: string): Promise<string[]> {
    const answers = await Promise.race([
      lookup(hostname, { all: true, verbatim: true }),
      new Promise<never>((_resolve, reject) => {
        setTimeout(() => reject(new Error('DNS_TIMEOUT')), HLS_DNS_TIMEOUT_MS).unref();
      }),
    ]);
    return answers.map((answer) => answer.address);
  }

  private unsafe(internalTarget = false): SourceUnsafeException {
    return new SourceUnsafeException(internalTarget);
  }
}
