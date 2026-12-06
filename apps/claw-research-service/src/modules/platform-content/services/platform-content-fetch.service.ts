import { Injectable } from '@nestjs/common';

import { PLATFORM_CONTENT_MAX_BODY_BYTES } from '../constants/platform-content.constants';
import { PlatformContentBlockedReason } from '../enums/platform-content-blocked-reason.enum';
import { PlatformContentScanClient } from '../clients/platform-content-scan.client';
import { isHostAllowed } from '../../platforms/utilities/platform-host-rule.utility';
import { platformApiGet } from '../../platforms/utilities/platform-http.utility';
import type {
  PlatformContentBlocked,
  PlatformContentContext,
  PlatformFetched,
  PlatformFetchOptions,
} from '../types/platform-content.types';
import { blocked, blockedFromError } from '../utilities/blocked.utility';
import { scanNameFor } from '../utilities/scan-name.utility';

/**
 * The only way an adapter touches the network. It reuses `platformApiGet` (https only, fixed host list, SSRF
 * guard, DNS pinning, 2 redirects, 1 MiB cap), adds the adapter's own host list in front of it, and sends the
 * body through file-service's scan before returning a single byte of it to a parser (rule 73).
 */
@Injectable()
export class PlatformContentFetchService {
  constructor(private readonly scanner: PlatformContentScanClient) {}

  createContext(signal: AbortSignal, hosts: readonly string[]): PlatformContentContext {
    const allowed = hosts;
    return {
      signal,
      fetchPublic: (url, options) => this.fetchPublic(url, options, allowed, signal),
    };
  }

  private async fetchPublic(
    rawUrl: string,
    options: PlatformFetchOptions,
    allowed: readonly string[],
    signal: AbortSignal,
  ): Promise<PlatformFetched | PlatformContentBlocked> {
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return blocked(PlatformContentBlockedReason.UNSUPPORTED, 'The address is not a valid URL.');
    }
    if (parsed.protocol !== 'https:' || !isHostAllowed(parsed.hostname, allowed)) {
      // Refused before anything is sent: a host the adapter did not declare is never fetched.
      return blocked(
        PlatformContentBlockedReason.UNSUPPORTED,
        `${parsed.hostname} is not an allowed host for this platform.`,
      );
    }
    let text: string;
    try {
      text = await platformApiGet(parsed.href, {
        signal,
        accept: options.accept,
        label: parsed.hostname,
      });
    } catch (error) {
      return blockedFromError(error, parsed.hostname);
    }
    const bytes = Buffer.from(text, 'utf8');
    const cap = Math.min(
      options.maxBytes ?? PLATFORM_CONTENT_MAX_BODY_BYTES,
      PLATFORM_CONTENT_MAX_BODY_BYTES,
    );
    if (bytes.length > cap) {
      return blocked(
        PlatformContentBlockedReason.UNSUPPORTED,
        'The page is larger than the read limit.',
      );
    }
    const verdict = await this.scanner.scan({ bytes, ...scanNameFor(options.accept), signal });
    return !verdict.clean
      ? blocked(
          PlatformContentBlockedReason.SCAN_REFUSED,
          'The page was not read: the safety scan did not clear it.',
        )
      : { text, url: parsed.href };
  }
}
