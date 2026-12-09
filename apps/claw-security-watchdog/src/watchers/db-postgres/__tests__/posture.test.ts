import { describe, expect, it } from 'vitest';

import { loadPostgresTargetsConfig } from '../config';
import { emptyPostureMemory, evaluatePosture } from '../posture';
import { parsePostgresUrl } from '../pg-wire';
import { matchInjectionShapedQuery } from '../patterns';
import { normalizeQueryText } from '../query-normalizer';
import type { PgPostureSnapshot, PgRoleInfo } from '../types';

function role(name: string, overrides: Partial<PgRoleInfo> = {}): PgRoleInfo {
  return {
    name,
    superuser: false,
    canLogin: true,
    createRole: false,
    createDb: false,
    replication: false,
    bypassRls: false,
    ...overrides,
  };
}

function snapshot(overrides: Partial<PgPostureSnapshot> = {}): PgPostureSnapshot {
  return {
    timestamp: new Date('2026-12-06T00:00:00Z'),
    target: 'pg-auth/claw_auth',
    roles: [role('app')],
    extensions: ['plpgsql'],
    passwordEncryption: 'scram-sha-256',
    listenAddresses: '*',
    hbaRules: [],
    longQueries: [],
    ...overrides,
  };
}

describe('normalizeQueryText', () => {
  it('drops string and number literals but keeps a tautology visible to the injection patterns', () => {
    const normalized = normalizeQueryText(
      "SELECT * FROM users WHERE id = 42 AND name = 'bob' OR 1=1",
    );
    expect(normalized).not.toContain('bob');
    expect(normalized).not.toContain('42');
    expect(matchInjectionShapedQuery(normalized)).toContain('tautology-or-1-1');
  });

  it('keeps the quoted always-true shape without the values', () => {
    const normalized = normalizeQueryText("SELECT 1 WHERE name = 'x' OR 'secret'='secret'");
    expect(normalized).not.toContain('secret');
    expect(matchInjectionShapedQuery(normalized)).toContain('always-true-quote');
  });

  it('redacts dollar-quoted strings, tagged or not', () => {
    expect(normalizeQueryText('SELECT $$top secret$$, $tag$more secret$tag$ FROM t')).toBe(
      "SELECT '?', '?' FROM t",
    );
  });

  it('keeps a backslash-escaped quote inside an E string redacted', () => {
    const normalized = normalizeQueryText("SELECT E'it\\'s secret' AS a, 'plain' AS b");
    expect(normalized).not.toContain('secret');
    expect(normalized).toBe("SELECT E'?' AS a, '?' AS b");
  });

  it('treats a quote after a word ending in e as a plain string, not an E string', () => {
    // LIKE'a\\' is a complete plain string: the backslash does not escape the closing quote.
    expect(normalizeQueryText("SELECT 1 WHERE a LIKE'x\\' OR b = 'secret'")).not.toContain(
      'secret',
    );
    expect(normalizeQueryText("SELECT CASE WHEN a THEN 1 ELSE'p\\' END, 'secret'")).not.toContain(
      'secret',
    );
  });

  it('redacts everything after an unclosed quote or dollar quote', () => {
    expect(normalizeQueryText("SELECT 1 WHERE name = 'leaks everything after")).toBe(
      "SELECT $1 WHERE name = '?'",
    );
    expect(normalizeQueryText('SELECT $$never closed secret')).toBe("SELECT '?'");
  });

  it('leaves positional parameters and identifiers containing a dollar alone', () => {
    expect(normalizeQueryText('SELECT a$b FROM t WHERE id = $1')).toBe(
      'SELECT a$b FROM t WHERE id = $1',
    );
  });
});

describe('evaluatePosture', () => {
  it('flags a trust rule from the network as a confirmed threat and ignores loopback trust', () => {
    const findings = evaluatePosture(
      snapshot({
        hbaRules: [
          {
            type: 'host',
            databases: ['all'],
            users: ['all'],
            address: '127.0.0.1/32',
            method: 'trust',
          },
          { type: 'host', databases: ['all'], users: ['all'], address: 'all', method: 'trust' },
          {
            type: 'host',
            databases: ['all'],
            users: ['all'],
            address: 'all',
            method: 'scram-sha-256',
          },
        ],
      }),
      emptyPostureMemory(),
    );
    expect(findings.map((finding) => finding.kind)).toEqual(['hba-trust']);
    expect(findings[0]?.severity).toBe('confirmed-threat');
  });

  it('records a baseline on the first pass and then reports a new superuser and extension', () => {
    const memory = emptyPostureMemory();
    expect(evaluatePosture(snapshot(), memory)).toEqual([]);
    const findings = evaluatePosture(
      snapshot({
        roles: [role('app'), role('intruder', { superuser: true })],
        extensions: ['plpgsql', 'dblink'],
      }),
      memory,
    );
    expect(findings.map((finding) => finding.kind).sort()).toEqual([
      'new-extension',
      'new-superuser',
    ]);
    expect(findings.every((finding) => finding.severity === 'confirmed-threat')).toBe(true);
  });

  it('reports a role that gained a privilege and a query past the long-query threshold', () => {
    const memory = emptyPostureMemory();
    evaluatePosture(snapshot(), memory);
    const findings = evaluatePosture(
      snapshot({
        roles: [role('app', { createRole: true })],
        longQueries: [
          {
            pid: 1,
            user: 'app',
            database: 'claw_auth',
            durationMs: 10_000,
            state: 'active',
            normalizedQuery: 'SELECT pg_sleep($1)',
          },
        ],
      }),
      memory,
      { longQueryMs: 5_000 },
    );
    expect(findings.map((finding) => finding.kind).sort()).toEqual([
      'long-running-query',
      'role-privilege-gained',
    ]);
  });

  it('flags md5 password hashing', () => {
    const findings = evaluatePosture(snapshot({ passwordEncryption: 'md5' }), emptyPostureMemory());
    expect(findings.map((finding) => finding.kind)).toEqual(['weak-password-hashing']);
  });
});

describe('postgres target config', () => {
  it('parses a URL without putting the password in the label', () => {
    const target = parsePostgresUrl('postgres://watchdog_monitor:pw%21x@pg-auth:5432/claw_auth');
    expect(target).toMatchObject({
      host: 'pg-auth',
      port: 5432,
      user: 'watchdog_monitor',
      password: 'pw!x',
      database: 'claw_auth',
    });
    expect(target.label).toBe('pg-auth/claw_auth');
  });

  it('is not configured when the variable is unset and counts invalid entries', () => {
    expect(loadPostgresTargetsConfig({}).targets).toEqual([]);
    const config = loadPostgresTargetsConfig({
      WATCHDOG_POSTGRES_URL: 'postgres://u:p@a:5432/x, nonsense ,postgres://u:p@b/y',
    });
    expect(config.targets.map((target) => target.host)).toEqual(['a', 'b']);
    expect(config.invalidCount).toBe(1);
  });
});
