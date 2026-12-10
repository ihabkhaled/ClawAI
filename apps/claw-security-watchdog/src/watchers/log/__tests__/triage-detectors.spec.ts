import { describe, expect, it } from 'vitest';

import type { WatchdogEvent } from '../../../shared/event-bus';
import { setBounded } from '../../bounded-map';
import { loadLogWatcherConfig } from '../config';
import { isSecretPath } from '../detectors/probe-succeeded.detector';
import { LogWatcherEngine } from '../log-watcher.engine';

const IP = '203.0.113.9';

/** An engine plus a feeder of access-log lines at a given second after midnight. */
function harness(): {
  events: WatchdogEvent[];
  kinds: () => unknown[];
  send: (request: string, status: number, atSecond?: number, ip?: string) => void;
} {
  const events: WatchdogEvent[] = [];
  const engine = new LogWatcherEngine(loadLogWatcherConfig(), (event) => events.push(event));
  const counter = { seq: 0 };
  const send = (request: string, status: number, atSecond = 0, ip = IP): void => {
    counter.seq += 1;
    const time = new Date(Date.UTC(2026, 11, 7, 0, 0, atSecond)).toISOString().slice(11, 19);
    engine.processLine({
      source: 'nginx-access',
      filePath: 'access.log',
      seq: counter.seq,
      line: `${ip} - - [07/Dec/2026:${time} +0000] "${request} HTTP/1.1" ${status} 100 "-" "agent"`,
    });
  };
  // Tests interleave sources out of time order; the log-tamper detector is not what they check.
  const kinds = (): unknown[] =>
    events
      .map((event) => event.rawEvidence['kind'])
      .filter((kind) => !String(kind).startsWith('log-tamper'));
  return { events, send, kinds };
}

describe('admin-route rejections', () => {
  const ADMIN = 'GET /api/v1/admin/plans';

  it('reports a 403 on the first hit', () => {
    const { send, kinds } = harness();
    send(ADMIN, 403);
    expect(kinds()).toEqual(['unexpected-admin-access']);
  });

  it('reports a 401 only at the tenth within 5 minutes, once', () => {
    const { send, kinds } = harness();
    for (let i = 0; i < 9; i += 1) send(ADMIN, 401, i);
    expect(kinds()).toEqual([]);
    for (let i = 9; i < 15; i += 1) send(ADMIN, 401, i);
    expect(kinds()).toEqual(['unexpected-admin-access']);
  });

  it('does not add up 401s spread over more than 5 minutes', () => {
    const { send, kinds } = harness();
    for (let i = 0; i < 20; i += 1) send(ADMIN, 401, i * 40);
    expect(kinds()).toEqual([]);
  });

  it('stays quiet for a source that was let into an admin route in the last 30 minutes', () => {
    const { send, kinds } = harness();
    send(ADMIN, 200, 0);
    for (let i = 0; i < 12; i += 1) send(ADMIN, 401, 60 + i);
    expect(kinds()).toEqual([]);
    for (let i = 0; i < 12; i += 1) send(ADMIN, 401, 2_000 + i);
    expect(kinds()).toEqual(['unexpected-admin-access']);
  });

  it.each(['OPTIONS /api/v1/admin/plans', 'HEAD /api/v1/admin/plans', 'GET /api/v1/users/me'])(
    'is not silenced by %s answering 2xx',
    (request) => {
      const { send, kinds } = harness();
      send(request, 204, 0);
      for (let i = 0; i < 10; i += 1) send(ADMIN, 401, 1 + i);
      expect(kinds()).toEqual(['unexpected-admin-access']);
    },
  );

  it('reports a tricky path or an attack-signature request at once', () => {
    const { send, kinds } = harness();
    send('GET /api/v1/users/me/%2e%2e/1', 401);
    send("GET /api/v1/admin/x?q=1' OR '1'='1", 401);
    expect(kinds()).toHaveLength(2);
    expect(String(kinds()[1])).toContain('unexpected-admin-access');
  });
});

describe('probe-succeeded', () => {
  it.each([
    '/.env',
    '/.env.production',
    '/app/.env.bak',
    '/%2eenv',
    '/.git/config',
    '/.aws/credentials',
    '/.ssh/authorized_keys',
    '/backup/id_rsa',
    '/wp-config.php',
    '/phpinfo.php?x=1',
    '/dump.sql',
    '/db/site.sql.gz',
    '/index.php.bak',
    '/api/.env',
  ])('treats %s as secret', (path) => {
    expect(isSecretPath(path)).toBe(true);
  });

  it.each([
    '/',
    '/environment',
    '/.envelope',
    '/docs/git',
    '/.well-known/security.txt',
    '/search?file=.env',
    '/api/v1/files/report.sql',
    '/api/v1/files/.env',
    '/_next/static/chunks/a.bak',
    '/blog/what-is-sql',
  ])('does not treat %s as secret', (path) => {
    expect(isSecretPath(path)).toBe(false);
  });

  it.each([200, 206])('is a confirmed threat when answered %i', (status) => {
    const { send, events } = harness();
    send('GET /.env', status);
    expect(events[0]).toMatchObject({
      severity: 'confirmed-threat',
      rawEvidence: { kind: 'probe-succeeded' },
    });
  });

  it('says nothing when the probe was refused or redirected', () => {
    const { send, kinds } = harness();
    for (const status of [301, 304, 403, 404, 500]) send('GET /.env', status);
    send('OPTIONS /.env', 200);
    expect(kinds()).toEqual([]);
  });
});

describe('credential-attack-succeeded', () => {
  const LOGIN = 'POST /api/v1/auth/login';

  it('fires once when 10 failures are followed by a success', () => {
    const { send, kinds, events } = harness();
    for (let i = 0; i < 10; i += 1) send(LOGIN, 401, i);
    send(LOGIN, 200, 20);
    send(LOGIN, 200, 21);
    expect(kinds()).toEqual(['credential-attack-succeeded']);
    expect(events[0]?.severity).toBe('confirmed-threat');
  });

  it('is not reset by a success in between, and sees path variants', () => {
    const { send, kinds } = harness();
    for (let i = 0; i < 6; i += 1) send('POST /api/v1/auth/Login/', 401, i);
    send(LOGIN, 200, 7);
    for (let i = 8; i < 12; i += 1) send(LOGIN, 401, i);
    send(LOGIN, 201, 13);
    expect(kinds()).toEqual(['credential-attack-succeeded']);
  });

  it('fires for a success after an attack-signature request', () => {
    const { send, kinds } = harness();
    send('GET /files/../../etc/passwd', 404, 0);
    send(LOGIN, 200, 5);
    expect(kinds()).toEqual(['attack-signature', 'credential-attack-succeeded']);
  });

  it('stays quiet for 9 failures, old failures, another source or another route', () => {
    const { send, kinds } = harness();
    for (let i = 0; i < 9; i += 1) send(LOGIN, 401, i);
    send(LOGIN, 200, 10);
    for (let i = 0; i < 10; i += 1) send(LOGIN, 401, i, '198.51.100.1');
    send(LOGIN, 200, 11, '198.51.100.2');
    send(LOGIN, 200, 1_000, '198.51.100.1');
    for (let i = 0; i < 10; i += 1) send('POST /api/v1/auth/refresh', 401, i, '198.51.100.3');
    send(LOGIN, 200, 12, '198.51.100.3');
    expect(kinds()).toEqual([]);
  });
});

describe('setBounded', () => {
  it('never exceeds the cap and drops the least recently written', () => {
    const map = new Map<string, number>();
    setBounded(map, 'a', 1, 2);
    setBounded(map, 'b', 2, 2);
    setBounded(map, 'a', 3, 2);
    setBounded(map, 'c', 4, 2);
    expect([...map.keys()]).toEqual(['a', 'c']);
  });
});
