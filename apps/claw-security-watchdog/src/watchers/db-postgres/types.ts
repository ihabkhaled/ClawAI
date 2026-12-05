/**
 * Types for the Postgres metadata watcher.
 *
 * SAFETY CONTRACT: every shape in this file is METADATA ONLY. None of them
 * carry row-level values.
 *
 * `PgQueryEvent.normalizedQuery` is expected to come from a normalized query
 * text source (e.g. `pg_stat_statements.query`, or equivalent log
 * normalization) where literal values are already replaced with parameter
 * placeholders ($1, $2, ...). A data source implementation MUST NOT pass raw,
 * un-normalized SQL containing literal row values into this field — doing so
 * would defeat the "no row-level data by default" guarantee this watcher is
 * built around.
 */

/** A point-in-time snapshot of connection activity for one database. */
export interface PgConnectionSnapshot {
  timestamp: Date;
  database: string;
  activeConnections: number;
}

/** A single failed authentication attempt against Postgres. */
export interface PgAuthFailureEvent {
  timestamp: Date;
  database: string;
  username: string;
  remoteAddress?: string;
  reason?: string;
}

/**
 * A single executed query's shape/metadata — never its bound row values.
 *
 * `tablesTouched`/`columnsTouched` are identifier names only (e.g.
 * `"users"`, `"password_hash"`), used solely to detect *that* a sensitive
 * name pattern was touched when row-level flagging is explicitly enabled.
 */
export interface PgQueryEvent {
  timestamp: Date;
  database: string;
  queryId?: string;
  normalizedQuery: string;
  durationMs?: number;
  tablesTouched?: string[];
  columnsTouched?: string[];
}

/**
 * Injectable source of Postgres metadata. Real implementations read from
 * `pg_stat_activity`, `pg_stat_database`, `pg_stat_statements`, auth logs,
 * etc. Unit tests use a fake/in-memory implementation — this watcher never
 * opens a real DB connection in tests.
 */
export interface PostgresMetadataDataSource {
  pollConnectionSnapshots(): Promise<PgConnectionSnapshot[]>;
  pollAuthFailures(): Promise<PgAuthFailureEvent[]>;
  pollQueryEvents(): Promise<PgQueryEvent[]>;
}

export interface ConnectionSpikeThresholds {
  /** Minimum number of prior samples required before a baseline is trusted. */
  minBaselineSamples: number;
  /** Current count must be at least this multiple of the rolling baseline average. */
  spikeMultiplier: number;
  /** Current count must also clear this absolute floor (avoids noise at tiny counts, e.g. 1 -> 3). */
  minAbsoluteJump: number;
  /** How many prior samples to keep per database for the rolling baseline. */
  historySize: number;
}

export interface AuthFailureThresholds {
  /** Sliding window, in ms, over which failures are counted. */
  windowMs: number;
  /** Failures within the window at/above this count trigger an alert. */
  maxFailures: number;
}
