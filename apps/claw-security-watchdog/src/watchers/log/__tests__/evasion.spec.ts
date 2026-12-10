import { describe, expect, it } from 'vitest';

import { eventDedupeKey } from '../../../alerting/utilities/alert-record-mapper.utility';
import { alertPayload } from '../../../notify/webhook-payload';
import { isScannerProbe } from '../../../outcome/classify-outcome';
import type { WatchdogEvent } from '../../../shared/event-bus';
import { parseNginxAccessLine as parseTrafficLine } from '../../nginx/access-log-parser';
import { loadLogWatcherConfig } from '../config';
import { LogWatcherEngine } from '../log-watcher.engine';
import { parseNginxAccessLine } from '../parsers/nginx-access-log.parser';

/** Ways a sender could hide from the watchdog, or make it cry wolf. */

const TIME = '[10/Dec/2026:16:48:24 +0000]';
const TAIL = `"GET /admin?q=../../etc/passwd HTTP/1.1" 200 2 "-" "-"`;
const EDGE =
  'rid=abc rt=0.001 ust="200" uaddr="10.0.0.2:4001" host="x" rlen=101 probe=0 limit=PASSED crawler=- verdict=none';

// nginx writes `$remote_user` from any Basic header, with its spaces and brackets as they are
// (it escapes only quotes, backslashes and control bytes). Both shapes were read off a real nginx.
const HOSTILE_USERS = ['a b', 'x [01/Jan/2020', '[', '] [ ]', 'a [b] c'];

describe('a typed Basic user name cannot make a request unreadable', () => {
  it.each(HOSTILE_USERS)('reads the line with remote user %j', (user) => {
    const line = `192.0.2.7 - ${user} ${TIME} ${TAIL} ${EDGE}`;

    const parsed = parseNginxAccessLine(line);

    expect(parsed).toMatchObject({
      remoteAddr: '192.0.2.7',
      path: '/admin?q=../../etc/passwd',
      status: 200,
      edge: { upstreamStatus: '200', scannerProbe: false },
    });
    expect(parsed?.time?.toISOString()).toBe('2026-12-10T16:48:24.000Z');
    expect(parseTrafficLine(line)).toMatchObject({ remoteAddr: '192.0.2.7', status: 200 });
  });

  it('does not read an nginx error line as a request', () => {
    const line =
      '2026/12/10 16:48:24 [error] 7#7: *1 open() "/x" failed, client: 192.0.2.7, request: "GET /x HTTP/1.1"';

    expect(parseNginxAccessLine(line)).toBeNull();
    expect(parseTrafficLine(line)).toBeNull();
  });

  it('stays fast on a line full of brackets', () => {
    const line = `192.0.2.7 - ${'['.repeat(60_000)} ${'[a'.repeat(30_000)}`;
    const started = performance.now();

    expect(parseNginxAccessLine(line)).toBeNull();
    expect(parseTrafficLine(line)).toBeNull();
    expect(performance.now() - started).toBeLessThan(500);
  });
});

describe('one file tailed as both the access and the error log (production)', () => {
  const SHARED = '/var/log/claw-nginx/access.log';
  const access = (second: string): string =>
    `192.0.2.7 - - [10/Dec/2026:16:48:${second} +0000] "GET / HTTP/1.1" 200 2 "-" "-"`;
  const errorLine = '2026/12/10 16:48:01 [error] 7#7: *1 upstream timed out';

  function kinds(
    errorPath: string,
    steps: readonly ['nginx-access' | 'nginx-error', string, string][],
  ): unknown[] {
    const events: WatchdogEvent[] = [];
    const engine = new LogWatcherEngine(
      { ...loadLogWatcherConfig(), nginxAccessLogPaths: [SHARED], nginxErrorLogPaths: [errorPath] },
      (event) => events.push(event),
    );
    for (const [seq, [source, filePath, line]] of steps.entries()) {
      engine.processLine({ source, filePath, line, seq });
    }
    return events.map((event) => event.rawEvidence['kind']);
  }

  it('does not call the second reader catching up a tampered log', () => {
    // The access tail reads the whole chunk first, then the error tail reads the older error line.
    expect(
      kinds(SHARED, [
        ['nginx-access', SHARED, access('00')],
        ['nginx-access', SHARED, access('30')],
        ['nginx-error', SHARED, errorLine],
      ]),
    ).toEqual([]);
  });

  it('still reports an access line that goes back in time', () => {
    expect(
      kinds(SHARED, [
        ['nginx-access', SHARED, access('30')],
        ['nginx-access', SHARED, access('00')],
      ]),
    ).toEqual(['log-tamper-out-of-order-timestamp']);
  });

  it('still watches a separate error log', () => {
    const separate = '/var/log/nginx/error.log';

    expect(
      kinds(separate, [
        ['nginx-error', separate, '2026/12/10 16:48:30 [error] 7#7: *1 a'],
        ['nginx-error', separate, errorLine],
      ]),
    ).toEqual(['log-tamper-out-of-order-timestamp']);
  });
});

describe('the scanner patterns stay fast', () => {
  it('reads a run of question marks without going quadratic', () => {
    const target = `/${'?'.repeat(8_191)}`;
    const started = performance.now();

    for (let i = 0; i < 50; i += 1) expect(isScannerProbe(target)).toBe(false);

    expect(performance.now() - started).toBeLessThan(500);
  });

  it('still finds a traversal after any question mark', () => {
    expect(isScannerProbe('/a?x=1?y=../../etc')).toBe(true);
    expect(isScannerProbe('/a?x=1?y=../etc/passwd')).toBe(true);
  });
});

describe('a confirmed threat does not fold into a lesser alert', () => {
  const served = (severity: WatchdogEvent['severity']): WatchdogEvent => ({
    id: 'e',
    domain: 'log',
    severity,
    source: '192.0.2.7',
    detectedAt: '2026-12-10T16:48:24.000Z',
    summary: 's',
    rawEvidence: {
      kind: 'attack-signature',
      outcome: 'served',
      evidence: { method: 'GET', path: '/a?q=1' },
    },
  });

  // Same address, path and kind: the second signature came in the user agent.
  it('keys them apart, so the confirmed one still emails', () => {
    expect(eventDedupeKey(served('confirmed-threat'))).not.toBe(
      eventDedupeKey(served('suspicious')),
    );
  });
});

describe('request text cannot ping or link in a chat webhook', () => {
  it('removes the angle brackets chat tools read as markup', () => {
    const payload = alertPayload(
      'alert',
      {
        id: 'a',
        severity: 'high',
        explanation: 'served "GET /<!channel><https://evil.example|reset password>"',
      } as Parameters<typeof alertPayload>[1],
      'https://claw.local/admin',
    );

    expect(payload['text']).not.toMatch(/[<>]/);
    expect(payload['text']).toContain('!channel');
  });
});
