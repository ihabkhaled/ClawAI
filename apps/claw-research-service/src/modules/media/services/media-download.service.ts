import { Injectable, Logger } from '@nestjs/common';

import { AppConfig } from '../../../app/config/app.config';
import {
  FETCH_MAX_REDIRECTS,
  RESEARCH_BOT_USER_AGENT,
} from '../../../common/constants/fetch.constants';
import { DomainPolicyOutcome } from '../../fetch/enums/domain-policy-outcome.enum';
import { RobotsOutcome } from '../../fetch/enums/robots-outcome.enum';
import { RobotsPolicyService } from '../../fetch/services/robots-policy.service';
import { evaluateDomainPolicy } from '../../fetch/utilities/domain-policy.utility';
import { parseMimeType, readLimitedBody } from '../../fetch/utilities/limited-body.utility';
import { pinnedFetch } from '../../fetch/utilities/pinned-fetch.utility';
import { followRedirectsSafely } from '../../fetch/utilities/safe-redirect.utility';
import {
  SPEECH_DOWNLOAD_TIMEOUT_MS,
  SPEECH_EXTRA_CONTENT_TYPES,
  SPEECH_MEDIA_MAX_BYTES,
  SPEECH_SITE_REFUSAL_STATUSES,
} from '../constants/media-speech.constants';
import { SpeechRefusal } from '../enums/speech-refusal.enum';
import { MediaDownloadRefusedError } from '../errors/media-download-refused.error';
import { isRefusedMediaUrl, mediaFileName } from '../utilities/user-media.utility';
import type { PinnedAddress } from '../../../common/types/ip-address.types';
import type { RedirectHop } from '../../fetch/types/safe-redirect.types';
import type { MediaDownloadResult } from '../types/media-speech.types';

/**
 * Downloads ONE recording the user linked, as bytes. It is deliberately not the page fetch chain:
 * one plain GET, no impersonation, no headless browser, no reader proxy, no archive. Every hop is
 * checked BEFORE it is requested (refused sites, domain policy, robots.txt, SSRF) and sent to the
 * one validated address (`followRedirectsSafely` + `pinnedFetch`). A site that says no is obeyed.
 */
@Injectable()
export class MediaDownloadService {
  private readonly logger = new Logger(MediaDownloadService.name);

  constructor(private readonly robots: RobotsPolicyService) {}

  async download(url: string, timeoutMs: number): Promise<MediaDownloadResult> {
    // A refused site is not even looked up; every redirect hop is checked again in `send`.
    if (isRefusedMediaUrl(url)) {
      return { ok: false, reason: SpeechRefusal.REFUSED_SITE };
    }
    const signal = AbortSignal.timeout(Math.min(timeoutMs, SPEECH_DOWNLOAD_TIMEOUT_MS));
    try {
      const followed = await followRedirectsSafely(
        url,
        (hopUrl, pin) => this.send(hopUrl, pin, signal),
        { maxRedirects: FETCH_MAX_REDIRECTS, allowlist: AppConfig.get().RESEARCH_DOMAIN_ALLOWLIST },
      );
      return await this.read(followed.response, url);
    } catch (error) {
      return { ok: false, reason: this.reasonOf(error) };
    }
  }

  private async send(
    url: string,
    pin: PinnedAddress,
    signal: AbortSignal,
  ): Promise<RedirectHop<Response>> {
    await this.assertAllowed(url);
    const response = await pinnedFetch(url, pin, {
      headers: { 'User-Agent': RESEARCH_BOT_USER_AGENT, Accept: 'audio/*,video/*' },
      signal,
    });
    return { status: response.status, location: response.headers.get('location'), response };
  }

  private async assertAllowed(url: string): Promise<void> {
    if (isRefusedMediaUrl(url)) {
      throw new MediaDownloadRefusedError(SpeechRefusal.REFUSED_SITE);
    }
    const config = AppConfig.get();
    const policy = evaluateDomainPolicy(
      url,
      config.RESEARCH_DOMAIN_ALLOWLIST,
      config.RESEARCH_DOMAIN_BLOCKLIST,
    );
    if (policy.outcome !== DomainPolicyOutcome.ALLOWED) {
      throw new MediaDownloadRefusedError(SpeechRefusal.DOMAIN_POLICY);
    }
    // Unreachable robots.txt is a complete disallow (RFC 9309).
    const robots = await this.robots.evaluate(url);
    if (robots.outcome !== RobotsOutcome.ALLOWED) {
      throw new MediaDownloadRefusedError(SpeechRefusal.ROBOTS);
    }
  }

  private async read(response: Response, url: string): Promise<MediaDownloadResult> {
    const mimeType = parseMimeType(response.headers.get('content-type')) ?? '';
    const refusal = this.refusalOf(response, mimeType);
    if (refusal !== null) {
      await response.body?.cancel();
      this.logger.log(
        `research.media.download refused status=${String(response.status)} type=${mimeType.slice(0, 60)} reason=${refusal}`,
      );
      return { ok: false, reason: refusal };
    }
    try {
      const bytes = await readLimitedBody(response.body, SPEECH_MEDIA_MAX_BYTES);
      return bytes.length === 0
        ? { ok: false, reason: SpeechRefusal.NOT_MEDIA }
        : { ok: true, bytes, mimeType, fileName: mediaFileName(url) };
    } catch (error) {
      const tooLarge = error instanceof Error && error.message.includes('exceeds max size');
      return { ok: false, reason: tooLarge ? SpeechRefusal.TOO_LARGE : SpeechRefusal.UNREACHABLE };
    }
  }

  /** Why the final answer's headers rule the file out, or null. */
  private refusalOf(response: Response, mimeType: string): SpeechRefusal | null {
    if (SPEECH_SITE_REFUSAL_STATUSES.includes(response.status)) {
      return SpeechRefusal.SITE_REFUSED;
    }
    if (response.status !== 200) {
      return SpeechRefusal.UNREACHABLE;
    }
    const isMedia =
      mimeType.startsWith('audio/') ||
      mimeType.startsWith('video/') ||
      SPEECH_EXTRA_CONTENT_TYPES.includes(mimeType);
    if (!isMedia) {
      return SpeechRefusal.NOT_MEDIA;
    }
    const declared = Number(response.headers.get('content-length') ?? '0');
    return declared > SPEECH_MEDIA_MAX_BYTES ? SpeechRefusal.TOO_LARGE : null;
  }

  /** The SSRF guard throws its own errors; anything it throws is an unsafe address. */
  private reasonOf(error: unknown): SpeechRefusal {
    if (error instanceof MediaDownloadRefusedError) {
      return error.reason;
    }
    const message = error instanceof Error ? error.message : 'unknown';
    this.logger.log(`research.media.download failed: ${message.slice(0, 200)}`);
    return /private|loopback|blocked|unsafe|metadata|not allowed/iu.test(message)
      ? SpeechRefusal.UNSAFE_ADDRESS
      : SpeechRefusal.UNREACHABLE;
  }
}
