import { createHash, randomUUID } from 'node:crypto';

import type { WatchdogEvent, WatchdogSeverity } from '../../shared/event-bus';

import type { Fail2banWatcherConfig } from './config';
import type { Fail2banLogEvent } from './event-line';

export const FAIL2BAN_EVENT_SOURCE_PREFIX = 'claw-security-watchdog/watchers/fail2ban';

/**
 * One `watchdog_actions` row for something fail2ban did. Same shape as an auto-action audit row (the dashboard reads
 * both), plus `actionSource: 'fail2ban'`. It is a RECORD of an action fail2ban took on the host: the watchdog banned
 * nothing, so `dryRun` is false (nothing was simulated) and `status` is `executed` (it did happen).
 */
export interface Fail2banActionRecord {
  id: string;
  actionId: string;
  findingId: string;
  domain: 'network';
  source: string;
  actionType: 'fail2ban-ban' | 'fail2ban-unban' | 'fail2ban-ban-burst' | 'fail2ban-unban-burst';
  actionSource: 'fail2ban';
  target: string;
  confidence: number;
  correlatedDomains: string[];
  correlatedEventIds: string[];
  decidedAt: Date;
  dryRun: false;
  status: 'executed';
  justification: string;
  undoAfterMs: 0;
  undoScheduledAt: null;
  undoExecutedAt: null;
}

/** Stable id so a replayed line (collector restart) upserts the same row instead of adding another. */
export function actionRecordId(parts: readonly string[]): string {
  return createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 32);
}

/** ban: recidive and an sshd ban after many failures are `suspicious`; everything else, and every unban, `info`. */
export function severityFor(
  event: Fail2banLogEvent,
  config: Fail2banWatcherConfig,
): WatchdogSeverity {
  if (event.action !== 'ban') return 'info';
  if (event.jail.toLowerCase().includes('recidive')) return 'suspicious';
  if (event.jail === 'sshd' && event.failures >= config.sshdFailuresSuspicious) return 'suspicious';
  return 'info';
}

export function describe(event: Fail2banLogEvent): string {
  const verb = event.action === 'ban' ? 'banned' : 'unbanned';
  return `fail2ban ${verb} ${event.ip} in jail ${event.jail}`;
}

export function buildBanEvent(
  event: Fail2banLogEvent,
  config: Fail2banWatcherConfig,
): WatchdogEvent {
  return {
    id: randomUUID(),
    domain: 'network',
    severity: severityFor(event, config),
    source: event.ip,
    detectedAt: event.ts,
    summary: describe(event),
    rawEvidence: {
      kind: event.action === 'ban' ? 'fail2ban-ban' : 'fail2ban-unban',
      jail: event.jail,
      ip: event.ip,
      action: event.action,
      failures: event.failures,
      reporter: FAIL2BAN_EVENT_SOURCE_PREFIX,
    },
  };
}

export function buildActionRecord(
  event: Fail2banLogEvent,
  findingId: string,
): Fail2banActionRecord {
  return {
    id: actionRecordId([event.jail, event.ip, event.ts, event.action]),
    actionId: actionRecordId([event.jail, event.ip, event.ts, event.action, 'action']),
    findingId,
    domain: 'network',
    source: FAIL2BAN_EVENT_SOURCE_PREFIX,
    actionType: event.action === 'ban' ? 'fail2ban-ban' : 'fail2ban-unban',
    actionSource: 'fail2ban',
    target: event.ip,
    confidence: 1,
    correlatedDomains: [],
    correlatedEventIds: [],
    decidedAt: new Date(event.ts),
    dryRun: false,
    status: 'executed',
    justification: `${describe(event)}. Executed by fail2ban on the host; the watchdog only recorded it.`,
    undoAfterMs: 0,
    undoScheduledAt: null,
    undoExecutedAt: null,
  };
}

export interface BurstSummary {
  action: Fail2banLogEvent['action'];
  jail: string;
  count: number;
  sampleIps: string[];
  firstTs: string;
}

/** One event for the part of a burst that was not published one by one. `info`: never mails anyone. */
export function buildBurstEvent(burst: BurstSummary): WatchdogEvent {
  const verb = burst.action === 'ban' ? 'banned' : 'unbanned';
  return {
    id: randomUUID(),
    domain: 'network',
    severity: 'info',
    source: `fail2ban:${burst.jail}`,
    detectedAt: burst.firstTs,
    summary: `fail2ban ${verb} ${burst.count} more addresses in jail ${burst.jail} (burst; listed individually only up to the per-poll cap)`,
    rawEvidence: {
      kind: burst.action === 'ban' ? 'fail2ban-ban-burst' : 'fail2ban-unban-burst',
      jail: burst.jail,
      count: burst.count,
      sampleIps: burst.sampleIps,
      reporter: FAIL2BAN_EVENT_SOURCE_PREFIX,
    },
  };
}

export function buildBurstActionRecord(
  burst: BurstSummary,
  findingId: string,
): Fail2banActionRecord {
  return {
    ...buildActionRecord(
      {
        ts: burst.firstTs,
        jail: burst.jail,
        action: burst.action,
        ip: burst.sampleIps[0] ?? '',
        failures: 0,
      },
      findingId,
    ),
    id: actionRecordId([burst.jail, burst.action, burst.firstTs, 'burst', String(burst.count)]),
    actionType: burst.action === 'ban' ? 'fail2ban-ban-burst' : 'fail2ban-unban-burst',
    target: `${burst.count} addresses`,
    justification: `fail2ban ${burst.action === 'ban' ? 'banned' : 'unbanned'} ${burst.count} more addresses in jail ${burst.jail} (for example ${burst.sampleIps.slice(0, 5).join(', ')}). Executed by fail2ban on the host; the watchdog only recorded it.`,
  };
}
