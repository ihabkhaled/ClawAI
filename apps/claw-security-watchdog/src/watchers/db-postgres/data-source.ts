import type {
  PgAuthFailureEvent,
  PgConnectionSnapshot,
  PgQueryEvent,
  PostgresMetadataDataSource,
} from './types';

/**
 * Safe default data source: returns no events. Used so `start()` never
 * accidentally opens a real DB connection if a caller forgets to supply one.
 * Real wiring (reading `pg_stat_activity`/`pg_stat_statements`/auth logs)
 * belongs in the service's composition layer, injected via
 * `DbPostgresWatcherOptions.dataSource` — never constructed inside this
 * watcher.
 */
export class NullPostgresMetadataDataSource implements PostgresMetadataDataSource {
  async pollConnectionSnapshots(): Promise<PgConnectionSnapshot[]> {
    return [];
  }

  async pollAuthFailures(): Promise<PgAuthFailureEvent[]> {
    return [];
  }

  async pollQueryEvents(): Promise<PgQueryEvent[]> {
    return [];
  }
}

/**
 * In-memory fake data source for tests: queue up metadata events and the
 * watcher consumes (and clears) them on each `pollX()` call. No network or
 * DB connection involved, ever.
 */
export class FakePostgresMetadataDataSource implements PostgresMetadataDataSource {
  private connectionSnapshots: PgConnectionSnapshot[] = [];
  private authFailures: PgAuthFailureEvent[] = [];
  private queryEvents: PgQueryEvent[] = [];

  queueConnectionSnapshots(snapshots: PgConnectionSnapshot[]): void {
    this.connectionSnapshots.push(...snapshots);
  }

  queueAuthFailures(failures: PgAuthFailureEvent[]): void {
    this.authFailures.push(...failures);
  }

  queueQueryEvents(events: PgQueryEvent[]): void {
    this.queryEvents.push(...events);
  }

  async pollConnectionSnapshots(): Promise<PgConnectionSnapshot[]> {
    return this.connectionSnapshots.splice(0, this.connectionSnapshots.length);
  }

  async pollAuthFailures(): Promise<PgAuthFailureEvent[]> {
    return this.authFailures.splice(0, this.authFailures.length);
  }

  async pollQueryEvents(): Promise<PgQueryEvent[]> {
    return this.queryEvents.splice(0, this.queryEvents.length);
  }
}
