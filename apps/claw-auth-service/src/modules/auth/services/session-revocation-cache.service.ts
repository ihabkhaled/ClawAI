import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import {
  PASSWORD_CHANGE_REQUIRED_TTL_SECONDS,
  passwordChangeRequiredKey,
  passwordChangeSatisfiedKey,
} from '@claw/shared-auth';
import { revokedSessionKey } from '@claw/shared-constants';

import { AppConfig } from '../../../app/config/app.config';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { REVOCATION_BATCH_SIZE } from '../../sessions/constants/session-admin.constants';
import {
  DEFAULT_ACCESS_TOKEN_TTL_SECONDS,
  REVOCATION_WRITE_TIMEOUT_MS,
} from '../constants/token-session.constants';
import { type SessionState } from '../types/session-state.types';
import { expirySeconds } from '../utilities/expiry-seconds.utility';

/**
 * Tells every service that a session is gone before its access token expires
 * (TD-033).
 *
 * A revoked session is a database fact, but a signed access token is not read
 * from the database: after a logout, or after a family was revoked for token
 * theft, that token kept working for up to `JWT_ACCESS_EXPIRY`. Every
 * service's AuthGuard now asks Redis, and this writes what it reads.
 *
 * The TTL is that same lifetime, so the entry disappears exactly when the
 * token it describes could no longer be accepted anyway.
 *
 * Writing is best-effort. A revocation must not fail because Redis is down —
 * the database is still the truth, the refresh path still refuses, and the
 * guard falls back to the old behaviour for at most one token lifetime.
 * Every write is time-bounded, so an outage delays a request and never holds it.
 */
@Injectable()
export class SessionRevocationCacheService {
  private readonly logger = new Logger(SessionRevocationCacheService.name);

  constructor(private readonly redis: RedisService) {}

  async revoke(sessionIds: readonly string[]): Promise<void> {
    if (sessionIds.length === 0) {
      return;
    }
    const ttlSeconds = expirySeconds(
      AppConfig.get().JWT_ACCESS_EXPIRY,
      DEFAULT_ACCESS_TOKEN_TTL_SECONDS,
    );
    await Promise.all(
      sessionIds.map(async (sessionId) => {
        try {
          await this.bounded(this.redis.set(revokedSessionKey(sessionId), '1', ttlSeconds));
        } catch (error: unknown) {
          const message = error instanceof Error ? error.message : 'unknown error';
          this.logger.warn(
            `revoke: session ${sessionId} not cached — tokens accepted until expiry (${message})`,
          );
        }
      }),
    );
  }

  /**
   * Marks users who must change their password, for the credentials that carry no claim (agent
   * devices, session keys, runners; ADR-265). Short lived and refreshed by
   * PasswordChangeMarkerService, so a flag cleared anywhere retires itself. Best-effort.
   */
  async requirePasswordChange(userIds: readonly string[]): Promise<void> {
    for (let start = 0; start < userIds.length; start += REVOCATION_BATCH_SIZE) {
      try {
        await this.bounded(
          Promise.all(
            userIds
              .slice(start, start + REVOCATION_BATCH_SIZE)
              .map((userId) =>
                this.redis.set(
                  passwordChangeRequiredKey(userId),
                  '1',
                  PASSWORD_CHANGE_REQUIRED_TTL_SECONDS,
                ),
              ),
          ),
        );
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : 'unknown error';
        this.logger.warn(`requirePasswordChange: marker not written (${message})`);
        return;
      }
    }
  }

  /** Takes back markers written for accounts that have changed their password since. */
  async clearPasswordChangeRequired(userIds: readonly string[]): Promise<void> {
    try {
      await this.bounded(
        Promise.all(userIds.map((userId) => this.redis.del(passwordChangeRequiredKey(userId)))),
      );
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.logger.warn(`clearPasswordChangeRequired: marker left to expire (${message})`);
    }
  }

  /**
   * The password was changed from `sessionId`: the access token it already holds still carries
   * the claim, so this says it is satisfied for that token's lifetime. Best-effort and tried
   * twice: when it still fails the client is refused until it refreshes, which mints a token
   * without the claim.
   */
  async passwordChangeCompleted(userId: string, sessionId: string): Promise<void> {
    const ttlSeconds = expirySeconds(
      AppConfig.get().JWT_ACCESS_EXPIRY,
      DEFAULT_ACCESS_TOKEN_TTL_SECONDS,
    );
    const satisfy = (): Promise<void> =>
      this.bounded(this.redis.set(passwordChangeSatisfiedKey(sessionId), '1', ttlSeconds));
    // Independent: a failed "satisfied" write must not leave the account marked as well.
    const results = await Promise.allSettled([
      satisfy().catch(satisfy),
      this.clearPasswordChangeRequired([userId]),
    ]);
    if (results[0].status === 'rejected') {
      this.logger.warn(`passwordChangeCompleted: session ${sessionId} not cached`);
    }
  }

  /**
   * The same write for a large set (a system-wide kill, ADR-204): one pipelined round trip per
   * batch instead of one per id, and only one batch is held in memory. Best-effort like
   * {@link revoke}: a failed batch is logged and the rest still run, because the database
   * revocation already happened and the refresh path refuses regardless.
   * Returns how many ids were written.
   */
  async revokeBatch(sessionIds: readonly string[]): Promise<number> {
    if (sessionIds.length === 0) {
      return 0;
    }
    const ttlSeconds = expirySeconds(
      AppConfig.get().JWT_ACCESS_EXPIRY,
      DEFAULT_ACCESS_TOKEN_TTL_SECONDS,
    );
    let written = 0;
    for (let start = 0; start < sessionIds.length; start += REVOCATION_BATCH_SIZE) {
      const chunk = sessionIds.slice(start, start + REVOCATION_BATCH_SIZE);
      try {
        const pipeline = this.redis.getClient().pipeline();
        for (const sessionId of chunk) {
          pipeline.set(revokedSessionKey(sessionId), '1', 'EX', ttlSeconds);
        }
        await this.bounded(pipeline.exec());
        written += chunk.length;
      } catch (error: unknown) {
        const message = error instanceof Error ? error.message : 'unknown error';
        this.logger.warn(
          `revokeBatch: ${String(chunk.length)} sessions not cached - tokens accepted until expiry (${message})`,
        );
      }
    }
    return written;
  }

  /**
   * What a service without Redis access needs to know about a session (the watchdog's admin routes,
   * through the internal state endpoint). Unlike the shared guard's check, which fails open, this
   * answers 503 when Redis cannot: the caller refuses, never admits.
   */
  async readSessionState(sessionId: string): Promise<SessionState> {
    try {
      const [revoked, satisfied] = await this.bounded(
        Promise.all([
          this.redis.get(revokedSessionKey(sessionId)),
          this.redis.get(passwordChangeSatisfiedKey(sessionId)),
        ]),
      );
      return { revoked: revoked !== null, passwordChangeSatisfied: satisfied !== null };
    } catch {
      throw new ServiceUnavailableException('Session state unavailable');
    }
  }

  private async bounded<T>(write: Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const limit = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(
        () => reject(new Error('redis write timed out')),
        REVOCATION_WRITE_TIMEOUT_MS,
      );
    });
    try {
      return await Promise.race([write, limit]);
    } finally {
      clearTimeout(timer);
    }
  }
}
