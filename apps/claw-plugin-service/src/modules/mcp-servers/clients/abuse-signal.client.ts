import { Injectable, Logger } from '@nestjs/common';
import { HttpMethod } from '@claw/shared-types';
import { declaredHost, httpRequest } from '@claw/shared-utilities';

import { AppConfig } from '../../../app/config/app.config';
import { AbuseSignalCode } from '../../../common/enums/abuse-signal-code.enum';
import {
  ABUSE_REPORT_MAX_TRACKED,
  ABUSE_REPORT_SOURCE,
  ABUSE_REPORT_THROTTLE_MS,
  ABUSE_REPORT_TIMEOUT_MS,
  ABUSE_SIGNAL_PATH,
} from '../constants/abuse-report.constants';
import type { AbuseSignalBody } from '../types/abuse-report.types';

/**
 * Tells auth-service that an AUTHENTICATED user registered (or refreshed) an MCP server whose URL
 * the egress guard refused because its host points inside our network (ADR-233: enough of them
 * suspend that account for a while). auth-service is one of our own services, so this uses the
 * shared service-call client; a user-named host never goes through it.
 *
 * Rules this class enforces, so no call site can get them wrong:
 * - never anonymous: no user id, no report;
 * - never blocks the request: `reportSsrfRefusal` returns at once, the call runs after it;
 * - bounded: a 2 s timeout, every error swallowed with one warning (no URL, no token in it);
 * - at most one report per (code, user) per minute per process, in a memory-bounded map.
 *
 * Callers pass a URL the USER supplied. A URL an administrator or a manifest chose (a curated
 * server, a catalog plugin) is never a user's act and must not be reported.
 */
@Injectable()
export class AbuseSignalClient {
  private readonly logger = new Logger(AbuseSignalClient.name);
  private readonly lastSent = new Map<string, number>();

  reportSsrfRefusal(userId: string | null | undefined, host: string): void {
    if (userId === undefined || userId === null || userId.trim() === '') {
      return;
    }
    if (!this.claimSlot(userId, AbuseSignalCode.SSRF_REFUSED)) {
      return;
    }
    void this.send(
      { userId, code: AbuseSignalCode.SSRF_REFUSED, source: ABUSE_REPORT_SOURCE },
      host,
    );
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

  /** Never rejects: every failure becomes one warning line. */
  private async send(body: AbuseSignalBody, host: string): Promise<void> {
    try {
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
        this.logger.log(`reportSsrfRefusal: reported code=${body.code} host=${host}`);
        return;
      }
      this.logger.warn(
        `reportSsrfRefusal: auth-service answered ${String(response.status)} code=${body.code}`,
      );
    } catch (error: unknown) {
      this.logger.warn(
        `reportSsrfRefusal: not reported code=${body.code} - ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }
}
