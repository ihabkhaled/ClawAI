import type { AttackOutcome } from '../../outcome/attack-outcome.constants';
import { setBounded } from '../bounded-map';
import { isAdminSuccess } from '../request-path';

import type { NginxFinding, ParsedNginxAccessLine } from './types';

export interface TrafficAnomalyDetectorOptions {
  /** Sliding window the per-source request-rate and error-rate counts are evaluated over. */
  trafficWindowMs: number;
  /** Rolling baseline window the recent window's request count is compared against. */
  trafficBaselineWindowMs: number;
  /** A source clearing this many requests within `trafficWindowMs` is a candidate spike. */
  trafficSpikeAbsoluteThreshold: number;
  /** The recent rate must also be at least this multiple of the source's own baseline rate. */
  trafficSpikeMultiplier: number;
  /** Minimum requests from a source within the window before its error rate is evaluated. */
  errorRateMinCount: number;
  /** Fraction (0-1) of a source's requests in the window that are 4xx/5xx to count as an anomaly. */
  errorRateThresholdRatio: number;
  /**
   * Optional ASN lookup. When it resolves a value for a remote address, requests are ALSO
   * aggregated under `asn:<value>` in addition to `ip:<address>`, so a spike spread across many
   * addresses from the same network still trips. Defaults to no ASN grouping (IP only) — this
   * watcher ships with no bundled GeoIP/ASN database; wire one in via this hook.
   */
  resolveAsn?: (remoteAddr: string) => string | null;
}

const ADMIN_PREFIXES: readonly string[] = ['/api/v1/admin'];
const ADMIN_SUCCESS_MEMORY_MS = 30 * 60_000;
const MAX_TRACKED_SOURCES = 5_000;
/** Requests are counted per slice of the traffic window, so a busy address costs no more than a quiet one. */
const SLICES_PER_WINDOW = 30;

interface Tally {
  total: number;
  /** 4xx and 5xx. */
  errors: number;
  served: number;
  serverErrors: number;
  rateLimited: number;
  notFound: number;
  redirected: number;
}

function emptyTally(): Tally {
  return {
    total: 0,
    errors: 0,
    served: 0,
    serverErrors: 0,
    rateLimited: 0,
    notFound: 0,
    redirected: 0,
  };
}

function countStatus(tally: Tally, status: number): void {
  tally.total += 1;
  if (status >= 400) tally.errors += 1;
  if (status >= 200 && status <= 299) tally.served += 1;
  if (status >= 500) tally.serverErrors += 1;
  if (status === 429) tally.rateLimited += 1;
  if (status === 404) tally.notFound += 1;
  if (status >= 300 && status <= 399) tally.redirected += 1;
}

function addTally(into: Tally, from: Tally): void {
  into.total += from.total;
  into.errors += from.errors;
  into.served += from.served;
  into.serverErrors += from.serverErrors;
  into.rateLimited += from.rateLimited;
  into.notFound += from.notFound;
  into.redirected += from.redirected;
}

/**
 * What a run of requests got back, worst first: any content means `served`, then a server error. Only
 * when every answer was the same kind of no does it say which.
 */
function outcomeOfRun(run: Tally): AttackOutcome {
  if (run.served > 0) return 'served';
  if (run.serverErrors > 0) return 'server-error';
  if (run.rateLimited === run.total) return 'rate-limited';
  if (run.notFound === run.total) return 'not-found';
  if (run.redirected === run.total) return 'redirected';
  return 'refused';
}

interface SourceState {
  slices: Map<number, Tally>;
  lastSpikeEmittedAtMs: number | undefined;
  lastErrorRateEmittedAtMs: number | undefined;
  lastCombinedEmittedAtMs: number | undefined;
  lastAdminSuccessAtMs: number | undefined;
}

/**
 * Tracks request volume and status codes per source (IP, and ASN when a resolver is wired in)
 * and flags:
 *  - a sudden traffic spike from one source (absolute floor AND a multiple of its own baseline,
 *    so a normally-quiet source tripping a small absolute count does not cry wolf);
 *  - a high rate of 4xx/5xx from one source;
 *  - both at once from the same source in the same window, which is escalated straight to
 *    'confirmed-threat' — a burst of mostly-failing requests is the signature of a scan or a
 *    credential-stuffing/abuse run, not a popular page. An address with a successful admin request in
 *    the last 30 minutes is a signed-in operator, so for it this stays 'suspicious'.
 *
 * Each finding kind is debounced to at most once per `trafficWindowMs` per source so a sustained
 * anomaly does not emit a finding per request.
 */
export class TrafficAnomalyDetector {
  private readonly stateBySource = new Map<string, SourceState>();

  constructor(private readonly options: TrafficAnomalyDetectorOptions) {}

  observeRequest(line: ParsedNginxAccessLine, nowMs: number = Date.now()): NginxFinding[] {
    const findings: NginxFinding[] = [];
    for (const sourceKey of this.sourceKeysFor(line.remoteAddr)) {
      // Only the address itself earns this: one admin must not cover a whole network (ASN).
      if (sourceKey.startsWith('ip:') && isAdminSuccess(line, ADMIN_PREFIXES)) {
        this.stateFor(sourceKey).lastAdminSuccessAtMs = nowMs;
      }
      const finding = this.observeForSource(sourceKey, line.status, nowMs);
      if (finding) findings.push(finding);
    }
    return findings;
  }

  private sourceKeysFor(remoteAddr: string): string[] {
    const keys = [`ip:${remoteAddr}`];
    const asn = this.options.resolveAsn?.(remoteAddr) ?? null;
    if (asn) keys.push(`asn:${asn}`);
    return keys;
  }

  private observeForSource(sourceKey: string, status: number, nowMs: number): NginxFinding | null {
    const state = this.stateFor(sourceKey);
    const { recent, olderCount } = this.record(state, status, nowMs);
    const olderSpanMs = Math.max(
      this.options.trafficBaselineWindowMs - this.options.trafficWindowMs,
      this.options.trafficWindowMs,
    );
    const olderWindows = olderSpanMs / this.options.trafficWindowMs;
    const baselinePerWindow = olderCount / olderWindows;

    const recentCount = recent.total;
    const outcome = outcomeOfRun(recent);
    const errorCount = recent.errors;

    const spikeTriggered =
      recentCount >= this.options.trafficSpikeAbsoluteThreshold &&
      recentCount >= baselinePerWindow * this.options.trafficSpikeMultiplier;
    const errorRateTriggered =
      recentCount >= this.options.errorRateMinCount &&
      errorCount / recentCount >= this.options.errorRateThresholdRatio;

    if (
      spikeTriggered &&
      errorRateTriggered &&
      this.canEmit(state.lastCombinedEmittedAtMs, nowMs)
    ) {
      state.lastCombinedEmittedAtMs = nowMs;
      state.lastSpikeEmittedAtMs = nowMs;
      state.lastErrorRateEmittedAtMs = nowMs;
      const knownAdmin =
        state.lastAdminSuccessAtMs !== undefined &&
        nowMs - state.lastAdminSuccessAtMs < ADMIN_SUCCESS_MEMORY_MS;
      return {
        severity: knownAdmin ? 'suspicious' : 'confirmed-threat',
        kind: 'traffic-spike-with-high-error-rate',
        outcome,
        source: sourceKey,
        summary: `"${sourceKey}" sent ${recentCount} requests in ${this.options.trafficWindowMs}ms (baseline ~${baselinePerWindow.toFixed(2)}/window), ${errorCount} of them 4xx/5xx — a scan or abuse burst, not a spike of legitimate traffic`,
        evidence: {
          recentCount,
          errorCount,
          baselinePerWindow,
          windowMs: this.options.trafficWindowMs,
          recentAdminSuccess: knownAdmin,
        },
      };
    }

    if (spikeTriggered && this.canEmit(state.lastSpikeEmittedAtMs, nowMs)) {
      state.lastSpikeEmittedAtMs = nowMs;
      return {
        severity: 'suspicious',
        kind: 'traffic-spike',
        outcome,
        source: sourceKey,
        summary: `Traffic spike from "${sourceKey}": ${recentCount} requests in ${this.options.trafficWindowMs}ms vs. a baseline of ~${baselinePerWindow.toFixed(2)} per window`,
        evidence: { recentCount, baselinePerWindow, windowMs: this.options.trafficWindowMs },
      };
    }

    if (errorRateTriggered && this.canEmit(state.lastErrorRateEmittedAtMs, nowMs)) {
      state.lastErrorRateEmittedAtMs = nowMs;
      return {
        severity: 'suspicious',
        kind: 'error-rate-from-one-source',
        outcome,
        source: sourceKey,
        summary: `High 4xx/5xx rate from "${sourceKey}": ${errorCount}/${recentCount} requests in ${this.options.trafficWindowMs}ms`,
        evidence: {
          recentCount,
          errorCount,
          ratio: errorCount / recentCount,
          windowMs: this.options.trafficWindowMs,
        },
      };
    }

    return null;
  }

  /** Counts one request and returns the recent window's tally and how many came before it. */
  private record(
    state: SourceState,
    status: number,
    nowMs: number,
  ): { recent: Tally; olderCount: number } {
    const { trafficWindowMs, trafficBaselineWindowMs } = this.options;
    const sliceMs = Math.max(1, Math.floor(trafficWindowMs / SLICES_PER_WINDOW));
    const slice = Math.floor(nowMs / sliceMs);
    const known = state.slices.get(slice);
    const tally = known ?? emptyTally();
    if (!known) {
      state.slices.set(slice, tally);
      const oldest = Math.floor((nowMs - trafficBaselineWindowMs) / sliceMs);
      for (const key of state.slices.keys()) {
        if (key < oldest) state.slices.delete(key);
      }
    }
    countStatus(tally, status);

    const recentFrom = Math.floor((nowMs - trafficWindowMs) / sliceMs);
    const recent = emptyTally();
    let olderCount = 0;
    for (const [key, counted] of state.slices) {
      if (key >= recentFrom) addTally(recent, counted);
      else olderCount += counted.total;
    }
    return { recent, olderCount };
  }

  private canEmit(lastEmittedAtMs: number | undefined, nowMs: number): boolean {
    return lastEmittedAtMs === undefined || nowMs - lastEmittedAtMs >= this.options.trafficWindowMs;
  }

  private stateFor(sourceKey: string): SourceState {
    const existing = this.stateBySource.get(sourceKey);
    const state: SourceState = existing ?? {
      slices: new Map(),
      lastSpikeEmittedAtMs: undefined,
      lastErrorRateEmittedAtMs: undefined,
      lastCombinedEmittedAtMs: undefined,
      lastAdminSuccessAtMs: undefined,
    };
    // Re-inserted on every request, so the least recently seen source is the one dropped.
    setBounded(this.stateBySource, sourceKey, state, MAX_TRACKED_SOURCES);
    return state;
  }
}
