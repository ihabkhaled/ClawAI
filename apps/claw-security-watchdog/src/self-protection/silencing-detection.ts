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

export interface SilencingCheckInput {
  chainIntegrity: ChainIntegrityResult;
  /** Names of watchers currently silenced (from `WatcherHeartbeatRegistry.getSilencedWatchers`). */
  silencedWatchers: readonly string[];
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

  if (!input.chainIntegrity.valid) {
    const event: WatchdogEvent = {
      id: randomUUID(),
      domain: 'network',
      severity: 'confirmed-threat',
      source: 'watchdog-self-protection',
      detectedAt: now().toISOString(),
      summary: `Watchdog's own tamper-evident log chain is broken: ${input.chainIntegrity.reason ?? 'unknown reason'}`,
      rawEvidence: { ...input.chainIntegrity },
    };
    emit(event);
    events.push(event);
  }

  if (input.silencedWatchers.length > 0) {
    const event: WatchdogEvent = {
      id: randomUUID(),
      domain: 'network',
      severity: 'confirmed-threat',
      source: 'watchdog-self-protection',
      detectedAt: now().toISOString(),
      summary: `Watcher(s) stopped emitting heartbeats, possible silencing: ${input.silencedWatchers.join(', ')}`,
      rawEvidence: { silencedWatchers: [...input.silencedWatchers] },
    };
    emit(event);
    events.push(event);
  }

  return events;
}
