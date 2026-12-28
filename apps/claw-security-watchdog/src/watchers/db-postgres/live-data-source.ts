import { identifiersIn } from './patterns';
import { normalizeQueryText } from './query-normalizer';
import { PgConnection, type PgConnectionTarget, type PgRow } from './pg-wire';
import type {
  PgAuthFailureEvent,
  PgConnectionSnapshot,
  PgHbaRule,
  PgLongQuery,
  PgPostureSnapshot,
  PgQueryEvent,
  PgRoleInfo,
  PostgresMetadataDataSource,
} from './types';

const POSTURE_EVERY_MS = 60_000;

const SQL_CONNECTIONS = `SELECT datname, count(*)::text AS n FROM pg_stat_activity
  WHERE backend_type = 'client backend' AND datname IS NOT NULL AND pid <> pg_backend_pid()
  GROUP BY datname`;

const SQL_ACTIVITY = `SELECT pid::text AS pid, usename, datname, state,
  (extract(epoch FROM (now() - query_start)) * 1000)::bigint::text AS duration_ms,
  query_start::text AS query_start, query, application_name, client_port::text AS client_port
  FROM pg_stat_activity
  WHERE backend_type = 'client backend' AND pid <> pg_backend_pid()
    AND usename IS DISTINCT FROM current_user AND query <> '' AND query_start IS NOT NULL`;

const SQL_ROLES = `SELECT rolname, rolsuper::text, rolcanlogin::text, rolcreaterole::text,
  rolcreatedb::text, rolreplication::text, rolbypassrls::text FROM pg_roles WHERE rolname !~ '^pg_'`;

const SQL_EXTENSIONS = 'SELECT extname FROM pg_extension';

const SQL_SETTINGS = `SELECT name, setting FROM pg_settings
  WHERE name IN ('password_encryption', 'listen_addresses')`;

const SQL_HBA = `SELECT type, database::text AS database, user_name::text AS user_name, address, auth_method
  FROM pg_hba_file_rules WHERE error IS NULL`;

function ignoreError(): void {
  // A failed statement is reported to its own caller; the chain only needs to keep going.
}

interface TargetState {
  connection: PgConnection | null;
  /** Serialises statements: the simple protocol allows one in flight per connection. */
  chain: Promise<unknown>;
  seenQueries: Set<string>;
  lastPostureAt: number;
  error: string | null;
}

function parsePgArray(value: string | null): string[] {
  if (value === null) {
    return [];
  }
  return value
    .replace(/^\{|\}$/g, '')
    .split(',')
    .map((part) => part.replace(/^"|"$/g, ''))
    .filter((part) => part !== '');
}

/**
 * The name alone is free text a client may set; the local socket is not reachable over the
 * network, so an injection coming through a service can never have both.
 */
function isOwnBackup(row: PgRow): boolean {
  return row['application_name'] === 'pg_dump' && row['client_port'] === '-1';
}

function toRole(row: PgRow): PgRoleInfo {
  return {
    name: row['rolname'] ?? '',
    superuser: row['rolsuper'] === 'true',
    canLogin: row['rolcanlogin'] === 'true',
    createRole: row['rolcreaterole'] === 'true',
    createDb: row['rolcreatedb'] === 'true',
    replication: row['rolreplication'] === 'true',
    bypassRls: row['rolbypassrls'] === 'true',
  };
}

function toHbaRule(row: PgRow): PgHbaRule {
  return {
    type: row['type'] ?? '',
    databases: parsePgArray(row['database'] ?? null),
    users: parsePgArray(row['user_name'] ?? null),
    address: row['address'] ?? null,
    method: row['auth_method'] ?? '',
  };
}

/**
 * Reads Postgres METADATA through a role that holds only `pg_monitor` (see
 * `infra/postgres/watchdog-readonly-role.sql`): `pg_stat_activity`, `pg_roles`, `pg_extension`,
 * `pg_settings` and `pg_hba_file_rules`. It has no table privileges, so row data is unreachable by
 * construction. Statements read from `pg_stat_activity` are reduced to their shape before leaving.
 * A target that cannot be read is skipped and named in `unreadableTargets()`; it is retried on the
 * next poll.
 */
export class PostgresLiveDataSource implements PostgresMetadataDataSource {
  private readonly states = new Map<string, TargetState>();

  constructor(
    private readonly targets: readonly PgConnectionTarget[],
    private readonly now: () => Date = () => new Date(),
  ) {
    for (const target of targets) {
      this.states.set(target.label, {
        connection: null,
        chain: Promise.resolve(),
        seenQueries: new Set(),
        lastPostureAt: 0,
        error: null,
      });
    }
  }

  unreadableTargets(): readonly string[] {
    return [...this.states.entries()]
      .filter(([, state]) => state.error !== null)
      .map(([label, state]) => `${label}: ${state.error ?? ''}`);
  }

  async pollConnectionSnapshots(): Promise<PgConnectionSnapshot[]> {
    const snapshots: PgConnectionSnapshot[] = [];
    await this.forEachTarget(async (target, run) => {
      const rows = await run(SQL_CONNECTIONS);
      for (const row of rows) {
        snapshots.push({
          timestamp: this.now(),
          database: `${target.host}/${row['datname'] ?? 'unknown'}`,
          activeConnections: Number.parseInt(row['n'] ?? '0', 10),
        });
      }
    });
    return snapshots;
  }

  /** Failed logins are written to the server log only; no catalog view carries them. */
  async pollAuthFailures(): Promise<PgAuthFailureEvent[]> {
    return [];
  }

  async pollQueryEvents(): Promise<PgQueryEvent[]> {
    const events: PgQueryEvent[] = [];
    await this.forEachTarget(async (target, run, state) => {
      const rows = await run(SQL_ACTIVITY);
      const current = new Set<string>();
      for (const row of rows) {
        const key = `${row['pid'] ?? ''}@${row['query_start'] ?? ''}`;
        current.add(key);
        if (state.seenQueries.has(key)) {
          continue;
        }
        const normalizedQuery = normalizeQueryText(row['query'] ?? '');
        events.push({
          timestamp: this.now(),
          database: `${target.host}/${row['datname'] ?? 'unknown'}`,
          queryId: key,
          normalizedQuery,
          durationMs: Number.parseInt(row['duration_ms'] ?? '0', 10),
          columnsTouched: identifiersIn(normalizedQuery),
          ownBackup: isOwnBackup(row),
        });
      }
      state.seenQueries = current;
    });
    return events;
  }

  async pollPosture(): Promise<PgPostureSnapshot[]> {
    const snapshots: PgPostureSnapshot[] = [];
    await this.forEachTarget(async (target, run, state) => {
      if (this.now().getTime() - state.lastPostureAt < POSTURE_EVERY_MS) {
        return;
      }
      state.lastPostureAt = this.now().getTime();
      const [roles, extensions, settings, activity] = [
        await run(SQL_ROLES),
        await run(SQL_EXTENSIONS),
        await run(SQL_SETTINGS),
        await run(SQL_ACTIVITY),
      ];
      const hbaRules = await run(SQL_HBA).then(
        (rows) => rows.map(toHbaRule),
        () => null,
      );
      const setting = (name: string): string | null =>
        settings.find((row) => row['name'] === name)?.['setting'] ?? null;
      const longQueries: PgLongQuery[] = activity
        .filter((row) => row['state'] === 'active')
        .map((row) => ({
          pid: Number.parseInt(row['pid'] ?? '0', 10),
          user: row['usename'] ?? '',
          database: row['datname'] ?? '',
          durationMs: Number.parseInt(row['duration_ms'] ?? '0', 10),
          state: row['state'] ?? '',
          normalizedQuery: normalizeQueryText(row['query'] ?? ''),
        }));
      snapshots.push({
        timestamp: this.now(),
        target: target.label,
        roles: roles.map(toRole),
        extensions: extensions.map((row) => row['extname'] ?? ''),
        passwordEncryption: setting('password_encryption'),
        listenAddresses: setting('listen_addresses'),
        hbaRules,
        longQueries,
      });
    });
    return snapshots;
  }

  /** Closes every connection (tests and shutdown). */
  close(): void {
    for (const state of this.states.values()) {
      state.connection?.close();
      state.connection = null;
    }
  }

  private async forEachTarget(
    work: (
      target: PgConnectionTarget,
      run: (sql: string) => Promise<PgRow[]>,
      state: TargetState,
    ) => Promise<void>,
  ): Promise<void> {
    await Promise.all(
      this.targets.map(async (target) => {
        const state = this.states.get(target.label);
        if (state === undefined) {
          return;
        }
        const run = (sql: string): Promise<PgRow[]> => this.runOn(target, state, sql);
        try {
          await work(target, run, state);
          state.error = null;
        } catch (error) {
          state.error = error instanceof Error ? error.message : String(error);
          state.connection?.close();
          state.connection = null;
        }
      }),
    );
  }

  private runOn(target: PgConnectionTarget, state: TargetState, sql: string): Promise<PgRow[]> {
    const next = state.chain.then(async () => {
      if (state.connection === null) {
        const connection = new PgConnection(target);
        await connection.connect();
        state.connection = connection;
      }
      return state.connection.query(sql);
    });
    state.chain = next.catch(ignoreError);
    return next;
  }
}
