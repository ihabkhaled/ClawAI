/**
 * What stands in front of every admin route of this service: a request limit and a temporary ban
 * of an address that keeps sending forged tokens (self-protection).
 *
 * Built so the real admin is not locked out. Their address changes and their dashboard polls, so:
 *  - a token signed with our secret is never counted as an attack, even when it has expired, and a
 *    ban never applies to it (a banned address, shared or reassigned, still lets the admin in);
 *  - signed-in requests are limited per user with a far higher budget than anonymous ones;
 *  - a missing token is not a guess and is never counted;
 *  - the ban lives in memory (a restart clears it) and is not a firewall rule.
 * The gate authenticates nobody: each route still checks the token and the session.
 */

import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

import { clientAddress } from '../../self-protection/client-address';
import { loadSelfProtectionConfig } from '../../self-protection/config';
import {
  createSelfAdminAuthGuard,
  InMemoryFailBanClient,
} from '../../self-protection/self-fail2ban';
import { createAdminApiThrottle, SelfRequestThrottle } from '../../self-protection/self-throttle';
import type { SelfProtectionConfig } from '../../self-protection/types';
import { emitWatchdogEvent, type WatchdogEvent } from '../../shared/event-bus';
import { logger } from '../../shared/logger';
import { getJwtSecret } from '../config';
import { readSignedSubject } from './verify-admin-token.utility';

/** A signed-in user may make this many times the anonymous budget. */
export const SIGNED_IN_BUDGET_MULTIPLIER = 10;
export const FORGED_TOKEN_EVENT_KIND = 'watchdog-admin-forged-token';

export interface AdminApiRefusal {
  statusCode: 429;
  errorCode: 'RATE_LIMITED' | 'TEMPORARILY_BANNED';
  retryAfterSeconds: number;
}

/** Null lets the request through to its route. */
export type AdminApiGate = (request: IncomingMessage) => Promise<AdminApiRefusal | null>;

export interface AdminApiGateOptions {
  config?: SelfProtectionConfig;
  secret?: () => string | null;
  emit?: (event: WatchdogEvent) => void;
}

type Caller = { kind: 'signed'; subject: string } | { kind: 'forged' } | { kind: 'anonymous' };

function identify(authorization: string | undefined, signingKey: string | null): Caller {
  const [scheme, token, extra] = authorization?.split(' ') ?? [];
  if (scheme !== 'Bearer' || token === undefined || token === '' || extra !== undefined) {
    return { kind: 'anonymous' };
  }
  // With no key nothing can be judged forged; the routes answer 503 by themselves.
  if (signingKey === null) return { kind: 'anonymous' };
  const subject = readSignedSubject(token, signingKey);
  return subject === null ? { kind: 'forged' } : { kind: 'signed', subject };
}

function forgedTokenEvent(address: string, config: SelfProtectionConfig): WatchdogEvent {
  return {
    id: randomUUID(),
    domain: 'network',
    severity: 'suspicious',
    source: address,
    detectedAt: new Date().toISOString(),
    // No count: the summary is part of the alert's identity.
    summary: `Forged sign-in tokens sent to the watchdog admin API from ${address}`,
    rawEvidence: {
      kind: FORGED_TOKEN_EVENT_KIND,
      ip: address,
      attempts: config.selfFailureThreshold,
      banMinutes: Math.round(config.selfBanDurationMs / 60_000),
    },
  };
}

function limited(retryAfterMs: number | undefined): AdminApiRefusal {
  return {
    statusCode: 429,
    errorCode: 'RATE_LIMITED',
    retryAfterSeconds: Math.max(1, Math.ceil((retryAfterMs ?? 0) / 1000)),
  };
}

export function createAdminApiGate(options: AdminApiGateOptions = {}): AdminApiGate {
  const config = options.config ?? loadSelfProtectionConfig();
  const secret = options.secret ?? getJwtSecret;
  const emit = options.emit ?? emitWatchdogEvent;
  const anonymousThrottle = createAdminApiThrottle(config);
  const signedThrottle = new SelfRequestThrottle({
    windowMs: config.adminApiThrottleWindowMs,
    maxRequestsPerWindow: config.adminApiThrottleMaxRequests * SIGNED_IN_BUDGET_MULTIPLIER,
  });
  const guard = createSelfAdminAuthGuard(config, new InMemoryFailBanClient());

  return async (request) => {
    const caller = identify(request.headers.authorization, secret());
    if (caller.kind === 'signed') {
      const decision = signedThrottle.recordRequest(caller.subject);
      return decision.allowed ? null : limited(decision.retryAfterMs);
    }
    const address = clientAddress(request);
    if (await guard.isBanned(address)) {
      return {
        statusCode: 429,
        errorCode: 'TEMPORARILY_BANNED',
        retryAfterSeconds: Math.ceil(config.selfBanDurationMs / 1000),
      };
    }
    const decision = anonymousThrottle.recordRequest(address);
    if (!decision.allowed) return limited(decision.retryAfterMs);
    if (caller.kind === 'forged' && (await guard.recordFailedAuth(address))) {
      logger.warn('watchdog admin API: an address is refused for sending forged tokens');
      emit(forgedTokenEvent(address, config));
    }
    return null;
  };
}
