import { Inject, Injectable, Logger } from '@nestjs/common';

import { AppConfig } from '../../../app/config/app.config';
import { ResearchMode } from '../../../common/enums/research-mode.enum';
import { resolveExplicitFetchMode } from '../../../common/utilities/explicit-fetch-intent.utility';
import { httpRequest } from '../../../common/utilities/http-client.utility';
import { buildInterServiceAuthHeader } from '../../../common/utilities/inter-service-auth.utility';
import { internalHostOf } from '../../../common/utilities/internal-target.utility';
import { detectPromptUrls } from '../../../common/utilities/prompt-url.utility';
import { REDIS_CLIENT } from '../../../infrastructure/redis/constants/redis.constants';
import type { RedisClientPort } from '../../../infrastructure/redis/types/redis-client.types';
import {
  ABUSE_REPORT_CLAIM_SCRIPT,
  ABUSE_REPORT_KEY_PREFIX,
  ABUSE_REPORT_SOURCE,
  ABUSE_REPORT_TIMEOUT_MS,
  ABUSE_REPORT_WINDOW_SECONDS,
  ABUSE_SIGNAL_PATH,
} from '../constants/abuse-report.constants';
import { AbuseSignalCode } from '../enums/abuse-signal-code.enum';
import type { PastedLinkTurn } from '../types/abuse-report.types';
import { AccessControlService } from './access-control.service';

/**
 * A link the user pasted into a chat that points inside our network counts as an abuse signal (ADR-233, the open
 * item of 2026-11-28). Only chat knows which addresses the user typed, so only chat reports them. The same bar as
 * every other reporter: the user supplied it, ClawAI would open it (research on, or a commanded "crawl <url>", on a
 * plan that has research), and it points inside. A localhost link pasted with research off opens nothing and counts
 * nothing, as does the platform's own site. Never throws and never delays the turn.
 */
@Injectable()
export class PastedLinkAbuseService {
  private readonly logger = new Logger(PastedLinkAbuseService.name);

  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: RedisClientPort,
    private readonly accessControl: AccessControlService,
  ) {}

  async report(turn: PastedLinkTurn): Promise<void> {
    try {
      const urls = this.urlsToBeOpened(turn);
      if (urls.length === 0 || !(await this.accessControl.hasResearchAccess(turn.userId))) {
        return;
      }
      const host = await this.firstInternalHost(urls);
      if (host !== null && (await this.claimWindow(turn.userId))) {
        await this.send(turn.userId, host);
      }
    } catch (error: unknown) {
      this.logger.warn(
        `report: not reported - ${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
  }

  private urlsToBeOpened(turn: PastedLinkTurn): string[] {
    const researchOn = turn.researchMode !== undefined && turn.researchMode !== ResearchMode.NONE;
    if (!researchOn && resolveExplicitFetchMode(turn.content) === null) {
      return [];
    }
    const own = this.ownHost();
    return detectPromptUrls(turn.content).filter((url) => new URL(url).hostname !== own);
  }

  private ownHost(): string {
    try {
      return new URL(AppConfig.get().PUBLIC_SITE_URL).hostname;
    } catch {
      return '';
    }
  }

  private async firstInternalHost(urls: readonly string[]): Promise<string | null> {
    for (const url of urls) {
      const host = await internalHostOf(url);
      if (host !== null) {
        return host;
      }
    }
    return null;
  }

  private async claimWindow(userId: string): Promise<boolean> {
    const claimed = await this.redis.eval(
      ABUSE_REPORT_CLAIM_SCRIPT,
      1,
      `${ABUSE_REPORT_KEY_PREFIX}${AbuseSignalCode.SSRF_REFUSED}:${userId}`,
      String(ABUSE_REPORT_WINDOW_SECONDS),
    );
    return claimed === 'OK';
  }

  // The host only is logged: never the URL, which may carry a token.
  private async send(userId: string, host: string): Promise<void> {
    const response = await httpRequest<unknown>({
      url: `${AppConfig.get().AUTH_SERVICE_URL}${ABUSE_SIGNAL_PATH}`,
      method: 'POST',
      headers: { Authorization: buildInterServiceAuthHeader() },
      body: { userId, code: AbuseSignalCode.SSRF_REFUSED, source: ABUSE_REPORT_SOURCE },
      timeoutMs: ABUSE_REPORT_TIMEOUT_MS,
    });
    this.logger.log(`send: pasted internal link host=${host} status=${String(response.status)}`);
  }
}
