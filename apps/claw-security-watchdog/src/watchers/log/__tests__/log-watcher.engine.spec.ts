import { describe, expect, it } from 'vitest';
import { LogWatcherEngine } from '../log-watcher.engine';
import { loadLogWatcherConfig } from '../config';
import type { RawLogLine } from '../types';
import type { WatchdogEvent } from '../../../shared/event-bus';

function buildEngine(): { engine: LogWatcherEngine; events: WatchdogEvent[] } {
  const events: WatchdogEvent[] = [];
  const config = loadLogWatcherConfig();
  config.authFailureBurstThreshold = 5;
  config.authFailureBurstWindowMs = 60_000;
  config.adminRoutePrefixes = ['/api/v1/admin'];
  const engine = new LogWatcherEngine(config, (event) => events.push(event));
  return { engine, events };
}

function rawKind(event: WatchdogEvent): unknown {
  return (event.rawEvidence as { kind: unknown }).kind;
}

/** `events[index]` with a real assertion instead of `string | undefined`, since noUncheckedIndexedAccess applies to every array access. */
function nth<T>(array: T[], index: number): T {
  const value = array[index];
  if (value === undefined)
    throw new Error(`expected an element at index ${index}, array has ${array.length}`);
  return value;
}

function accessRaw(filePath: string, seq: number, line: string): RawLogLine {
  return { source: 'nginx-access', filePath, line, seq };
}

function authRaw(filePath: string, seq: number, line: string): RawLogLine {
  return { source: 'os-auth', filePath, line, seq };
}

function appRaw(
  filePath: string,
  seq: number,
  level: string,
  time: number,
  msg: string,
): RawLogLine {
  return { source: 'app', filePath, seq, line: JSON.stringify({ level, time, msg }) };
}

describe('LogWatcherEngine', () => {
  it('produces no event for a stream of entirely benign lines', () => {
    const { engine, events } = buildEngine();

    engine.processLine(
      accessRaw(
        '/var/log/nginx/access.log',
        1,
        '203.0.113.7 - - [05/Dec/2026:13:45:01 +0000] "GET /api/v1/health HTTP/1.1" 200 123 "-" "curl/8.0" crawler= verdict=none',
      ),
    );
    engine.processLine(
      accessRaw(
        '/var/log/nginx/access.log',
        2,
        '203.0.113.7 - - [05/Dec/2026:13:45:02 +0000] "GET /api/v1/threads HTTP/1.1" 200 456 "-" "curl/8.0" crawler= verdict=none',
      ),
    );
    engine.processLine(
      authRaw(
        '/var/log/auth.log',
        1,
        'Dec  5 13:45:03 prod-host sshd[1]: Accepted password for deploy from 10.0.0.5 port 22 ssh2',
      ),
    );
    engine.processLine(
      appRaw('/var/log/app.log', 1, 'info', Date.parse('2026-12-05T13:45:04Z'), 'request handled'),
    );

    expect(events).toHaveLength(0);
  });

  it('emits a suspicious event on a burst of auth failures from one source', () => {
    const { engine, events } = buildEngine();
    const seconds = ['01', '02', '03', '04', '05'];

    for (const [i, second] of seconds.entries()) {
      const line = `Dec  5 13:45:${second} prod-host sshd[1]: Failed password for root from 198.51.100.9 port 51515 ssh2`;
      engine.processLine(authRaw('/var/log/auth.log', i + 1, line));
    }

    expect(events).toHaveLength(1);
    const event = nth(events, 0);
    expect(event.domain).toBe('log');
    expect(event.severity).toBe('suspicious');
    expect(event.source).toBe('198.51.100.9');
    expect(rawKind(event)).toBe('auth-failure-burst');
  });

  it('escalates to confirmed-threat when a successful login follows a live failure burst', () => {
    const { engine, events } = buildEngine();
    const seconds = ['01', '02', '03', '04', '05'];
    for (const [i, second] of seconds.entries()) {
      engine.processLine(
        authRaw(
          '/var/log/auth.log',
          i + 1,
          `Dec  5 13:45:${second} prod-host sshd[1]: Failed password for root from 198.51.100.9 port 51515 ssh2`,
        ),
      );
    }
    engine.processLine(
      authRaw(
        '/var/log/auth.log',
        6,
        'Dec  5 13:45:06 prod-host sshd[1]: Accepted password for deploy from 198.51.100.9 port 51515 ssh2',
      ),
    );

    expect(events).toHaveLength(2);
    const secondEvent = nth(events, 1);
    expect(secondEvent.severity).toBe('confirmed-threat');
    expect(rawKind(secondEvent)).toBe('auth-failure-burst-then-success');
  });

  it('publishes host-auth events through the engine and keeps ordinary sudo quiet', () => {
    const { engine, events } = buildEngine();
    const lines = [
      'Dec  5 13:50:00 prod-host sudo:    deploy : TTY=pts/0 ; PWD=/srv ; USER=root ; COMMAND=/usr/bin/apt update',
      'Dec  5 13:50:01 prod-host sshd[1]: Accepted publickey for root from 203.0.113.7 port 22 ssh2',
      'Dec  5 13:50:02 prod-host useradd[2]: new user: name=eve, UID=1002, GID=1002',
    ];
    for (const [i, text] of lines.entries())
      engine.processLine(authRaw('/var/log/auth.log', i + 1, text));

    expect(events.map(rawKind)).toEqual(['auth-compromise-ssh-root', 'auth-new-user']);
    expect(nth(events, 0).severity).toBe('confirmed-threat');
    expect(JSON.stringify(events)).not.toContain('apt update');
  });

  it('emits a suspicious event for an attack-signature match in an access log line', () => {
    const { engine, events } = buildEngine();
    engine.processLine(
      accessRaw(
        '/var/log/nginx/access.log',
        1,
        '203.0.113.7 - - [05/Dec/2026:13:45:01 +0000] "GET /api/v1/search?q=\' OR 1=1 HTTP/1.1" 200 1 "-" "curl/8.0" crawler= verdict=none',
      ),
    );

    expect(events).toHaveLength(1);
    const event = nth(events, 0);
    expect(event.severity).toBe('suspicious');
    expect(rawKind(event)).toBe('attack-signature');
  });

  it('joins an attack signature on a refused admin route, and keeps it an attempt', () => {
    const { engine, events } = buildEngine();
    engine.processLine(
      accessRaw(
        '/var/log/nginx/access.log',
        1,
        '203.0.113.7 - - [05/Dec/2026:13:45:01 +0000] "GET /api/v1/admin/users?id=\' OR 1=1 HTTP/1.1" 403 1 "-" "curl/8.0" crawler= verdict=none',
      ),
    );

    expect(events).toHaveLength(1);
    expect(rawKind(nth(events, 0))).toBe('attack-signature+unexpected-admin-access');
    expect(nth(events, 0).severity).toBe('suspicious');
  });

  it('emits a suspicious event when a log file shows a tamper sign (a large gap)', () => {
    const { engine, events } = buildEngine();
    const base = Date.parse('2026-12-05T13:45:00Z');
    engine.processLine(appRaw('/var/log/app.log', 1, 'info', base, 'first'));
    engine.processLine(
      appRaw('/var/log/app.log', 2, 'info', base + 20 * 60_000, 'after a big gap'),
    );

    const tamperEvent = events.find((event) => String(rawKind(event)).startsWith('log-tamper'));
    expect(tamperEvent).toBeDefined();
    expect(tamperEvent?.severity).toBe('suspicious');
  });

  it('emits a suspicious event for a truncated file via notifyTruncation', () => {
    const { engine, events } = buildEngine();
    engine.notifyTruncation('/var/log/app.log', 0, 10_000); // first observation: establishes baseline, no signal
    expect(events).toHaveLength(0);

    engine.notifyTruncation('/var/log/app.log', 10_000, 10); // shrank: tamper sign
    expect(events).toHaveLength(1);
    expect(rawKind(nth(events, 0))).toBe('log-tamper-log-truncation');
  });
});
