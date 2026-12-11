import { Inject, Injectable, Logger, Optional } from '@nestjs/common';

import { USER_LINK_HOST_BUSY_SENTENCE } from '../../../common/constants/user-link-read.constants';
import { HostReadLimiterService } from '../../../common/services/host-read-limiter.service';
import {
  PLATFORM_CONTENT_ADAPTERS,
  PLATFORM_CONTENT_ARCHIVE_SHARE,
  PLATFORM_CONTENT_DEFAULT_TIMEOUT_MS,
  PLATFORM_CONTENT_MAX_TIMEOUT_MS,
  PLATFORM_CONTENT_MIN_TIMEOUT_MS,
} from '../constants/platform-content.constants';
import { PlatformContentBlockedReason } from '../enums/platform-content-blocked-reason.enum';
import { PlatformContentStatus } from '../enums/platform-content-status.enum';
import type {
  PlatformContentAdapter,
  PlatformContentBlocked,
  PlatformContentMatch,
  PlatformContentOutcome,
  PlatformContentReadRequest,
  PlatformContentReadResult,
} from '../types/platform-content.types';
import { blocked, isBlocked } from '../utilities/blocked.utility';
import { findAdapter } from '../utilities/find-adapter.utility';
import { normalizeRecord } from '../utilities/normalize-record.utility';
import { parsePlatformUrl } from '../utilities/url.utility';
import { PlatformContentFallbackService } from './platform-content-fallback.service';
import { PlatformContentFetchService } from './platform-content-fetch.service';
import { PlatformContentSettingsService } from './platform-content-settings.service';

/**
 * Chat reads ONE public post, video or page. The matched adapter reads it live; when the platform says no, the
 * order is archive (provenance `archived`), then search snippet (`snippet`), then a plain honest refusal that
 * names the platform and the reason. Public pages only: no login, cookie, captcha solving, paywall bypass,
 * proxy or token (rule 50 item 3). Nothing is stored; the record is returned as data.
 */
@Injectable()
export class PlatformContentService {
  private readonly logger = new Logger(PlatformContentService.name);

  constructor(
    @Inject(PLATFORM_CONTENT_ADAPTERS) private readonly adapters: readonly PlatformContentAdapter[],
    private readonly settings: PlatformContentSettingsService,
    private readonly fetcher: PlatformContentFetchService,
    private readonly fallback: PlatformContentFallbackService,
    @Optional() private readonly hostLimiter?: HostReadLimiterService,
  ) {}

  async read(request: PlatformContentReadRequest): Promise<PlatformContentOutcome> {
    if (!(await this.settings.isEnabled())) {
      return {
        status: PlatformContentStatus.DISABLED,
        message: 'Reading platform links is switched off.',
      };
    }
    const url = parsePlatformUrl(request.url);
    const found = url === null ? null : findAdapter(this.adapters, url);
    if (found === null) {
      return {
        status: PlatformContentStatus.UNSUPPORTED,
        message: 'No platform reader handles this link.',
      };
    }
    const { adapter, match } = found;
    const timeoutMs = Math.min(
      Math.max(
        request.timeoutMs ?? PLATFORM_CONTENT_DEFAULT_TIMEOUT_MS,
        PLATFORM_CONTENT_MIN_TIMEOUT_MS,
      ),
      PLATFORM_CONTENT_MAX_TIMEOUT_MS,
    );
    if ((await this.hostLimiter?.takeTurn(match.canonicalUrl)) === false) {
      return {
        status: PlatformContentStatus.BLOCKED,
        platform: match.platform,
        reason: PlatformContentBlockedReason.RATE_LIMITED,
        message: USER_LINK_HOST_BUSY_SENTENCE,
      };
    }
    // The live read may not use the whole budget: a platform that hangs would otherwise leave the
    // archive already out of time, and a readable (archived) link would answer "could not read".
    const deadlineAt = Date.now() + timeoutMs;
    const signal = AbortSignal.timeout(timeoutMs);
    const liveSignal = AbortSignal.timeout(
      Math.ceil(timeoutMs * (1 - PLATFORM_CONTENT_ARCHIVE_SHARE)),
    );
    const live = await this.readLive(adapter, match, liveSignal);
    return !isBlocked(live)
      ? { status: PlatformContentStatus.OK, record: normalizeRecord(live) }
      : this.afterBlock(live, match, request.userId, signal, deadlineAt);
  }

  private async readLive(
    adapter: PlatformContentAdapter,
    match: PlatformContentMatch,
    signal: AbortSignal,
  ): Promise<PlatformContentReadResult> {
    try {
      return await adapter.read(match, this.fetcher.createContext(signal, adapter.hosts));
    } catch (error) {
      this.logger.warn(
        `platform-content adapter=${adapter.id} failed: ${error instanceof Error ? error.name : 'unknown'}`,
      );
      return blocked(
        PlatformContentBlockedReason.UNAVAILABLE,
        `${match.platform} could not be read right now.`,
      );
    }
  }

  private async afterBlock(
    live: PlatformContentBlocked,
    match: PlatformContentMatch,
    userId: string,
    signal: AbortSignal,
    deadlineAt: number,
  ): Promise<PlatformContentOutcome> {
    // A scan refusal is final: the same bytes would be refused from an archive, and a scanner that is down
    // is not a reason to fetch more.
    if (live.reason !== PlatformContentBlockedReason.SCAN_REFUSED) {
      const archived = await this.fallback.archived(match, signal);
      if (archived !== null) {
        return { status: PlatformContentStatus.OK, record: normalizeRecord(archived) };
      }
      const snippet = await this.fallback.snippet(userId, match, deadlineAt - Date.now());
      if (snippet !== null) {
        return { status: PlatformContentStatus.OK, record: normalizeRecord(snippet) };
      }
    }
    return {
      status: PlatformContentStatus.BLOCKED,
      platform: match.platform,
      reason: live.reason,
      message: `${match.platform} could not be read (${live.reason}): ${live.message}`,
    };
  }
}
