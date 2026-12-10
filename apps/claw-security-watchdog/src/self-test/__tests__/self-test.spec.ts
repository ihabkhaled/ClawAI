import { describe, expect, it, vi } from 'vitest';
import { isScannerProbe } from '../../outcome/classify-outcome';
import type { WatchdogEvent } from '../../shared/event-bus';
import { loadLogWatcherConfig } from '../../watchers/log/config';
import { detectAttackSignatures } from '../../watchers/log/detectors/attack-signature.detector';
import { LogWatcherEngine } from '../../watchers/log/log-watcher.engine';
import { parseNginxAccessLine } from '../../watchers/log/parsers/nginx-access-log.parser';
import type { ParsedNginxAccessLine } from '../../watchers/log/types';
import { loadSelfTestConfig } from '../config';
import { isSelfProbeRequest, SELF_PROBE_PATH, SELF_PROBE_USER_AGENT } from '../is-self-probe';
import { getSelfTestStatus, runSelfTest, type SelfTestDeps } from '../run-self-test';

function logLine(
  path: string = SELF_PROBE_PATH,
  { method = 'GET', ua = SELF_PROBE_USER_AGENT, referer = '-' } = {},
): ParsedNginxAccessLine {
  const parsed = parseNginxAccessLine(
    `192.0.2.5 - - [10/Dec/2026:02:00:00 +0000] "${method} ${path} HTTP/1.1" 404 146 "${referer}" "${ua}" crawler= verdict=none`,
  );
  if (parsed === null) throw new Error('unparseable test line');
  return parsed;
}

describe('isSelfProbeRequest', () => {
  it('recognises our own request', () => {
    expect(isSelfProbeRequest(logLine())).toBe(true);
  });

  it.each([
    ['a guessed marker', logLine(`/.claw-self-test/${'0'.repeat(32)}`)],
    ['no marker', logLine('/.claw-self-test/')],
    ['an added query', logLine(`${SELF_PROBE_PATH}?file=../../etc/passwd`)],
    ['a path suffix', logLine(`${SELF_PROBE_PATH}/../../etc/passwd`)],
    ['a path prefix', logLine(`/x${SELF_PROBE_PATH}`)],
    ['another method', logLine(SELF_PROBE_PATH, { method: 'POST' })],
    ['a payload in the user agent', logLine(SELF_PROBE_PATH, { ua: '<script>alert(1)</script>' })],
    ['a payload in the referer', logLine(SELF_PROBE_PATH, { referer: '/etc/passwd' })],
  ])('refuses %s', (_name, line) => {
    expect(isSelfProbeRequest(line)).toBe(false);
  });

  it('uses a path the edge refuses and no signature matches', () => {
    expect(isScannerProbe(SELF_PROBE_PATH)).toBe(true);
    expect(detectAttackSignatures(logLine())).toBeNull();
  });

  it('has a different marker in another process', async () => {
    vi.resetModules();
    const other = await import('../is-self-probe');
    expect(other.SELF_PROBE_PATH).not.toBe(SELF_PROBE_PATH);
  });
});

describe('loadSelfTestConfig', () => {
  it('is off without a URL and runs hourly by default', () => {
    expect(loadSelfTestConfig({})).toEqual({ edgeUrl: null, intervalMs: 3_600_000 });
  });

  it.each(['abc', '0', '5', '99999999999'])('ignores the unusable interval %s', (value) => {
    expect(loadSelfTestConfig({ WATCHDOG_SELF_TEST_INTERVAL_MS: value }).intervalMs).toBe(
      3_600_000,
    );
  });

  it('reads both values', () => {
    expect(
      loadSelfTestConfig({
        WATCHDOG_SELF_TEST_URL: ' https://nginx ',
        WATCHDOG_SELF_TEST_INTERVAL_MS: '600000',
      }),
    ).toEqual({ edgeUrl: 'https://nginx', intervalMs: 600_000 });
  });
});

interface Round {
  emitted: WatchdogEvent[];
  urls: string[];
  listeners: Set<(event: WatchdogEvent) => void>;
}

/** One round against a fake edge; the access-log line goes through the real log watcher engine. */
async function round(options: {
  status?: number;
  recorded?: boolean;
  unreachable?: boolean;
}): Promise<Round> {
  const emitted: WatchdogEvent[] = [];
  const urls: string[] = [];
  const listeners: Round['listeners'] = new Set();
  const engine = new LogWatcherEngine(loadLogWatcherConfig(), (event) => {
    for (const listener of listeners) listener(event);
  });
  const deps: SelfTestDeps = {
    edgeUrl: 'https://nginx',
    eventTimeoutMs: 20,
    emit: (event) => emitted.push(event),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    request: (url) => {
      urls.push(url);
      if (options.unreachable === true) return Promise.reject(new Error('fetch failed'));
      if (options.recorded !== false) {
        engine.processLine({
          source: 'nginx-access',
          filePath: '/logs/access.log',
          line: logLine(new URL(url).pathname).raw,
          seq: 1,
        });
      }
      return Promise.resolve(options.status ?? 404);
    },
  };
  await runSelfTest(deps);
  return { emitted, urls, listeners };
}

describe('runSelfTest', () => {
  it('passes quietly when the edge refuses and the engine records it', async () => {
    const { emitted, urls, listeners } = await round({});
    expect(urls).toEqual([`https://nginx${SELF_PROBE_PATH}`]);
    expect(emitted).toEqual([]);
    expect(listeners.size).toBe(0);
    expect(getSelfTestStatus().logToAlertSeconds).toBeGreaterThanOrEqual(0);
  });

  it.each([
    ['the edge served it', { status: 200 }, ['edge-refusal']],
    ['no event arrived', { recorded: false }, ['detection']],
    ['both halves failed', { status: 502, recorded: false }, ['edge-refusal', 'detection']],
    ['the edge was unreachable', { unreachable: true }, ['edge-refusal']],
  ])('raises a monitoring gap when %s', async (_name, options, failedHalves) => {
    const { emitted, listeners } = await round(options);
    expect(emitted).toHaveLength(1);
    expect(emitted[0]?.severity).toBe('suspicious');
    expect(emitted[0]?.rawEvidence).toMatchObject({
      kind: 'monitoring-gap',
      check: 'self-test',
      failedHalves,
    });
    expect(listeners.size).toBe(0);
  });

  it('never puts the marker in the alert', async () => {
    const { emitted } = await round({ recorded: false });
    expect(JSON.stringify(emitted)).not.toContain(SELF_PROBE_PATH);
  });
});

describe('the self-probe event', () => {
  it('is info and kind self-probe, and nothing else is raised for it', () => {
    const events: WatchdogEvent[] = [];
    const engine = new LogWatcherEngine(loadLogWatcherConfig(), (event) => events.push(event));
    engine.processLine({
      source: 'nginx-access',
      filePath: '/logs/access.log',
      line: logLine().raw,
      seq: 1,
    });
    expect(events).toHaveLength(1);
    expect(events[0]?.severity).toBe('info');
    expect(events[0]?.rawEvidence['kind']).toBe('self-probe');
  });
});

describe('the self-test schedule', () => {
  it('runs once at 60 s and again one interval later, never twice at once', async () => {
    vi.useFakeTimers();
    vi.resetModules();
    const runs: number[] = [];
    const startedAt = Date.now();
    vi.doMock('../run-self-test', () => ({
      runSelfTest: () => {
        runs.push((Date.now() - startedAt) / 1000);
        return Promise.resolve();
      },
    }));
    vi.stubEnv('WATCHDOG_SELF_TEST_URL', 'https://nginx');
    vi.stubEnv('WATCHDOG_SELF_TEST_INTERVAL_MS', '60000');
    const { start } = await import('../index');
    start();
    await vi.advanceTimersByTimeAsync(180_000);
    expect(runs).toEqual([60, 120, 180]);
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.doUnmock('../run-self-test');
  });
});
