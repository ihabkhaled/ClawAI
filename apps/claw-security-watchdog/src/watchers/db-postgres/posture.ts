import type { WatchdogSeverity } from '../../shared/event-bus';
import type { PgHbaRule, PgPostureSnapshot, PgRoleInfo, PosturePostgresThresholds } from './types';

export const DEFAULT_POSTURE_THRESHOLDS: PosturePostgresThresholds = {
  longQueryMs: 5 * 60_000,
};

/** Extensions that let a database user reach the file system, the network or arbitrary code. */
const DANGEROUS_EXTENSIONS: ReadonlySet<string> = new Set([
  'plpython3u',
  'plpythonu',
  'plperlu',
  'pltclu',
  'file_fdw',
  'dblink',
  'postgres_fdw',
  'adminpack',
  'lo',
]);

const LOOPBACK_ADDRESSES: ReadonlySet<string> = new Set([
  '127.0.0.1/32',
  '::1/128',
  '127.0.0.1',
  '::1',
  'localhost',
]);

export interface PostureFinding {
  kind: string;
  severity: WatchdogSeverity;
  summary: string;
  evidence: Record<string, unknown>;
}

/** What one instance looked like on the last pass; the first pass only records it. */
export interface PostureMemory {
  roles: Map<string, PgRoleInfo>;
  extensions: Set<string>;
}

export function emptyPostureMemory(): PostureMemory {
  return { roles: new Map(), extensions: new Set() };
}

function isLoopback(rule: PgHbaRule): boolean {
  return rule.address !== null && LOOPBACK_ADDRESSES.has(rule.address);
}

function evaluateHba(snapshot: PgPostureSnapshot): PostureFinding[] {
  const findings: PostureFinding[] = [];
  for (const rule of snapshot.hbaRules ?? []) {
    if (rule.type === 'local' || isLoopback(rule)) {
      continue;
    }
    if (rule.method === 'trust') {
      findings.push({
        kind: 'hba-trust',
        severity: 'confirmed-threat',
        summary: `${snapshot.target}: pg_hba allows "trust" (no password) for ${rule.type} connections from ${rule.address ?? 'any address'}`,
        evidence: { type: rule.type, address: rule.address, method: rule.method },
      });
    } else if (rule.method === 'md5' || rule.method === 'password') {
      findings.push({
        kind: 'hba-weak-method',
        severity: 'suspicious',
        summary: `${snapshot.target}: pg_hba uses the weak method "${rule.method}" for ${rule.address ?? 'any address'}`,
        evidence: { type: rule.type, address: rule.address, method: rule.method },
      });
    }
  }
  return findings;
}

function evaluateRoles(snapshot: PgPostureSnapshot, memory: PostureMemory): PostureFinding[] {
  const findings: PostureFinding[] = [];
  const first = memory.roles.size === 0;
  for (const role of snapshot.roles) {
    const before = memory.roles.get(role.name);
    if (first) {
      continue;
    }
    if (before === undefined) {
      findings.push({
        kind: role.superuser ? 'new-superuser' : 'new-role',
        severity: role.superuser || role.replication ? 'confirmed-threat' : 'suspicious',
        summary: `${snapshot.target}: new database role "${role.name}"${role.superuser ? ' with SUPERUSER' : ''}`,
        evidence: { role: role.name, superuser: role.superuser, canLogin: role.canLogin },
      });
      continue;
    }
    const gained = [
      role.superuser && !before.superuser ? 'superuser' : '',
      role.replication && !before.replication ? 'replication' : '',
      role.createRole && !before.createRole ? 'createRole' : '',
      role.bypassRls && !before.bypassRls ? 'bypassRls' : '',
    ].filter((flag) => flag !== '');
    if (gained.length > 0) {
      findings.push({
        kind: 'role-privilege-gained',
        severity: 'confirmed-threat',
        summary: `${snapshot.target}: role "${role.name}" gained ${gained.join(', ')}`,
        evidence: { role: role.name, gained },
      });
    }
  }
  return findings;
}

function evaluateExtensions(snapshot: PgPostureSnapshot, memory: PostureMemory): PostureFinding[] {
  if (memory.extensions.size === 0) {
    return [];
  }
  return snapshot.extensions
    .filter((name) => !memory.extensions.has(name))
    .map((name) => ({
      kind: 'new-extension',
      severity: DANGEROUS_EXTENSIONS.has(name) ? 'confirmed-threat' : 'suspicious',
      summary: `${snapshot.target}: extension "${name}" was installed`,
      evidence: { extension: name },
    }));
}

/**
 * Evaluates one instance's posture against what was seen before. Pure apart from updating
 * `memory`; the first pass for an instance records a baseline and only reports static problems.
 */
export function evaluatePosture(
  snapshot: PgPostureSnapshot,
  memory: PostureMemory,
  thresholds: PosturePostgresThresholds = DEFAULT_POSTURE_THRESHOLDS,
): PostureFinding[] {
  const findings: PostureFinding[] = [
    ...evaluateHba(snapshot),
    ...evaluateRoles(snapshot, memory),
    ...evaluateExtensions(snapshot, memory),
  ];

  if (snapshot.passwordEncryption !== null && snapshot.passwordEncryption !== 'scram-sha-256') {
    findings.push({
      kind: 'weak-password-hashing',
      severity: 'suspicious',
      summary: `${snapshot.target}: password_encryption is "${snapshot.passwordEncryption}", not scram-sha-256`,
      evidence: { passwordEncryption: snapshot.passwordEncryption },
    });
  }

  for (const query of snapshot.longQueries) {
    if (query.durationMs < thresholds.longQueryMs) {
      continue;
    }
    findings.push({
      kind: 'long-running-query',
      severity: 'suspicious',
      summary: `${snapshot.target}: a query by "${query.user}" has run for ${Math.round(query.durationMs / 1000)}s`,
      evidence: {
        pid: query.pid,
        user: query.user,
        state: query.state,
        durationMs: query.durationMs,
        normalizedQuery: query.normalizedQuery,
      },
    });
  }

  memory.roles = new Map(snapshot.roles.map((role) => [role.name, role]));
  memory.extensions = new Set(snapshot.extensions);
  return findings;
}
