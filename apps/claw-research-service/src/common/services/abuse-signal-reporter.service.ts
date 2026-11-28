import { Injectable, Logger } from '@nestjs/common';
import { HttpMethod } from '@claw/shared-types';
import { declaredHost, httpRequest } from '@claw/shared-utilities';

import { AppConfig } from '../../app/config/app.config';
import {
  ABUSE_REPORT_MAX_TRACKED,
  ABUSE_REPORT_SOURCE,
  ABUSE_REPORT_THROTTLE_MS,
  ABUSE_REPORT_TIMEOUT_MS,
  ABUSE_SIGNAL_PATH,
} from '../constants/abuse-report.constants';
import { AbuseSignalCode } from '../enums/abuse-signal-code.enum';
import type { AbuseSignalBody } from '../types/abuse-report.types';
import { internalHostOf } from '../utilities/internal-target.utility';

/**
 * Tells auth-service that an AUTHENTICATED user named a URL that points inside our network
 * (ADR-233: enough of them suspend that account for a while). A victim is never punished: only a
 * URL the account itself provably supplied may be reported.
 *
 * The caller says "a URL the USER named failed"; this class decides whether it is worth a report
 * (`internalHostOf`: the host is internal, or resolves to a non-public address), so a 404 or a
 * timeout on a public page never counts. Rules it enforces, so no call site can get them wrong:
 * - never anonymous: no user id, no report;
 * - never blocks the request: `reportRefusedUserUrl` returns at once, the rest runs after it;
 * - bounded: a 2 s timeout, every error swallowed with one warning (no URL, no token in it);
 * - at most one report per (code, user) per minute per process, in a memory-bounded map. The slot
 *   is claimed only for a URL that really is internal, so an earlier 404 never eats it.
 *
 * The ONLY caller is the runtime crawl's start URL (`POST /research/crawl/runs`), the one research
 * route whose URL is the API caller's own: no platform code calls it. A caller must be able to
 * prove the user supplied the URL. None of these can, so none reports:
 * - `POST /research/fetch`: chat-service's compare enricher calls it, with the user's token, for
 *   SEARCH-RESULT URLs, and the coding agent's web tool and local crawler for model-chosen ones;
 * - `internal/research/fetch`: the model's `web_fetch` tool;
 * - `internal/research/runs`: chat's `intent` can carry URLs the planner wrote and the platform's
 *   own site (the "what is this app" crawl);
 * - `POST /research/runs`: administrators only, who are never suspended.
 * If a client starts calling the runtime crawl with URLs a MODEL chose, revisit this.
 */
@Injectable()
export class AbuseSignalReporter {
  private readonly logger = new Logger(AbuseSignalReporter.name);
  private readonly lastSent = new Map<string, number>();

  reportRefusedUserUrl(userId: string | null | undefined, rawUrl: string): void {
    if (userId === undefined || userId === null || userId.trim() === '') {
      return;
    }
    void this.classifyAndSend(userId, rawUrl);
  }

  /** Never rejects: classification and delivery failures are swallowed. */
  private async classifyAndSend(userId: string, rawUrl: string): Promise<void> {
    try {
      const host = await internalHostOf(rawUrl);
      if (host === null || !this.claimSlot(userId, AbuseSignalCode.SSRF_REFUSED)) {
        return;
      }
      await this.send(
        { userId, code: AbuseSignalCode.SSRF_REFUSED, source: ABUSE_REPORT_SOURCE },
        host,
      );
    } catch (error: unknown) {
      this.logger.warn(
        `reportRefusedUserUrl: not reported - ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }

  /** True when this (code, user) has not been reported in the last minute; claims the slot. */
  private claimSlot(userId: string, code: AbuseSignalCode): boolean {
    const now = Date.now();
    const key = `${code}:${userId}`;
    const last = this.lastSent.get(key);
    if (last !== undefined && now - last < ABUSE_REPORT_THROTTLE_MS) {
      return false;
    }
    if (this.lastSent.size >= ABUSE_REPORT_MAX_TRACKED) {
      this.dropExpired(now);
      if (this.lastSent.size >= ABUSE_REPORT_MAX_TRACKED) {
        return false;
      }
    }
    this.lastSent.set(key, now);
    return true;
  }

  private dropExpired(now: number): void {
    for (const [key, sentAt] of this.lastSent) {
      if (now - sentAt >= ABUSE_REPORT_THROTTLE_MS) {
        this.lastSent.delete(key);
      }
    }
  }

  private async send(body: AbuseSignalBody, host: string): Promise<void> {
    const { AUTH_SERVICE_URL, INTER_SERVICE_AUTH_TOKEN } = AppConfig.get();
    const response = await httpRequest<unknown>({
      url: `${AUTH_SERVICE_URL}${ABUSE_SIGNAL_PATH}`,
      method: HttpMethod.POST,
      headers: { Authorization: `Service ${INTER_SERVICE_AUTH_TOKEN}` },
      body,
      timeoutMs: ABUSE_REPORT_TIMEOUT_MS,
      allowedHosts: declaredHost(AUTH_SERVICE_URL),
    });
    if (response.ok) {
      this.logger.log(`reportRefusedUserUrl: reported code=${body.code} host=${host}`);
      return;
    }
    this.logger.warn(
      `reportRefusedUserUrl: auth-service answered ${String(response.status)} code=${body.code}`,
    );
  }
}
