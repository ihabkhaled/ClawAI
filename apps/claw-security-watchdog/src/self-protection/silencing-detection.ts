/**
 * Turns "the hash chain is broken" or "a watcher stopped heartbeating" into
 * a first-class `WatchdogEvent`, so tampering/silencing is visible through
 * the exact same pipeline (admin dashboard, email alerts, AI analysis) as
 * every other threat this service detects — not just a 503 on one HTTP
 * endpoint that nobody is looking at.
 *
 * Mapped to `domain: 'network'` per the task's instruction: there is no
 * dedicated "self" domain in `WatchdogEvent.domain` today, and tamper/
 * silencing is, in effect, an integrity attack surface closest to what the
 * network watcher already covers (both are "is someone interfering with
 * this host's own defenses").
 */

import { randomUUID } from 'node:crypto';
import { emitWatchdogEvent as defaultEmitWatchdogEvent } from '../shared/event-bus';
import type { ChainIntegrityResult, WatchdogEvent } from './types';

/**
 * Remembers which problems were already reported so each (watcher, state change) raises one
 * event, not one per check. A watcher that recovers is forgotten, so a later silence reports
 * again.
 */
export class SilencingStateTracker {
  private readonly reportedWatchers = new Set<string>();
  private chainReportedBroken = false;

  /** Returns the watchers newly silenced since the last call, and forgets recovered ones. */
  newlySilenced(silenced: readonly string[]): string[] {
    const current = new Set(silenced);
    for (const name of [...this.reportedWatchers]) {
      if (!current.has(name)) this.reportedWatchers.delete(name);
    }
    const fresh = silenced.filter((name) => !this.reportedWatchers.has(name));
    for (const name of fresh) this.reportedWatchers.add(name);
    return fresh;
  }

  /** `true` only on the transition from intact to broken. */
  chainNewlyBroken(valid: boolean): boolean {
    if (valid) {
      this.chainReportedBroken = false;
      return false;
    }
    const fresh = !this.chainReportedBroken;
    this.chainReportedBroken = true;
    return fresh;
  }
}

export interface SilencingCheckInput {
  chainIntegrity: ChainIntegrityResult;
  /** Names of watchers currently silenced (from `WatcherHeartbeatRegistry.getSilencedWatchers`). */
  silencedWatchers: readonly string[];
  /** When given, an event is emitted once per state change instead of once per check. */
  tracker?: SilencingStateTracker;
  now?: () => Date;
  emit?: (event: WatchdogEvent) => void;
}

/**
 * Runs the tamper/silencing check and emits a `WatchdogEvent` for each
 * problem found (zero, one, or two events — a broken chain and silenced
 * watchers are independent and both worth alerting on). Returns every event
 * emitted, for the caller's own logging/testing convenience.
 */
export function runSilencingCheck(input: SilencingCheckInput): WatchdogEvent[] {
  const now = input.now ?? (() => new Date());
  const emit = input.emit ?? defaultEmitWatchdogEvent;
  const events: WatchdogEvent[] = [];
  const tracker = input.tracker;
  const chainBroken = tracker
    ? tracker.chainNewlyBroken(input.chainIntegrity.valid)
    : !input.chainIntegrity.valid;
  const silencedWatchers = tracker
    ? tracker.newlySilenced(input.silencedWatchers)
    : [...input.silencedWatchers];

  if (chainBroken) {
    const event: WatchdogEvent = {
      id: randomUUID(),
      domain: 'network',
      severity: 'confirmed-threat',
      source: 'watchdog-self-protection',
      detectedAt: now().toISOString(),
      summary: `Watchdog's own tamper-evident log chain is broken: ${input.chainIntegrity.reason ?? 'unknown reason'}`,
      rawEvidence: { ...input.chainIntegrity, kind: 'log-chain-broken' },
    };
    emit(event);
    events.push(event);
  }

  if (silencedWatchers.length > 0) {
    const event: WatchdogEvent = {
      id: randomUUID(),
      domain: 'network',
      severity: 'confirmed-threat',
      source: 'watchdog-self-protection',
      detectedAt: now().toISOString(),
      summary: `Watcher(s) stopped emitting heartbeats, possible silencing: ${silencedWatchers.join(', ')}`,
      rawEvidence: { kind: 'watchers-silenced', silencedWatchers },
    };
    emit(event);
    events.push(event);
  }

  return events;
}
