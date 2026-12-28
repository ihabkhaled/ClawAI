import type { ClientSurface } from '@claw/shared-types';
import type { EntitlementsLookupOptions } from './entitlements-lookup.types';
import {
  ENTITLEMENTS_RETRY_DELAYS_MS,
  ENTITLEMENTS_UPSTREAM_AWAY_STATUSES,
} from './entitlements-retry.constants';
import { type FileTryRefund, type FileTryTurn, parseFileTryRefund } from './file-try';
import type { UserEntitlements } from './types';

export class EntitlementsRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly errorCode: string,
  ) {
    super(`Entitlements request failed with ${errorCode}`);
    this.name = 'EntitlementsRequestError';
  }
}

// invariant(wire): waits out a restart of auth-service, and ends long before it frees an unsettled hold
const SETTLE_AGAIN_AFTER_MS = [2_000, 5_000, 10_000, 20_000, 40_000, 80_000];

// What fetch throws when nothing answered, and when the time was up.
const NO_ANSWER: ReadonlySet<string> = new Set(['TypeError', 'AbortError']);

/** No answer, or one that says nothing about the request itself. */
function isAway(error: unknown): boolean {
  return error instanceof Error && (/ 5\d\d$/u.test(error.message) || NO_ANSWER.has(error.name));
}

export type EntitlementsAdapterOptions = {
  // Base URL of the auth-service, e.g. https://auth-service:4001
  authServiceUrl: string;
  // Per-resolve timeout (ms).
  timeoutMs?: number;
  /**
   * The shared INTER_SERVICE_AUTH_TOKEN, sent as `Authorization: Service …`.
   *
   * auth-service's internal quota and entitlement endpoints require it
   * (TD-035). Optional only so a test can build an adapter without one; a
   * service that leaves it out is refused with 401.
   */
  serviceToken?: string;
};

export type QuotaReserveResult =
  | { ok: true; reservationId: string; estimate: number }
  | {
      ok: false;
      reason: 'QUOTA_EXCEEDED';
      snapshot: { dailyLimit: number; used: number; remaining: number };
    };

export type QuotaFinalizeInput = {
  userId: string;
  planId: string | null;
  estimatedTokens: number;
  inputTokens: number;
  outputTokens: number;
  provider: string;
  model: string;
  /**
   * Credit holds that already wrote and settled the usage row of this call.
   * auth-service then moves the counters and the daily ledger but writes no
   * second row. Optional: an older auth-service ignores it and writes the row.
   */
  settledReservationIds?: string[];
  /** Which app asked (analytics only). Optional: an older auth-service ignores it. */
  clientKind?: ClientSurface;
  /**
   * The call's name when it belongs to a file try (`fileTryChargeId`): the quota then keeps a row of exactly what it
   * counted, so a try that fails on our side can give these tokens back. Optional: an older auth-service ignores it.
   */
  chargeId?: string;
  /** Prompt tokens read from the provider's cache; part of `inputTokens`. Optional: an older auth-service ignores it. */
  cachedTokens?: number;
  /** Prompt tokens written into the provider's cache; part of `inputTokens`. Optional: an older auth-service ignores it. */
  cacheWriteTokens?: number;
  /** Hidden reasoning tokens the provider reported. Optional: an older auth-service ignores it. */
  reasoningTokens?: number;
};

export type ResearchUsageFeature = 'WEB_SEARCH' | 'WEB_FETCH' | 'WEB_EXTRACT';

export type FeatureUsageInput = {
  userId: string;
  feature: ResearchUsageFeature;
  requestId: string;
};

/**
 * Features that are reserved before the work and settled after (F3d, ADR-110):
 * AI-written files, non-AI file work (FILE_TRANSFORM, no tokens), and research-service's web search, web fetch and web extraction.
 */
export type ReservedFeature =
  'FILE_GENERATION' | 'FILE_TRANSFORM' | 'WEB_SEARCH' | 'WEB_FETCH' | 'WEB_EXTRACT';

export type FeatureReservationInput = {
  userId: string;
  feature: ReservedFeature;
  /** Idempotency key: a retry of the same request reuses its reservation. */
  requestId: string;
  /**
   * Any random id of this run. The hold then carries a lease the run must renew (`keepFeatureLease`), and a
   * repeat of the request takes over a hold whose lease ran out: its owner died.
   */
  leaseOwner?: string;
};

/**
 * auth-service's answer. A null `reservationId` means the caller is not metered
 * (admin, no plan) and has nothing to settle.
 */
export type FeatureReservation =
  | {
      allowed: true;
      reservationId: string | null;
      /** This requestId was already running (RESERVED) or delivered (CONSUMED). Absent or null: run it now. */
      existing?: 'RESERVED' | 'CONSUMED' | null;
      /** The first run died and this caller has its hold now. Its file may exist: look before making it again. */
      takenOver?: true;
      /**
       * Seconds until this hold can be taken over if nobody renews it. With `existing: 'RESERVED'` the first run
       * is alive now; ask again after this long. Null or absent: no lease, so nobody can tell.
       */
      leaseSeconds?: number | null;
    }
  | {
      allowed: false;
      reason: 'FEATURE_DISABLED' | 'FEATURE_TRIAL_EXHAUSTED';
      used: number;
      limit: number;
      window: string | null;
    };

export type FeatureSettlementOutcome = 'CONSUME' | 'RELEASE';

/**
 * Why a hold is given back when the work did not fail. Only a failure counts towards the hourly cap. `BUSY`: a part
 * of the platform was full or away and never got the file; never for one that had the file and failed on it.
 */
export type FeatureReleaseReason = 'HANDED_OVER' | 'CANCELLED' | 'BUSY';

export type FeatureSettlementDetails = {
  /** With RELEASE only. Absent: the work failed. */
  reason?: FeatureReleaseReason;
  /**
   * With RELEASE only: how the try ended, an error code or a cause from `FILE_TRY_END_CODES`. It decides whether the
   * model tokens of the try are given back. Absent (or not known): they are not.
   */
  code?: string;
  /** Settles only while this run still has the lease. */
  leaseOwner?: string;
};

// Thin client over the auth-service internal entitlement + quota endpoints.
// Fetches fresh per call (no stale cache) so a plan/role change applies on the
// very next request — the user's stated requirement. Framework-agnostic; it
// only needs global fetch (Node 20+).

/**
 * True when the request never reached a response.
 *
 * `fetch` reports transport faults as a bare `TypeError` with the real code on
 * `.cause`; anything that produced a status is not one of these, and an abort
 * is the caller's own timeout rather than a fault worth repeating.
 */
function isTransportFailure(error: unknown): boolean {
  // A non-2xx is thrown as a plain Error with this prefix by `request`; the
  // server answered, so it is not a transport failure.
  return (
    error instanceof Error &&
    error.name !== 'AbortError' &&
    !(error instanceof EntitlementsRequestError) &&
    !error.message.startsWith('Entitlements request failed:')
  );
}

/**
 * The status of a response the proxy sent while auth-service was away, or
 * undefined for anything else. `request` names it at the end of its message.
 */
function awayStatus(error: unknown): number | undefined {
  if (!(error instanceof Error) || !error.message.startsWith('Entitlements request failed:')) {
    return undefined;
  }
  const status = Number(/ (\d{3})$/u.exec(error.message)?.[1]);
  return Number.isFinite(status) ? status : undefined;
}

/** Worth asking again: nothing answered, or a proxy said auth-service is away. */
function isWorthRetrying(error: unknown): boolean {
  if (isTransportFailure(error)) return true;
  const status = awayStatus(error);
  return status !== undefined && ENTITLEMENTS_UPSTREAM_AWAY_STATUSES.has(status);
}

/** Resolves after `ms`, so a restart has time to finish before the next try. */
function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export class EntitlementsAdapter {
  private readonly authServiceUrl: string;
  private readonly timeoutMs: number;
  private readonly serviceToken: string;

  constructor(options: EntitlementsAdapterOptions) {
    // Strip trailing slashes with a linear scan instead of a backtracking regex.
    // /\/+$/ is a polynomial-ReDoS pattern on uncontrolled input (CodeQL alert
    // #25); a single reverse walk is O(n) and cannot backtrack.
    let end = options.authServiceUrl.length;
    while (end > 0 && options.authServiceUrl[end - 1] === '/') {
      end -= 1;
    }
    this.authServiceUrl = options.authServiceUrl.slice(0, end);
    this.timeoutMs = options.timeoutMs ?? 5000;
    this.serviceToken = options.serviceToken ?? '';
  }

  /**
   * The user's entitlements.
   *
   * By default an expired free trial THROWS (`PLAN_TRIAL_EXPIRED`) - that is
   * how chat refuses AI use after a trial and shows the "trial ended" notice.
   *
   * `enforceTrial: false` returns the entitlements of the plan the user has
   * fallen back to instead. Role permissions and the plan's own feature gates
   * are not billing state: with the throw, every PermissionGuard in every
   * service failed closed for a trial-expired user, so memory and context
   * packs - which the Free plan includes - returned 403 to eight production
   * users whose role granted them. Use it anywhere the question is "what may
   * this user do", not "may this user spend AI now".
   */
  async getEntitlements(
    userId: string,
    options: EntitlementsLookupOptions = {},
  ): Promise<UserEntitlements> {
    const carried = options.creditPays === true ? '?creditPays=true' : '';
    const query = options.enforceTrial === false ? '?enforceTrial=false' : carried;
    return this.requestWithTransportRetry<UserEntitlements>(
      'GET',
      `/api/v1/internal/users/${encodeURIComponent(userId)}/entitlements${query}`,
    );
  }

  /**
   * Two more tries for a GET, 400 ms then 1200 ms apart.
   *
   * Every service resolves entitlements on the hot path with no cache, so a
   * momentary fault becomes a user-visible ENTITLEMENTS_UNAVAILABLE on a run
   * that would otherwise have succeeded. The common cause is an upstream
   * restart: keep-alive sockets pooled against the old process fail once each
   * as they are discovered dead, in a burst, and the proxy answers 502, 503 or
   * 504 until a new container is ready. One immediate retry covered only the
   * first of those, so both tries landed inside the restart.
   *
   * Deliberately narrow. A transport failure and a 502/503/504 retry, because
   * both mean the request never reached a working auth-service; any other
   * status is its answer and it stands, an abort is the caller's own timeout
   * and an EntitlementsRequestError is a business answer. Only a GET retries:
   * it is the sole idempotent call here, and reserving or finalizing quota
   * again would double-charge.
   */
  private async requestWithTransportRetry<T>(method: string, path: string): Promise<T> {
    const attempts = 1 + (method === 'GET' ? ENTITLEMENTS_RETRY_DELAYS_MS.length : 0);
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.request<T>(method, path);
      } catch (error: unknown) {
        const delay = ENTITLEMENTS_RETRY_DELAYS_MS.at(attempt);
        if (delay === undefined || attempt + 1 >= attempts || !isWorthRetrying(error)) {
          throw error;
        }
        await pause(delay);
      }
    }
  }

  async reserveQuota(userId: string, estimatedTokens: number): Promise<QuotaReserveResult> {
    return this.request<QuotaReserveResult>('POST', '/api/v1/internal/quota/reserve', {
      userId,
      estimatedTokens,
    });
  }

  async finalizeQuota(input: QuotaFinalizeInput): Promise<void> {
    await this.request<undefined>('POST', '/api/v1/internal/quota/finalize', input);
  }

  async releaseQuota(userId: string, estimatedTokens: number): Promise<void> {
    await this.request<undefined>('POST', '/api/v1/internal/quota/release', {
      userId,
      estimatedTokens,
    });
  }

  async recordFeatureUsage(input: FeatureUsageInput): Promise<void> {
    await this.request<undefined>('POST', '/api/v1/internal/quota/features/consume', input);
  }

  /** Holds one run of a metered feature before the work starts. */
  async reserveFeatureUsage(input: FeatureReservationInput): Promise<FeatureReservation> {
    return this.request<FeatureReservation>(
      'POST',
      '/api/v1/internal/quota/features/reserve',
      input,
    );
  }

  /**
   * Counts a delivered run, or gives back one whose work failed. `settled` is false when the hold was
   * already settled and nothing changed; an older auth-service answers nothing. Throws at once when
   * auth-service is away, and goes on trying in the background: settling twice changes nothing.
   */
  async settleFeatureUsage(
    reservationId: string,
    outcome: FeatureSettlementOutcome,
    details: FeatureSettlementDetails = {},
  ): Promise<{ settled: boolean } | undefined> {
    const settle = async (body: object): Promise<{ settled: boolean } | undefined> =>
      this.request('POST', '/api/v1/internal/quota/features/settle', {
        reservationId,
        outcome,
        ...body,
      });
    const { reason, code, leaseOwner } = details;
    const owner = leaseOwner === undefined ? {} : { leaseOwner };
    const because = reason === undefined ? {} : { reason };
    // An auth-service from before this reason or code refuses the call; the hold must still be given back, so it is
    // asked again with less: without the code first (the reason it knew stays), then without either.
    const bodies: object[] = [{ ...because, ...(code === undefined ? {} : { code }), ...owner }];
    if (code !== undefined) bodies.push({ ...because, ...owner });
    if (reason !== undefined) bodies.push(owner);
    for (const [index, body] of bodies.entries()) {
      try {
        return await settle(body);
      } catch (error: unknown) {
        const isRefused = error instanceof Error && error.message.endsWith(' 400');
        if (!isRefused || index === bodies.length - 1) {
          if (isAway(error)) this.settleLater(() => settle(body));
          throw error;
        }
      }
    }
    return undefined;
  }

  /**
   * Asks for the refund of the model tokens of one file try, now: the turn is named by its message and regenerate
   * counter. The answer is runtime-checked and fails closed to `PENDING`, which says and promises nothing: a refund is
   * only ever claimed from a `REFUNDED` answer. An auth-service from before this answers 404, which throws.
   */
  async refundFileTry(input: { userId: string } & FileTryTurn): Promise<FileTryRefund> {
    const raw = await this.request<unknown>(
      'POST',
      '/api/v1/internal/quota/features/refund-try',
      input,
    );
    return parseFileTryRefund(raw);
  }

  /** Says the run is alive. `renewed` is false once the hold was settled or taken over. */
  async renewFeatureLease(
    reservationId: string,
    leaseOwner: string,
  ): Promise<{ renewed: boolean }> {
    return this.request('POST', '/api/v1/internal/quota/features/renew', {
      reservationId,
      leaseOwner,
    });
  }

  /** Without it a file made during a restart of auth-service would never be counted. */
  private settleLater(settle: () => Promise<unknown>, tries = 0): void {
    const delay = SETTLE_AGAIN_AFTER_MS.at(tries);
    if (delay === undefined) return;
    setTimeout(() => {
      settle().catch((error: unknown) => {
        if (isAway(error)) this.settleLater(settle, tries + 1);
      });
    }, delay).unref();
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const response = await fetch(`${this.authServiceUrl}${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(this.serviceToken === '' ? {} : { Authorization: `Service ${this.serviceToken}` }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      if (!response.ok) {
        const payload: unknown = await response.json().catch(() => null);
        if (
          typeof payload === 'object' &&
          payload !== null &&
          ('errorCode' in payload || 'code' in payload)
        ) {
          const code = 'errorCode' in payload ? payload.errorCode : payload.code;
          if (code === 'PLAN_TRIAL_EXPIRED' || code === 'PLAN_TRIAL_ALREADY_USED') {
            throw new EntitlementsRequestError(response.status, code);
          }
        }
        throw new Error(
          `Entitlements request failed: ${method} ${path} → ${String(response.status)}`,
        );
      }
      return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
    } finally {
      clearTimeout(timer);
    }
  }
}
