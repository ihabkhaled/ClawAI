import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as eventBus from '../../../shared/event-bus';
import { getWatcherSnapshot, resetWatcherHeartbeatRegistry } from '../../../self-protection/index';
import type { NginxWatcherConfig } from '../config';
import {
  runConfigDriftCheckOnce,
  runTlsCheckOnce,
  runTrafficCheckOnce,
  start,
  stop,
} from '../index';
import type { FileTailer } from '../log-tail-reader';

function baseConfig(dir: string, overrides: Partial<NginxWatcherConfig> = {}): NginxWatcherConfig {
  return {
    nginxContainerName: 'claw-nginx',
    runningNginxConfPath: null,
    runningLocationsConfPath: null,
    committedNginxConfPath: path.join(dir, 'nginx.conf'),
    committedLocationsConfPath: path.join(dir, 'locations.conf'),
    configDriftDebounceMs: 10,
    configDriftConfirmAfterChecks: 2,
    // Under the temp dir, never a system path: a CI runner may really have /var/log/nginx.
    nginxAccessLogPaths: [path.join(dir, 'absent-access.log')],
    trafficCheckIntervalMs: 1000,
    trafficWindowMs: 60_000,
    trafficBaselineWindowMs: 600_000,
    trafficSpikeAbsoluteThreshold: 3,
    trafficSpikeMultiplier: 3,
    errorRateMinCount: 3,
    errorRateThresholdRatio: 0.5,
    internalOnlyPathPrefixes: ['/api/v1/internal/'],
    tlsCertPath: path.join(dir, 'absent.crt'),
    tlsExpiryWarningDays: 14,
    tlsCheckIntervalMs: 1000,
    ...overrides,
  };
}

describe('nginx watcher heartbeat', () => {
  let dir: string;
  beforeEach(async () => {
    resetWatcherHeartbeatRegistry();
    dir = await mkdtemp(path.join(tmpdir(), 'nginx-watcher-hb-'));
  });
  afterEach(async () => {
    resetWatcherHeartbeatRegistry();
    await rm(dir, { recursive: true, force: true });
  });

  const nginxRow = () => getWatcherSnapshot().find((r) => r.name === 'nginx');
  const noTailer = (): FileTailer => ({ readNewLines: async () => [] });

  it('reports active when the log, config and certificate are readable', async () => {
    const files = ['access.log', 'nginx.conf', 'locations.conf', 'claw.crt'];
    for (const f of files) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      await writeFile(path.join(dir, f), 'x');
    }
    await runTrafficCheckOnce({
      config: baseConfig(dir, {
        nginxAccessLogPaths: [path.join(dir, 'access.log')],
        tlsCertPath: path.join(dir, 'claw.crt'),
      }),
      createTailer: noTailer,
    });
    expect(nginxRow()).toMatchObject({ state: 'active', reason: null });
    expect(nginxRow()?.lastHeartbeatAt).not.toBeNull();
  });

  it('reports idle with the missing input when the access log is not readable', async () => {
    await runTrafficCheckOnce({ config: baseConfig(dir), createTailer: noTailer });
    expect(nginxRow()).toMatchObject({ state: 'idle', reason: 'input-missing:access-log' });
  });

  it('reports idle source-not-configured when no access log is configured', async () => {
    await runTlsCheckOnce({
      config: baseConfig(dir, { nginxAccessLogPaths: [] }),
      readCertFile: async () => {
        throw new Error('missing');
      },
    });
    expect(nginxRow()).toMatchObject({ state: 'idle', reason: 'source-not-configured' });
  });
});

describe('nginx watcher', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'nginx-watcher-index-'));
  });

  afterEach(async () => {
    stop();
    vi.restoreAllMocks();
    await rm(dir, { recursive: true, force: true });
  });

  describe('runConfigDriftCheckOnce', () => {
    async function writeBoth(
      committed: Record<string, string>,
      running: Record<string, string>,
    ): Promise<Partial<NginxWatcherConfig>> {
      const runningDir = path.join(dir, 'running');
      // `runningDir` is under this test's own `mkdtemp` fixture directory.
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      await mkdir(runningDir, { recursive: true });
      for (const [name, content] of Object.entries(committed)) {
        // eslint-disable-next-line security/detect-non-literal-fs-filename
        await writeFile(path.join(dir, name), content);
      }
      for (const [name, content] of Object.entries(running)) {
        // eslint-disable-next-line security/detect-non-literal-fs-filename
        await writeFile(path.join(runningDir, name), content);
      }
      return {
        runningNginxConfPath: path.join(runningDir, 'nginx.conf'),
        runningLocationsConfPath: path.join(runningDir, 'locations.conf'),
      };
    }

    it('emits a config-drift finding when both sides are files and they differ', async () => {
      const overrides = await writeBoth(
        { 'nginx.conf': 'nginx.conf content', 'locations.conf': 'locations.conf content v2' },
        { 'nginx.conf': 'nginx.conf content', 'locations.conf': 'locations.conf content v1' },
      );
      const emitSpy = vi.spyOn(eventBus, 'emitWatchdogEvent');
      await runConfigDriftCheckOnce({ config: baseConfig(dir, overrides) });

      const events = emitSpy.mock.calls.map(([event]) => event);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({
        domain: 'nginx',
        severity: 'suspicious',
        source: 'locations.conf',
      });
      expect(events[0]?.rawEvidence).toMatchObject({ kind: 'config-drift' });
    });

    it('emits nothing when every watched file matches', async () => {
      const overrides = await writeBoth(
        { 'nginx.conf': 'same', 'locations.conf': 'same' },
        { 'nginx.conf': 'same', 'locations.conf': 'same' },
      );
      const emitSpy = vi.spyOn(eventBus, 'emitWatchdogEvent');
      await runConfigDriftCheckOnce({ config: baseConfig(dir, overrides) });
      expect(emitSpy).not.toHaveBeenCalled();
    });

    it('reports idle and emits nothing when no running-side source is configured', async () => {
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      await writeFile(path.join(dir, 'nginx.conf'), 'a');
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      await writeFile(path.join(dir, 'locations.conf'), 'b');
      const setStatus = vi.fn();
      const emitSpy = vi.spyOn(eventBus, 'emitWatchdogEvent');
      await runConfigDriftCheckOnce({ config: baseConfig(dir), statusSink: { setStatus } });
      await runConfigDriftCheckOnce({ config: baseConfig(dir), statusSink: { setStatus } });
      expect(emitSpy).not.toHaveBeenCalled();
      expect(setStatus).toHaveBeenCalledWith('nginx.config-drift', {
        state: 'idle',
        reason: 'running-config-source-not-configured',
        message: expect.any(String),
      });
    });

    it('does not repeat an unchanged unavailable-source finding, then re-emits after 6 h', async () => {
      // Committed files do not exist; running side is configured so the check runs.
      const overrides = await writeBoth({}, { 'nginx.conf': 'x', 'locations.conf': 'y' });
      const emitSpy = vi.spyOn(eventBus, 'emitWatchdogEvent');
      let now = 1_000_000;
      const options = { config: baseConfig(dir, overrides), now: () => now };
      await runConfigDriftCheckOnce(options);
      const first = emitSpy.mock.calls.length;
      expect(first).toBe(2);
      now += 60_000;
      await runConfigDriftCheckOnce(options);
      expect(emitSpy.mock.calls.length).toBe(first);
      now += 6 * 60 * 60 * 1000;
      await runConfigDriftCheckOnce(options);
      expect(emitSpy.mock.calls.length).toBe(first * 2);
    });

    it('announces a persisting drift once as suspicious and once on escalation', async () => {
      const overrides = await writeBoth(
        { 'nginx.conf': 'same', 'locations.conf': 'new' },
        { 'nginx.conf': 'same', 'locations.conf': 'old' },
      );
      const emitSpy = vi.spyOn(eventBus, 'emitWatchdogEvent');
      const options = { config: baseConfig(dir, overrides) };
      for (let i = 0; i < 4; i += 1) {
        await runConfigDriftCheckOnce(options);
      }
      const severities = emitSpy.mock.calls.map(([event]) => event.severity);
      expect(severities).toEqual(['suspicious', 'confirmed-threat']);
    });
  });

  describe('runTrafficCheckOnce', () => {
    it('parses new access-log lines and emits an internal-path-leak finding', async () => {
      const line =
        '203.0.113.7 - - [05/Dec/2026:10:00:00 +0000] "GET /api/v1/internal/jobs HTTP/1.1" 200 10 "-" "curl/8"';
      const tailer: FileTailer = { readNewLines: vi.fn(async () => [line]) };

      const emitSpy = vi.spyOn(eventBus, 'emitWatchdogEvent');
      await runTrafficCheckOnce({ config: baseConfig(dir), createTailer: () => tailer });

      const leakEvent = emitSpy.mock.calls
        .map(([event]) => event)
        .find((event) => event.rawEvidence['kind'] === 'internal-path-leak');
      expect(leakEvent).toMatchObject({
        domain: 'nginx',
        severity: 'confirmed-threat',
        source: '203.0.113.7',
      });
    });

    it('ignores a blank line and a line that does not match the access-log format', async () => {
      const tailer: FileTailer = { readNewLines: vi.fn(async () => ['', 'not an nginx log line']) };
      const emitSpy = vi.spyOn(eventBus, 'emitWatchdogEvent');
      await runTrafficCheckOnce({ config: baseConfig(dir), createTailer: () => tailer });
      expect(emitSpy).not.toHaveBeenCalled();
    });
  });

  describe('runTlsCheckOnce', () => {
    it('emits one suspicious monitoring-gap event for an unreadable certificate, not one per check', async () => {
      const emitSpy = vi.spyOn(eventBus, 'emitWatchdogEvent');
      const options = {
        config: baseConfig(dir),
        readCertFile: async (): Promise<string> => {
          throw new Error('ENOENT');
        },
      };
      await runTlsCheckOnce(options);
      await runTlsCheckOnce(options);

      const events = emitSpy.mock.calls.map(([event]) => event);
      expect(events).toHaveLength(1);
      expect(events[0]).toMatchObject({ domain: 'nginx', severity: 'suspicious' });
      expect(events[0]?.rawEvidence).toMatchObject({ kind: 'monitoring-gap' });
    });
  });

  describe('start/stop', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it('runs the traffic and TLS checks on their own intervals, and stop() cancels further checks', async () => {
      const tailer: FileTailer = { readNewLines: vi.fn(async () => []) };
      const readCertFile = vi.fn(async () => {
        throw new Error('ENOENT');
      });
      vi.spyOn(eventBus, 'emitWatchdogEvent').mockImplementation(() => {});

      start({
        config: baseConfig(dir, { trafficCheckIntervalMs: 1000, tlsCheckIntervalMs: 2000 }),
        createTailer: () => tailer,
        readCertFile,
      });

      // The initial TLS check runs synchronously at start(), before any timer fires.
      await vi.advanceTimersByTimeAsync(0);
      expect(readCertFile.mock.calls.length).toBeGreaterThanOrEqual(1);

      const callsBeforeStop = readCertFile.mock.calls.length;
      await vi.advanceTimersByTimeAsync(2000);
      expect(readCertFile.mock.calls.length).toBeGreaterThan(callsBeforeStop);

      stop();
      const callsAfterStop = readCertFile.mock.calls.length;
      await vi.advanceTimersByTimeAsync(10_000);
      expect(readCertFile.mock.calls.length).toBe(callsAfterStop);
    });

    it('is a no-op to call start() twice — only one set of timers runs', async () => {
      const tailer: FileTailer = { readNewLines: vi.fn(async () => []) };
      const readCertFile = vi.fn(async () => {
        throw new Error('ENOENT');
      });
      vi.spyOn(eventBus, 'emitWatchdogEvent').mockImplementation(() => {});

      const config = baseConfig(dir, { trafficCheckIntervalMs: 1000, tlsCheckIntervalMs: 1000 });
      start({ config, createTailer: () => tailer, readCertFile });
      start({ config, createTailer: () => tailer, readCertFile }); // must not add a second timer

      await vi.advanceTimersByTimeAsync(0);
      const callsAfterStart = readCertFile.mock.calls.length;

      await vi.advanceTimersByTimeAsync(1000);
      // One interval firing once: exactly one more call, not two (which a phantom second timer would cause).
      expect(readCertFile.mock.calls.length).toBe(callsAfterStart + 1);
    });
  });
});
