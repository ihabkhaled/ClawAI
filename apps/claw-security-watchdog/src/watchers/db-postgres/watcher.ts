import { randomUUID } from 'node:crypto';

import { emitWatchdogEvent } from '../../shared/event-bus';
import { reportWatcherActive, reportWatcherIdle } from '../../self-protection/watcher-reporter';
import { setBounded } from '../bounded-map';
import { NullPostgresMetadataDataSource } from './data-source';
import {
  DEFAULT_AUTH_FAILURE_THRESHOLDS,
  loadConnectionSpikeThresholds,
  DEFAULT_WATCH_INTERVAL_MS,
  isRowLevelFlaggingEnabled,
} from './config';
import {
  detectConnectionSpike,
  detectRepeatedAuthFailures,
  pushBounded,
  trackWindowedEvent,
} from './detectors';
import {
  DEFAULT_POSTURE_THRESHOLDS,
  emptyPostureMemory,
  evaluatePosture,
  type PostureMemory,
} from './posture';
import {
  matchInjectionShapedQuery,
  matchSensitiveIdentifiers,
  severityForInjectionMatches,
} from './patterns';
import type {
  AuthFailureThresholds,
  ConnectionSpikeThresholds,
  PgAuthFailureEvent,
  PgQueryEvent,
  PosturePostgresThresholds,
  PostgresMetadataDataSource,
} from './types';

export interface DbPostgresWatcherOptions {
  /** Injectable metadata source — a fake/in-memory one in tests, a real pg_stat_*-backed one in prod. */
  dataSource: PostgresMetadataDataSource;
  /** Poll interval in ms. Defaults to 15s. */
  intervalMs?: number;
  connectionSpikeThresholds?: ConnectionSpikeThresholds;
  authFailureThresholds?: AuthFailureThresholds;
  postureThresholds?: PosturePostgresThresholds;
  /** The switch, asked on every pass; `index.ts` passes the admin's saved one. */
  isRowLevelFlaggingEnabled?: () => boolean | Promise<boolean>;
  /** Override for tests. */
  now?: () => Date;
  /** Override for tests. */
  idGenerator?: () => string;
}

/** One connection-spike event per database per this window. */
const SPIKE_REPEAT_MS = 6 * 60 * 60 * 1000;

/** An application reads its password column all day: one event per database and name set per this. */
const SENSITIVE_REPEAT_MS = 60 * 60 * 1000;
const MAX_SENSITIVE_KEYS = 500;

type EmitArgs = Pick<
  Parameters<typeof emitWatchdogEvent>[0],
  'severity' | 'source' | 'summary' | 'rawEvidence'
>;

/**
 * Watches Postgres METADATA only (never row-level data) for:
 *  - connection-spike: a database's active-connection count jumps well above its rolling baseline.
 *  - repeated-auth-failure: the same user/source fails authentication repeatedly within a window.
 *  - injection-shaped-query-pattern: a query's normalized shape matches a known SQLi pattern
 *    (`OR 1=1`, stacked statements, `UNION SELECT`, `pg_catalog`/`information_schema` probing, ...).
 *  - sensitive-table-access: ONLY when `watchdogPostgresRowLevelFlaggingEnabled` is explicitly on,
 *    flags that a query touched a sensitive-looking table/column name — never the row contents.
 */
export class DbPostgresWatcher {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;

  private readonly connectionHistoryByDatabase = new Map<string, number[]>();
  private readonly authFailureHistoryByKey = new Map<string, Date[]>();
  private readonly lastAuthAlertAtByKey = new Map<string, number>();
  private readonly lastSpikeAlertAtByDatabase = new Map<string, number>();
  private readonly lastSensitiveAlertAtByKey = new Map<string, number>();
  private readonly postureMemoryByTarget = new Map<string, PostureMemory>();

  constructor(private readonly options: DbPostgresWatcherOptions) {}

  start(): void {
    if (this.running) {
      return;
    }
    this.running = true;
    const interval = this.options.intervalMs ?? DEFAULT_WATCH_INTERVAL_MS;
    this.timer = setInterval(() => {
      void this.tick();
    }, interval);
    void this.tick();
  }

  stop(): void {
    this.running = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /** Runs one detection pass. Exposed (not private) so tests can drive it deterministically. */
  async tick(): Promise<void> {
    await Promise.all([
      this.guarded(() => this.checkConnectionSpikes()),
      this.guarded(() => this.checkAuthFailures()),
      this.guarded(() => this.checkQueryEvents()),
      this.guarded(() => this.checkPosture()),
    ]);
    this.reportHeartbeat();
  }

  /** One failing check must never stop the others or surface as an unhandled rejection. */
  private async guarded(check: () => Promise<void>): Promise<void> {
    try {
      await check();
    } catch {
      // The data source records which target failed; `reportHeartbeat` names it.
    }
  }

  private reportHeartbeat(): void {
    if (this.options.dataSource instanceof NullPostgresMetadataDataSource) {
      reportWatcherIdle(
        'db-postgres',
        'source-not-configured',
        'No Postgres metadata source is configured, so nothing is read.',
      );
      return;
    }
    const unreadable = this.options.dataSource.unreadableTargets?.() ?? [];
    if (unreadable.length > 0) {
      reportWatcherIdle(
        'db-postgres',
        'input-unreadable:postgres',
        `Cannot read ${unreadable.length} Postgres instance(s): ${unreadable.join('; ')}`.slice(
          0,
          300,
        ),
      );
      return;
    }
    reportWatcherActive('db-postgres', 'Reading Postgres metadata.');
  }

  private async checkPosture(): Promise<void> {
    const thresholds = this.options.postureThresholds ?? DEFAULT_POSTURE_THRESHOLDS;
    const snapshots = (await this.options.dataSource.pollPosture?.()) ?? [];
    for (const snapshot of snapshots) {
      const memory = this.postureMemoryByTarget.get(snapshot.target) ?? emptyPostureMemory();
      this.postureMemoryByTarget.set(snapshot.target, memory);
      for (const finding of evaluatePosture(snapshot, memory, thresholds)) {
        this.emit({
          severity: finding.severity,
          source: `db-postgres:${snapshot.target}`,
          summary: finding.summary,
          rawEvidence: { ...finding.evidence, kind: finding.kind },
        });
      }
    }
  }

  private now(): Date {
    return this.options.now ? this.options.now() : new Date();
  }

  private async checkConnectionSpikes(): Promise<void> {
    const thresholds = this.options.connectionSpikeThresholds ?? loadConnectionSpikeThresholds();
    const snapshots = await this.options.dataSource.pollConnectionSnapshots();
    for (const snapshot of snapshots) {
      const history = this.connectionHistoryByDatabase.get(snapshot.database) ?? [];
      const nowMs = this.now().getTime();
      const lastAlertAt = this.lastSpikeAlertAtByDatabase.get(snapshot.database);
      if (
        detectConnectionSpike(history, snapshot.activeConnections, thresholds) &&
        (lastAlertAt === undefined || nowMs - lastAlertAt >= SPIKE_REPEAT_MS)
      ) {
        this.lastSpikeAlertAtByDatabase.set(snapshot.database, nowMs);
        this.emit({
          severity: 'suspicious',
          source: `db-postgres:${snapshot.database}`,
          summary: `Connection count spike on "${snapshot.database}": ${snapshot.activeConnections} active connections`,
          rawEvidence: {
            kind: 'connection-spike',
            database: snapshot.database,
            activeConnections: snapshot.activeConnections,
            baseline: history,
          },
        });
      }
      this.connectionHistoryByDatabase.set(
        snapshot.database,
        pushBounded(history, snapshot.activeConnections, thresholds.historySize),
      );
    }
  }

  private async checkAuthFailures(): Promise<void> {
    const thresholds = this.options.authFailureThresholds ?? DEFAULT_AUTH_FAILURE_THRESHOLDS;
    const failures = await this.options.dataSource.pollAuthFailures();
    const now = this.now();
    for (const failure of failures) {
      const key = authFailureKey(failure);
      const history = this.authFailureHistoryByKey.get(key) ?? [];
      const updated = trackWindowedEvent(history, failure.timestamp, now, thresholds.windowMs);
      this.authFailureHistoryByKey.set(key, updated);

      if (!detectRepeatedAuthFailures(updated.length, thresholds.maxFailures)) {
        continue;
      }

      const lastAlertAt = this.lastAuthAlertAtByKey.get(key) ?? 0;
      if (now.getTime() - lastAlertAt < thresholds.windowMs) {
        continue; // already alerted for this window; avoid re-alerting on every tick
      }
      this.lastAuthAlertAtByKey.set(key, now.getTime());

      this.emit({
        severity: 'suspicious',
        source: `db-postgres:${failure.database}`,
        summary: `Repeated authentication failures for "${failure.username}"${
          failure.remoteAddress ? ` from ${failure.remoteAddress}` : ''
        } (${updated.length} in ${thresholds.windowMs}ms)`,
        rawEvidence: {
          kind: 'repeated-auth-failure',
          outcome: 'refused',
          database: failure.database,
          username: failure.username,
          remoteAddress: failure.remoteAddress,
          reason: failure.reason,
          failureCount: updated.length,
          windowMs: thresholds.windowMs,
        },
      });
    }
  }

  private async checkQueryEvents(): Promise<void> {
    const rowLevelFlaggingEnabled = await (this.options.isRowLevelFlaggingEnabled
      ? this.options.isRowLevelFlaggingEnabled()
      : isRowLevelFlaggingEnabled());
    const events = await this.options.dataSource.pollQueryEvents();

    for (const event of events) {
      this.checkInjectionShapedQuery(event);
      if (rowLevelFlaggingEnabled) {
        this.checkSensitiveTableAccess(event);
      }
    }
  }

  private checkInjectionShapedQuery(event: PgQueryEvent): void {
    if (event.ownBackup === true) {
      return;
    }
    const matches = matchInjectionShapedQuery(event.normalizedQuery);
    if (matches.length === 0) {
      return;
    }
    this.emit({
      severity: severityForInjectionMatches(matches),
      source: `db-postgres:${event.database}`,
      summary: `Injection-shaped query pattern detected on "${event.database}": ${matches.join(', ')}`,
      rawEvidence: {
        kind: 'injection-shaped-query',
        database: event.database,
        queryId: event.queryId,
        matchedPatterns: matches,
        normalizedQuery: event.normalizedQuery,
      },
    });
  }

  /**
   * ONLY called when row-level flagging is explicitly enabled. Records that a query touched a
   * sensitive-looking table/column NAME — never the row's actual contents, which this watcher
   * never reads in the first place (see `types.ts` for the enforced metadata-only contract).
   */
  private checkSensitiveTableAccess(event: PgQueryEvent): void {
    const touchedIdentifiers = [...(event.tablesTouched ?? []), ...(event.columnsTouched ?? [])];
    const sensitiveMatches = matchSensitiveIdentifiers(touchedIdentifiers);
    if (sensitiveMatches.length === 0) {
      return;
    }
    const key = `${event.database}:${[...sensitiveMatches].sort().join(',')}`;
    const nowMs = this.now().getTime();
    const lastAlertAt = this.lastSensitiveAlertAtByKey.get(key);
    if (lastAlertAt !== undefined && nowMs - lastAlertAt < SENSITIVE_REPEAT_MS) {
      return;
    }
    setBounded(this.lastSensitiveAlertAtByKey, key, nowMs, MAX_SENSITIVE_KEYS);
    this.emit({
      severity: 'suspicious',
      source: `db-postgres:${event.database}`,
      summary: `Query touched sensitive-looking identifier(s) on "${event.database}": ${sensitiveMatches.join(', ')}`,
      rawEvidence: {
        kind: 'sensitive-table-access',
        database: event.database,
        queryId: event.queryId,
        matchedIdentifiers: sensitiveMatches,
        // Deliberately NOT included: row values, raw query literals. Fact-of-access only.
      },
    });
  }

  private emit(args: EmitArgs): void {
    emitWatchdogEvent({
      id: this.options.idGenerator ? this.options.idGenerator() : randomUUID(),
      domain: 'db-postgres',
      detectedAt: this.now().toISOString(),
      ...args,
    });
  }
}

function authFailureKey(failure: PgAuthFailureEvent): string {
  return `${failure.database}:${failure.username}@${failure.remoteAddress ?? 'unknown'}`;
}
