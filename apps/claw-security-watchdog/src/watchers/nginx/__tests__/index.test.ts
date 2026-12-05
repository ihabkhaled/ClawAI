import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as eventBus from '../../../shared/event-bus';
import type { NginxWatcherConfig } from '../config';
import {
  runConfigDriftCheckOnce,
  runTlsCheckOnce,
  runTrafficCheckOnce,
  start,
  stop,
} from '../index';
import type { FileTailer } from '../log-tail-reader';
import type { CommandResult, CommandRunner } from '../types';

function baseConfig(dir: string, overrides: Partial<NginxWatcherConfig> = {}): NginxWatcherConfig {
  return {
    nginxContainerName: 'claw-nginx',
    runningNginxConfPath: '/etc/nginx/nginx.conf',
    runningLocationsConfPath: '/etc/nginx/claw/locations.conf',
    committedNginxConfPath: path.join(dir, 'nginx.conf'),
    committedLocationsConfPath: path.join(dir, 'locations.conf'),
    configDriftDebounceMs: 10,
    configDriftConfirmAfterChecks: 2,
    nginxAccessLogPaths: ['/var/log/nginx/access.log'],
    trafficCheckIntervalMs: 1000,
    trafficWindowMs: 60_000,
    trafficBaselineWindowMs: 600_000,
    trafficSpikeAbsoluteThreshold: 3,
    trafficSpikeMultiplier: 3,
    errorRateMinCount: 3,
    errorRateThresholdRatio: 0.5,
    internalOnlyPathPrefixes: ['/api/v1/internal/'],
    tlsCertPath: '/etc/nginx/certs/claw.crt',
    tlsExpiryWarningDays: 14,
    tlsCheckIntervalMs: 1000,
    ...overrides,
  };
}

function makeRunner(stdoutByPath: Record<string, string>): CommandRunner {
  return vi.fn(async (command: string, args: readonly string[]): Promise<CommandResult> => {
    expect(command).toBe('docker');
    const pathArg = args[args.length - 1] ?? '';
    const stdout = stdoutByPath[pathArg];
    if (stdout === undefined) {
      return { stdout: '', stderr: 'no such file', exitCode: 1 };
    }
    return { stdout, stderr: '', exitCode: 0 };
  });
}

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
    it('emits a config-drift finding when the running container disagrees with the committed copy', async () => {
      // Both paths are this test's own `mkdtemp` fixture directory, never user/network input.
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      await writeFile(path.join(dir, 'nginx.conf'), 'nginx.conf content');
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      await writeFile(path.join(dir, 'locations.conf'), 'locations.conf content v2');

      const run = makeRunner({
        '/etc/nginx/nginx.conf': 'nginx.conf content',
        '/etc/nginx/claw/locations.conf': 'locations.conf content v1 (stale)',
      });

      const emitSpy = vi.spyOn(eventBus, 'emitWatchdogEvent');
      await runConfigDriftCheckOnce({ config: baseConfig(dir), run });

      const driftEvent = emitSpy.mock.calls
        .map(([event]) => event)
        .find((event) => event.source === 'locations.conf');
      expect(driftEvent).toMatchObject({ domain: 'nginx', severity: 'suspicious' });
      expect(driftEvent?.rawEvidence).toMatchObject({ kind: 'config-drift' });
      expect(typeof driftEvent?.detectedAt).toBe('string');
    });

    it('emits nothing when every watched file matches', async () => {
      // Both paths are this test's own `mkdtemp` fixture directory, never user/network input.
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      await writeFile(path.join(dir, 'nginx.conf'), 'same');
      // eslint-disable-next-line security/detect-non-literal-fs-filename
      await writeFile(path.join(dir, 'locations.conf'), 'same');
      const run = makeRunner({
        '/etc/nginx/nginx.conf': 'same',
        '/etc/nginx/claw/locations.conf': 'same',
      });

      const emitSpy = vi.spyOn(eventBus, 'emitWatchdogEvent');
      await runConfigDriftCheckOnce({ config: baseConfig(dir), run });
      expect(emitSpy).not.toHaveBeenCalled();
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
    it('emits a confirmed-threat finding when the certificate file cannot be read', async () => {
      const emitSpy = vi.spyOn(eventBus, 'emitWatchdogEvent');
      await runTlsCheckOnce({
        config: baseConfig(dir),
        readCertFile: async () => {
          throw new Error('ENOENT');
        },
      });

      const tlsEvent = emitSpy.mock.calls
        .map(([event]) => event)
        .find((event) => event.rawEvidence['kind'] === 'tls-cert-missing');
      expect(tlsEvent).toMatchObject({ domain: 'nginx', severity: 'confirmed-threat' });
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
      const run: CommandRunner = vi.fn(async () => ({
        stdout: '',
        stderr: 'no such container',
        exitCode: 1,
      }));
      vi.spyOn(eventBus, 'emitWatchdogEvent').mockImplementation(() => {});

      start({
        config: baseConfig(dir, { trafficCheckIntervalMs: 1000, tlsCheckIntervalMs: 2000 }),
        createTailer: () => tailer,
        readCertFile,
        run,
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
      const run: CommandRunner = vi.fn(async () => ({
        stdout: '',
        stderr: 'no such container',
        exitCode: 1,
      }));
      vi.spyOn(eventBus, 'emitWatchdogEvent').mockImplementation(() => {});

      const config = baseConfig(dir, { trafficCheckIntervalMs: 1000, tlsCheckIntervalMs: 1000 });
      start({ config, createTailer: () => tailer, readCertFile, run });
      start({ config, createTailer: () => tailer, readCertFile, run }); // must not add a second timer

      await vi.advanceTimersByTimeAsync(0);
      const callsAfterStart = readCertFile.mock.calls.length;

      await vi.advanceTimersByTimeAsync(1000);
      // One interval firing once: exactly one more call, not two (which a phantom second timer would cause).
      expect(readCertFile.mock.calls.length).toBe(callsAfterStart + 1);
    });
  });
});
