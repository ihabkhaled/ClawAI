import type { HighlightSourceFetchQuality } from '@claw/shared-types';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';

import {
  HIGHLIGHT_SOURCE_FETCH_ACCOUNT_PATH,
  HIGHLIGHT_SOURCE_FETCH_API_ORIGIN,
  HIGHLIGHT_SOURCE_FETCH_FACTS_ACTOR,
  HIGHLIGHT_SOURCE_FETCH_LINK_ACTOR,
  HIGHLIGHT_SOURCE_FETCH_RUN_PATH,
} from '../constants/highlight-source-fetch.constants';
import {
  HIGHLIGHT_SOURCE_FETCH_ACTOR_MARGIN_SECONDS,
  HIGHLIGHT_SOURCE_FETCH_ACTOR_MIN_SECONDS,
  HIGHLIGHT_SOURCE_FETCH_LAST_RUN_PATH,
  HIGHLIGHT_SOURCE_FETCH_LIMITS_PATH,
  HIGHLIGHT_SOURCE_FETCH_MAX_BODY_BYTES,
  HIGHLIGHT_SOURCE_FETCH_MS_PER_SECOND,
  HIGHLIGHT_SOURCE_FETCH_OK_STATUSES,
  HIGHLIGHT_SOURCE_FETCH_ORIGIN,
  HIGHLIGHT_SOURCE_FETCH_REJECTED_STATUSES,
  HIGHLIGHT_SOURCE_FETCH_SERVER_ERROR_FROM,
  HIGHLIGHT_SOURCE_FETCH_THROTTLED_STATUS,
} from '../constants/highlight-source-fetch-vendor.constants';
import {
  HighlightSourceFetchError,
  type HighlightSourceFetchFailure,
} from '../errors/highlight-source-fetch.error';
import type {
  HighlightSourceFetchAccount,
  HighlightSourceFetchFacts,
  HighlightSourceFetchLink,
} from '../types/highlight-source-fetch.types';
import {
  isHighlightSourceFetchPlaceholderOnly,
  isHighlightSourceFetchPlanLimit,
  parseHighlightSourceFetchCreditLeft,
  parseHighlightSourceFetchFacts,
  parseHighlightSourceFetchLink,
  parseHighlightSourceFetchPlan,
} from '../utilities/highlight-source-fetch-answer.utility';
import {
  highlightSourceFetchFormat,
  highlightSourceFetchVideoIdOf,
  highlightSourceFetchWatchUrl,
} from '../utilities/highlight-source-fetch-quality.utility';

/**
 * The paid fetch service's HTTP client (Apify actors, ADR-302). The token is sent as a bearer header
 * and never logged; a log line carries the actor name, the HTTP status and the failure kind only, never
 * a link, a body or an address of the user's. The vendor's own answers hold other secrets, so each
 * answer is read through a schema that keeps only the fields named there.
 */
@Injectable()
export class HighlightSourceFetchClient {
  private readonly logger = new Logger(HighlightSourceFetchClient.name);
  private readonly origin: string;

  constructor(@Optional() @Inject(HIGHLIGHT_SOURCE_FETCH_ORIGIN) origin?: string) {
    this.origin = origin ?? HIGHLIGHT_SOURCE_FETCH_API_ORIGIN;
  }

  /**
   * The facts actor's answer for one video. The frame size and size come from the tallest listed
   * format at or below `maxHeight` (default: any).
   */
  async facts(
    apiToken: string,
    watchUrl: string,
    timeoutMs: number,
    signal?: AbortSignal,
    maxHeight: number = Number.POSITIVE_INFINITY,
  ): Promise<HighlightSourceFetchFacts> {
    const videoId = this.videoIdOf(watchUrl, HIGHLIGHT_SOURCE_FETCH_FACTS_ACTOR);
    const items = await this.runActor(
      HIGHLIGHT_SOURCE_FETCH_FACTS_ACTOR,
      apiToken,
      { startUrls: [highlightSourceFetchWatchUrl(videoId)], maxItems: 1 },
      timeoutMs,
      signal,
    );
    return this.read(HIGHLIGHT_SOURCE_FETCH_FACTS_ACTOR, () =>
      parseHighlightSourceFetchFacts(items[0], maxHeight),
    );
  }

  /** A temporary download link for the video at `quality`; the answer's video id must be the link's. */
  async downloadLink(
    apiToken: string,
    watchUrl: string,
    quality: HighlightSourceFetchQuality,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<HighlightSourceFetchLink> {
    const videoId = this.videoIdOf(watchUrl, HIGHLIGHT_SOURCE_FETCH_LINK_ACTOR);
    const items = await this.runActor(
      HIGHLIGHT_SOURCE_FETCH_LINK_ACTOR,
      apiToken,
      {
        urls: [highlightSourceFetchWatchUrl(videoId)],
        format: highlightSourceFetchFormat(quality),
      },
      timeoutMs,
      signal,
    );
    return this.read(HIGHLIGHT_SOURCE_FETCH_LINK_ACTOR, () =>
      parseHighlightSourceFetchLink(items[0], quality, videoId),
    );
  }

  /** The plan name and the credit left this month: the only two things of the account that are read. */
  async account(apiToken: string, timeoutMs: number): Promise<HighlightSourceFetchAccount> {
    const body = await this.get(
      'account',
      HIGHLIGHT_SOURCE_FETCH_ACCOUNT_PATH,
      apiToken,
      timeoutMs,
    );
    const plan = this.read('account', () => parseHighlightSourceFetchPlan(body));
    const creditLeftUsd = await this.get(
      'limits',
      HIGHLIGHT_SOURCE_FETCH_LIMITS_PATH,
      apiToken,
      timeoutMs,
    )
      .then(parseHighlightSourceFetchCreditLeft)
      .catch((error: unknown) => {
        if (error instanceof HighlightSourceFetchError && error.failure === 'REJECTED') throw error;
        return null;
      });
    return { plan, creditLeftUsd };
  }

  private videoIdOf(watchUrl: string, actor: string): string {
    const videoId = highlightSourceFetchVideoIdOf(watchUrl);
    if (videoId === null) throw this.failure(actor, 'NO_RESULT');
    return videoId;
  }

  private read<TResult>(actor: string, parse: () => TResult): TResult {
    try {
      return parse();
    } catch (error: unknown) {
      if (error instanceof HighlightSourceFetchError) throw this.failure(actor, error.failure);
      throw error;
    }
  }

  private async runActor(
    actor: string,
    apiToken: string,
    body: unknown,
    timeoutMs: number,
    signal?: AbortSignal,
  ): Promise<readonly unknown[]> {
    const seconds = Math.max(
      HIGHLIGHT_SOURCE_FETCH_ACTOR_MIN_SECONDS,
      Math.floor(timeoutMs / HIGHLIGHT_SOURCE_FETCH_MS_PER_SECOND) -
        HIGHLIGHT_SOURCE_FETCH_ACTOR_MARGIN_SECONDS,
    );
    const path = HIGHLIGHT_SOURCE_FETCH_RUN_PATH.replace('{actor}', actor);
    const parsed = await this.request(
      actor,
      `${path}?timeout=${String(seconds)}`,
      apiToken,
      timeoutMs,
      {
        method: 'POST',
        body: JSON.stringify(body),
        signal,
      },
    );
    if (!Array.isArray(parsed) || parsed.length === 0) throw this.failure(actor, 'NO_RESULT');
    const items = parsed as readonly unknown[];
    if (isHighlightSourceFetchPlaceholderOnly(items)) {
      const limited = await this.isPlanLimited(actor, apiToken, timeoutMs);
      throw this.failure(actor, limited ? 'PLAN_LIMIT' : 'NO_RESULT');
    }
    return items;
  }

  /** Whether the actor's newest run says it refuses this account's plan. A free read; false if unread. */
  private isPlanLimited(actor: string, apiToken: string, timeoutMs: number): Promise<boolean> {
    const path = HIGHLIGHT_SOURCE_FETCH_LAST_RUN_PATH.replace('{actor}', actor);
    return this.get(actor, path, apiToken, timeoutMs)
      .then(isHighlightSourceFetchPlanLimit)
      .catch(() => false);
  }

  private get(actor: string, path: string, apiToken: string, timeoutMs: number): Promise<unknown> {
    return this.request(actor, path, apiToken, timeoutMs, { method: 'GET' });
  }

  /** One bounded call: a status mapped to a failure kind, a capped body, parsed as JSON. */
  private async request(
    actor: string,
    pathAndQuery: string,
    apiToken: string,
    timeoutMs: number,
    init: { method: 'GET' | 'POST'; body?: string; signal?: AbortSignal },
  ): Promise<unknown> {
    const timeout = AbortSignal.timeout(timeoutMs);
    const guard = init.signal === undefined ? timeout : AbortSignal.any([init.signal, timeout]);
    // The origin is a constant (a spec may override it); the guard pins every call to its host.
    const url = assertSafeRequestUrl(`${this.origin}${pathAndQuery}`, declaredHost(this.origin));
    let response: Response;
    try {
      response = await fetch(url.href, {
        method: init.method,
        headers: {
          authorization: `Bearer ${apiToken}`,
          accept: 'application/json',
          ...(init.body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: init.body,
        signal: guard,
        // The bearer token must never follow a redirect to another host.
        redirect: 'error',
      });
    } catch {
      throw this.failure(actor, 'UNREACHABLE');
    }
    const failure = this.failureOf(response.status);
    if (failure !== null) {
      await response.body?.cancel().catch(() => {});
      throw this.failure(actor, failure, response.status);
    }
    const text = await this.cappedText(actor, response, guard);
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw this.failure(actor, 'NO_RESULT', response.status);
    }
  }

  private failureOf(status: number): HighlightSourceFetchFailure | null {
    if (HIGHLIGHT_SOURCE_FETCH_REJECTED_STATUSES.has(status)) return 'REJECTED';
    if (
      status === HIGHLIGHT_SOURCE_FETCH_THROTTLED_STATUS ||
      status >= HIGHLIGHT_SOURCE_FETCH_SERVER_ERROR_FROM
    ) {
      return 'UNREACHABLE';
    }
    return HIGHLIGHT_SOURCE_FETCH_OK_STATUSES.has(status) ? null : 'NO_RESULT';
  }

  /** The body as text, refused as soon as it passes the cap (nothing is parsed from a longer one). */
  private async cappedText(actor: string, response: Response, guard: AbortSignal): Promise<string> {
    const reader = response.body?.getReader();
    if (reader === undefined) throw this.failure(actor, 'NO_RESULT', response.status);
    const chunks: Uint8Array[] = [];
    let total = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > HIGHLIGHT_SOURCE_FETCH_MAX_BODY_BYTES) {
          await reader.cancel().catch(() => {});
          throw this.failure(actor, 'NO_RESULT', response.status);
        }
        chunks.push(value);
      }
    } catch (error: unknown) {
      if (error instanceof HighlightSourceFetchError) throw error;
      throw this.failure(actor, guard.aborted ? 'UNREACHABLE' : 'NO_RESULT', response.status);
    }
    return Buffer.concat(chunks).toString('utf8');
  }

  /** The one place a failure is logged: actor, status and kind only. */
  private failure(
    actor: string,
    failure: HighlightSourceFetchFailure,
    status?: number,
  ): HighlightSourceFetchError {
    const http = status === undefined ? '' : ` http ${String(status)}`;
    this.logger.warn(`source fetch ${actor}${http}: ${failure}`);
    return new HighlightSourceFetchError(failure);
  }
}
