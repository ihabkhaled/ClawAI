/**
 * Types for the Redis/Mongo exposure-and-abuse watcher.
 *
 * Built to catch a repeat of the 2026-11-27 incident where Redis/Mongo
 * instances were reachable from the public internet (see project memory
 * `project_security_incident_2026_11_27` and the open-DB hardening work
 * referenced from `docs/03-architecture/agent-incident-threat-model.md`).
 *
 * Every sample type here is already metadata-level: command/operation
 * *shape* (name, key count, doc count) only, never raw values. Real
 * drivers (the Redis `MONITOR` stream, Mongo's `currentOp`/profiler) MUST
 * redact before constructing these samples — see `redaction.ts`.
 */

/** Result of checking whether a datastore is reachable from outside the docker-internal network. */
export interface ExposureCheckResult {
  /** True if a probe from outside the docker-internal network could reach the datastore. */
  exposedToOutsideDockerNetwork: boolean;
  /** Where the probe was attempted from, e.g. "external-probe:203.0.113.4" or "docker-internal-only". */
  checkedFrom: string;
  /** Short, redacted description of what was observed — no credentials, no payloads. */
  evidence: string;
  checkedAt: Date;
}

/** A client connection/attempt observed against Redis. */
export interface RedisClientObservation {
  clientAddr: string;
  authenticated: boolean;
  /** True for a connection that never completed AUTH before issuing a command (or was rejected for it). */
  unauthenticatedAttempt: boolean;
  timestamp: Date;
}

/** A single Redis command, already redacted to shape-only (see `redaction.ts`). */
export interface RedisCommandObservation {
  clientAddr: string;
  authenticated: boolean;
  /** Upper-cased command name, e.g. "CONFIG", "FLUSHALL". */
  command: string;
  /** Shape-only arg summary (truncated key names / subcommands), never full values. */
  argShape: string[];
  /** True if any argument beyond the shape-preview was dropped/redacted. */
  valuesRedacted: boolean;
  timestamp: Date;
}

/** Point-in-time stats snapshot (INFO-equivalent), already metadata-level. */
export interface RedisStatsSnapshot {
  usedMemoryBytes: number;
  keyCount: number;
  timestamp: Date;
}

/** One ACL user as seen by `ACL LIST`; password hashes are dropped before this is built. */
export interface RedisAclUser {
  name: string;
  enabled: boolean;
  /** `nopass`: any client may log in as this user without a password. */
  noPassword: boolean;
  /** `+@all` with `~*` or `allkeys`: unrestricted. */
  unrestricted: boolean;
}

/** Access-control posture of one Redis instance. */
export interface RedisPosture {
  aclUsers: RedisAclUser[];
}

/** Everything the Redis watcher needs for one evaluation pass. */
export interface RedisPoll {
  exposure: ExposureCheckResult;
  clientObservations: RedisClientObservation[];
  commandObservations: RedisCommandObservation[];
  stats: RedisStatsSnapshot;
  /** Absent for sources that cannot read the ACL. */
  posture?: RedisPosture;
}

/** Injectable Redis data source. The real implementation talks to Redis; tests inject a fake. */
export interface RedisDataSource {
  poll(): Promise<RedisPoll>;
}

/** A connection/auth attempt observed against Mongo. */
export interface MongoConnectionObservation {
  clientAddr: string;
  /** Database the connection targeted, e.g. "admin", "config", "clawai". */
  db: string;
  authenticated: boolean;
  authFailure: boolean;
  /** True when the target db is one of the Mongo admin databases (admin/config/local). */
  isAdminDb: boolean;
  user?: string;
  timestamp: Date;
}

/** A single Mongo operation, already metadata-level (no document contents). */
export interface MongoOperationObservation {
  clientAddr: string;
  db: string;
  collection: string;
  opType: 'read' | 'write';
  /** Number of documents the op touched/returned — a count, never the documents themselves. */
  documentCount: number;
  timestamp: Date;
}

/** One Mongo user and the roles it holds (no credentials). */
export interface MongoUserInfo {
  name: string;
  db: string;
  roles: string[];
}

/** Authentication posture of one Mongo instance. */
export interface MongoPosture {
  /** Instance label used in events. */
  target: string;
  /** `null` when the monitoring user may not read the start-up options. */
  authorizationEnabled: boolean | null;
  /** `null` when the monitoring user may not list users. */
  users: MongoUserInfo[] | null;
}

/** Everything the Mongo watcher needs for one evaluation pass. */
export interface MongoPoll {
  exposure: ExposureCheckResult;
  connectionObservations: MongoConnectionObservation[];
  operationObservations: MongoOperationObservation[];
  /** One entry per instance; absent for sources that cannot read it. */
  posture?: MongoPosture[];
}

/** Injectable Mongo data source. The real implementation talks to Mongo; tests inject a fake. */
export interface MongoDataSource {
  poll(): Promise<MongoPoll>;
}

/** One finding produced by evaluating a poll, before it becomes a `WatchdogEvent`. */
export interface DbWatcherFinding {
  domain: 'db-redis' | 'db-mongo';
  severity: 'suspicious' | 'confirmed-threat';
  kind: string;
  source: string;
  summary: string;
  /** Redacted evidence only — shapes/counts/addrs, never raw command or document contents. */
  evidence: Record<string, unknown>;
  detectedAt: Date;
}
