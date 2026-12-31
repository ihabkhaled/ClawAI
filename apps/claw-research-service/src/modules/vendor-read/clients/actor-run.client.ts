import { Injectable, Logger } from '@nestjs/common';
import { PinnedEgressError, pinnedFetch } from '@claw/shared-utilities';

import { refusalSuffix } from '../utilities/vendor-refusal-kind.utility';
import { readLimitedBody } from '../../fetch/utilities/limited-body.utility';
import {
  ACTOR_ABORT_PATH,
  ACTOR_ACCOUNT_PATH,
  ACTOR_API_ORIGIN,
  ACTOR_CHARGE_SETTLE_MS,
  ACTOR_CONTROL_BODY_MAX_BYTES,
  ACTOR_DATASET_BODY_MAX_BYTES,
  ACTOR_DATASET_ITEMS_PATH,
  ACTOR_REFUSAL_BODY_MAX_BYTES,
  ACTOR_RUN_ID_PATTERN,
  ACTOR_RUN_PATH,
  ACTOR_START_PATH,
  ACTOR_STATE_SUCCEEDED,
  ACTOR_STATES_RUNNING,
  ACTOR_STATUS_OUT_OF_CREDIT,
  ACTOR_STATUS_RATE_LIMITED,
  ACTOR_STATUS_REJECTED,
  MICRO_USD_PER_USD,
} from '../constants/vendor-read.constants';
import type { ActorConfig } from '../schemas/vendor-read-config.schema';
import { VendorReadError, VendorReadFailure } from '../types/vendor-read-error';
import { fillActorInput } from '../utilities/actor-input.utility';

/** What one finished actor run produced: the dataset's items (untrusted JSON) and the charge in micro-USD. */
export type ActorRunOutput = { items: unknown; costMicroUsd: number };

export type ActorRunSettings = {
  runTimeoutSeconds: number;
  pollIntervalMs: number;
  /** The longest one call to the vendor (start, poll, dataset, abort) may take. */
  callTimeoutMs: number;
  /** Items to ask the dataset for. */
  limit: number;
};

type RunState = { status: string; datasetId: string | null; costMicroUsd: number | null };

/** The waiting between two polls. A spec replaces it; nothing else does. */
export type ActorSleep = (ms: number, signal: AbortSignal) => Promise<void>;

function defaultSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

/**
 * The actor-run client: start a run, poll it inside a bound, read its dataset, abort a run that outlives its time
 * (ADR-309). It follows the lessons of Highlight's client (ADR-302): the key only in the `Authorization` header and
 * never in a URL or a log line, no redirect followed, every body read through a byte cap, every answer read only
 * for the few fields named here, and a fixed sentence for every failure. Unlike Highlight's one-call form (which
 * gives up after 300 seconds), this is start, poll, read: a run may take minutes and is stopped by us, not by luck.
 *
 * Money: the run is started with the cap the row names (`maxTotalChargeUsd`), the vendor enforces it, and the
 * charge the vendor reports afterwards is returned to be checked and booked by the caller.
 */
@Injectable()
export class ActorRunClient {
  private readonly logger = new Logger(ActorRunClient.name);
  sleep: ActorSleep = defaultSleep;

  async run(
    apiKey: string,
    actor: ActorConfig,
    query: string,
    settings: ActorRunSettings,
    outer?: AbortSignal,
  ): Promise<ActorRunOutput> {
    const deadlineMs = Date.now() + settings.runTimeoutSeconds * 1_000;
    const started = await this.start(apiKey, actor, query, settings, outer);
    const runId = started.runId;
    let state: RunState = started.state;
    try {
      while (ACTOR_STATES_RUNNING.has(state.status)) {
        if (Date.now() >= deadlineMs || outer?.aborted === true) {
          throw new VendorReadError(
            VendorReadFailure.TIMED_OUT,
            'Actor run timed out',
            this.costOf(state, actor),
          );
        }
        await this.sleep(settings.pollIntervalMs, outer ?? new AbortController().signal);
        state = await this.poll(apiKey, runId, deadlineMs, settings.callTimeoutMs, outer);
      }
      if (state.status !== ACTOR_STATE_SUCCEEDED || state.datasetId === null) {
        throw new VendorReadError(
          state.status === 'ABORTED' || state.status === 'ABORTING'
            ? VendorReadFailure.ABORTED
            : VendorReadFailure.RUN_FAILED,
          'Actor run did not finish',
          this.costOf(state, actor),
        );
      }
      const items = await this.readDataset(
        apiKey,
        state.datasetId,
        settings.limit,
        deadlineMs,
        settings.callTimeoutMs,
        outer,
      );
      const costMicroUsd = await this.settledCost(apiKey, runId, state, actor, settings, outer);
      return { items, costMicroUsd };
    } catch (error) {
      // A run we stop caring about must not keep running (and billing). Best effort, bounded.
      const abortedState = await this.abort(apiKey, runId, settings.callTimeoutMs);
      if (error instanceof VendorReadError) {
        throw new VendorReadError(
          error.failure,
          error.message,
          Math.max(
            error.costMicroUsd,
            abortedState === null ? 0 : this.costOf(abortedState, actor),
          ),
        );
      }
      throw error;
    }
  }

  /** Free: asks the vendor who the key belongs to. Throws a fixed-sentence error when it is refused. */
  async checkKey(apiKey: string, timeoutMs: number): Promise<void> {
    await this.call(
      apiKey,
      timeoutMs,
      'GET',
      ACTOR_ACCOUNT_PATH,
      null,
      undefined,
      Date.now() + timeoutMs,
    );
  }

  /** The charge to book: what the vendor reported, or (not reported) the cap, so money is never under-counted. */
  private costOf(state: RunState, actor: ActorConfig): number {
    return state.costMicroUsd ?? Math.round(actor.maxChargeUsd * MICRO_USD_PER_USD);
  }

  /**
   * The charge of a finished run, read again once the vendor has posted it: at the moment a run ends a
   * pay-per-event actor still shows 0 (or only its start fee), which would leave the money caps uncounted.
   * A second read that fails books the run's cap.
   */
  private async settledCost(
    apiKey: string,
    runId: string,
    atEnd: RunState,
    actor: ActorConfig,
    settings: ActorRunSettings,
    outer: AbortSignal | undefined,
  ): Promise<number> {
    try {
      await this.sleep(ACTOR_CHARGE_SETTLE_MS, outer ?? new AbortController().signal);
      const deadlineMs = Date.now() + settings.callTimeoutMs;
      const later = await this.poll(apiKey, runId, deadlineMs, settings.callTimeoutMs, outer);
      return Math.max(this.costOf(atEnd, actor), this.costOf(later, actor));
    } catch {
      this.logger.warn('actor run charge could not be re-read; booking the run cap');
      return this.costOf({ ...atEnd, costMicroUsd: null }, actor);
    }
  }

  private async start(
    apiKey: string,
    actor: ActorConfig,
    query: string,
    settings: ActorRunSettings,
    outer: AbortSignal | undefined,
  ): Promise<{ runId: string; state: RunState }> {
    const path = ACTOR_START_PATH.replace('{actor}', actor.actorId.replace('/', '~'));
    const params = new URLSearchParams({
      maxTotalChargeUsd: String(actor.maxChargeUsd),
      timeout: String(settings.runTimeoutSeconds),
      maxItems: String(Math.min(actor.maxItems, settings.limit)),
    });
    const body = JSON.stringify(fillActorInput(actor.input, query, settings.limit));
    const reply = await this.call(
      apiKey,
      settings.callTimeoutMs,
      'POST',
      `${path}?${params.toString()}`,
      body,
      outer,
    );
    const parsed = this.runOf(reply);
    if (parsed?.runId === null || parsed === null) {
      throw new VendorReadError(
        VendorReadFailure.UNREADABLE,
        'Actor start answer was not readable',
      );
    }
    return { runId: parsed.runId, state: parsed.state };
  }

  private async poll(
    apiKey: string,
    runId: string,
    deadlineMs: number,
    callMs: number,
    outer: AbortSignal | undefined,
  ): Promise<RunState> {
    const reply = await this.call(
      apiKey,
      callMs,
      'GET',
      ACTOR_RUN_PATH.replace('{run}', runId),
      null,
      outer,
      deadlineMs,
    );
    const parsed = this.runOf(reply);
    if (parsed === null) {
      throw new VendorReadError(VendorReadFailure.UNREADABLE, 'Actor poll answer was not readable');
    }
    return parsed.state;
  }

  private async readDataset(
    apiKey: string,
    datasetId: string,
    limit: number,
    deadlineMs: number,
    callMs: number,
    outer: AbortSignal | undefined,
  ): Promise<unknown> {
    const params = new URLSearchParams({ format: 'json', clean: '1', limit: String(limit) });
    const path = ACTOR_DATASET_ITEMS_PATH.replace('{dataset}', datasetId);
    const items = await this.call(
      apiKey,
      callMs,
      'GET',
      `${path}?${params.toString()}`,
      null,
      outer,
      deadlineMs,
      ACTOR_DATASET_BODY_MAX_BYTES,
    );
    if (!Array.isArray(items)) {
      throw new VendorReadError(VendorReadFailure.UNREADABLE, 'Actor dataset was not a list');
    }
    return items;
  }

  /** Stops a run and returns its final state when the vendor says it; never throws. */
  private async abort(apiKey: string, runId: string, callMs: number): Promise<RunState | null> {
    try {
      const reply = await this.call(
        apiKey,
        callMs,
        'POST',
        ACTOR_ABORT_PATH.replace('{run}', runId),
        null,
        undefined,
        Date.now() + callMs,
      );
      return this.runOf(reply)?.state ?? null;
    } catch {
      this.logger.warn('actor run could not be aborted');
      return null;
    }
  }

  /** The run object of a vendor answer (`{ data: { id, status, defaultDatasetId, usageTotalUsd } }`), or null. */
  private runOf(reply: unknown): { runId: string | null; state: RunState } | null {
    const data = (reply as { data?: unknown } | null)?.data;
    if (typeof data !== 'object' || data === null) {
      return null;
    }
    const record = data as Record<string, unknown>;
    const status = record['status'];
    if (typeof status !== 'string') {
      return null;
    }
    const id = record['id'];
    const dataset = record['defaultDatasetId'];
    const usage = record['usageTotalUsd'];
    return {
      runId: typeof id === 'string' && ACTOR_RUN_ID_PATTERN.test(id) ? id : null,
      state: {
        status,
        datasetId:
          typeof dataset === 'string' && ACTOR_RUN_ID_PATTERN.test(dataset) ? dataset : null,
        costMicroUsd:
          typeof usage === 'number' && Number.isFinite(usage) && usage >= 0
            ? Math.round(usage * MICRO_USD_PER_USD)
            : null,
      },
    };
  }

  /** One bounded call to the vendor. The key is in the header and nowhere else. */
  private async call(
    apiKey: string,
    callMs: number,
    method: 'GET' | 'POST',
    pathAndQuery: string,
    body: string | null,
    outer?: AbortSignal,
    deadlineMs?: number,
    maxBytes: number = ACTOR_CONTROL_BODY_MAX_BYTES,
  ): Promise<unknown> {
    const left = deadlineMs === undefined ? callMs : Math.max(1, deadlineMs - Date.now());
    const timeout = AbortSignal.timeout(Math.min(callMs, left));
    const signal = outer === undefined ? timeout : AbortSignal.any([outer, timeout]);
    let response: Response;
    try {
      response = await pinnedFetch(
        new URL(`${ACTOR_API_ORIGIN}${pathAndQuery}`),
        {
          method,
          headers: {
            Authorization: `Bearer ${apiKey}`,
            Accept: 'application/json',
            ...(body === null ? {} : { 'Content-Type': 'application/json' }),
          },
          body,
          signal,
          redirect: 'error',
        },
        { httpsOnly: true },
      );
    } catch (error) {
      throw this.networkError(error);
    }
    if (!response.ok) {
      throw this.statusError(response.status, await this.refusalText(response));
    }
    let text: string;
    try {
      text = new TextDecoder().decode(await readLimitedBody(response.body, maxBytes));
    } catch (error) {
      throw error instanceof Error && error.message.includes('exceeds max size')
        ? new VendorReadError(VendorReadFailure.TOO_LARGE, 'Actor answer was too large')
        : this.networkError(error);
    }
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new VendorReadError(VendorReadFailure.UNREADABLE, 'Actor answer was not JSON');
    }
  }

  /** A refusal's body, small, only to read the kind of refusal from it; never kept or shown. */
  private async refusalText(response: Response): Promise<string | null> {
    try {
      return new TextDecoder().decode(
        await readLimitedBody(response.body, ACTOR_REFUSAL_BODY_MAX_BYTES),
      );
    } catch {
      await response.body?.cancel().catch(() => {});
      return null;
    }
  }

  private statusError(status: number, body: string | null = null): VendorReadError {
    const kind = refusalSuffix(body);
    if (ACTOR_STATUS_OUT_OF_CREDIT.has(status)) {
      return new VendorReadError(
        VendorReadFailure.OUT_OF_CREDIT,
        `Actor provider failed: HTTP 402${kind}`,
      );
    }
    if (status === ACTOR_STATUS_RATE_LIMITED) {
      return new VendorReadError(
        VendorReadFailure.RATE_LIMITED,
        `Actor provider failed: HTTP 429${kind}`,
      );
    }
    if (ACTOR_STATUS_REJECTED.has(status)) {
      return new VendorReadError(
        VendorReadFailure.REJECTED,
        `Actor provider failed: HTTP ${String(status)}${kind}`,
      );
    }
    return new VendorReadError(
      VendorReadFailure.UNREACHABLE,
      `Actor provider failed: HTTP ${String(status)}${kind}`,
    );
  }

  /** The transport's own text can name the host or the address: only a fixed sentence goes on. */
  private networkError(error: unknown): VendorReadError {
    if (error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      return new VendorReadError(VendorReadFailure.TIMED_OUT, 'Actor provider timed out');
    }
    return error instanceof PinnedEgressError
      ? new VendorReadError(
          VendorReadFailure.BLOCKED,
          'Actor provider request was refused by the address guard',
        )
      : new VendorReadError(VendorReadFailure.UNREACHABLE, 'Actor provider network error');
  }
}
