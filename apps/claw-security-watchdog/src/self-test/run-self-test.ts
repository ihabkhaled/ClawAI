import { randomUUID } from 'node:crypto';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities/url-guard';
import type { WatchdogEvent } from '../shared/event-bus';
import { logger } from '../shared/logger';
import { SELF_PROBE_PATH, SELF_PROBE_USER_AGENT } from './is-self-probe';

/** The refusal the edge's scanner rules answer with (`infra/nginx/locations.conf`). */
const REFUSAL_STATUS = 404;
const REQUEST_TIMEOUT_MS = 10_000;

export type SelfTestHalf = 'edge-refusal' | 'detection';

export interface SelfTestDeps {
  edgeUrl: string;
  eventTimeoutMs: number;
  subscribe: (listener: (event: WatchdogEvent) => void) => () => void;
  emit: (event: WatchdogEvent) => void;
  /** Resolves with the HTTP status the edge answered. */
  request?: (url: string) => Promise<number>;
}

const measured: { logToAlertSeconds: number | null } = { logToAlertSeconds: null };

/**
 * The delay the last recorded test took, from sending the request (nginx writes its log line then) to
 * the watchdog's event. null until a round after this start has been recorded.
 */
export function getSelfTestStatus(): { logToAlertSeconds: number | null } {
  return { ...measured };
}

async function requestStatus(url: string): Promise<number> {
  // The only host allowed is the one the operator configured, which is the host of this URL.
  const response = await fetch(assertSafeRequestUrl(url, declaredHost(url)), {
    headers: { 'user-agent': SELF_PROBE_USER_AGENT },
    redirect: 'manual',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  await response.body?.cancel();
  return response.status;
}

/** Listens from now on; `arrived` resolves with the time of a self-probe event, or null. */
function watchForSelfProbeEvent(deps: SelfTestDeps): {
  arrived: () => Promise<number | null>;
  stop: () => void;
} {
  const state: { atMs: number | null; wake: (() => void) | null } = { atMs: null, wake: null };
  const unsubscribe = deps.subscribe((event) => {
    if (event.rawEvidence['kind'] !== 'self-probe') return;
    state.atMs ??= Date.now();
    state.wake?.();
  });
  return {
    arrived: () =>
      new Promise((resolve) => {
        if (state.atMs !== null) {
          resolve(state.atMs);
          return;
        }
        const timer = setTimeout(() => resolve(null), deps.eventTimeoutMs);
        state.wake = (): void => {
          clearTimeout(timer);
          resolve(state.atMs);
        };
      }),
    stop: unsubscribe,
  };
}

const FAILURE_TEXT: Readonly<Record<SelfTestHalf, string>> = {
  'edge-refusal': 'the edge did not refuse the test request',
  detection: 'the watchdog did not record the test request from the access log',
};

function reportFailure(
  deps: SelfTestDeps,
  failedHalves: SelfTestHalf[],
  answer: { status: number | null; error: string | null },
): void {
  deps.emit({
    id: randomUUID(),
    domain: 'log',
    severity: 'suspicious',
    source: 'watchdog-self-test',
    detectedAt: new Date().toISOString(),
    // No status or time in the summary: repeats of one failure must fold into one alert.
    summary: `Self-test failed: ${failedHalves
      // eslint-disable-next-line security/detect-object-injection -- `half` is a closed union.
      .map((half) => FAILURE_TEXT[half])
      .join(', and ')}`,
    // `check` is what the dashboard filters on.
    rawEvidence: { kind: 'monitoring-gap', check: 'self-test', failedHalves, ...answer },
  });
}

/**
 * One round: send the harmless known-bad request through the real edge, expect a refusal, then expect
 * the log watcher's `self-probe` event. Whatever fails is reported as a monitoring gap.
 */
export async function runSelfTest(deps: SelfTestDeps): Promise<void> {
  const watch = watchForSelfProbeEvent(deps);
  try {
    const sentAtMs = Date.now();
    let status: number;
    try {
      const url = new URL(SELF_PROBE_PATH, deps.edgeUrl).href;
      status = await (deps.request ?? requestStatus)(url);
    } catch (error) {
      // Nothing reached the edge, so there is no log line to wait for.
      reportFailure(deps, ['edge-refusal'], {
        status: null,
        error: error instanceof Error ? error.message : String(error),
      });
      return;
    }

    const failed: SelfTestHalf[] = [];
    if (status !== REFUSAL_STATUS) failed.push('edge-refusal');
    const seenAtMs = await watch.arrived();
    if (seenAtMs === null) failed.push('detection');
    else measured.logToAlertSeconds = Math.max(0, seenAtMs - sentAtMs) / 1000;

    if (failed.length > 0) {
      reportFailure(deps, failed, { status, error: null });
      return;
    }
    logger.info({ ...measured }, 'self-test passed');
  } finally {
    watch.stop();
  }
}
