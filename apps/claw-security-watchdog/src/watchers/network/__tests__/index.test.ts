import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WatchdogEvent } from '../../../shared/event-bus';
import { runNetworkCheckOnce, start, stop } from '../index';
import type { CommandRunner } from '../types';

const PORT_OUTPUT = (extraPort?: number): string =>
  [
    'State Recv-Q Send-Q Local Address:Port Peer Address:Port',
    'LISTEN 0 128 0.0.0.0:22 0.0.0.0:*',
    'LISTEN 0 128 0.0.0.0:80 0.0.0.0:*',
    'LISTEN 0 128 0.0.0.0:443 0.0.0.0:*',
    ...(extraPort ? [`LISTEN 0 128 0.0.0.0:${extraPort} 0.0.0.0:*`] : []),
  ].join('\n');

const F2B_STATUS = ['Status', '`- Jail list:\tclaw-nginx-scan'].join('\n');

const f2bJailStatus = (totalBanned: number): string =>
  [
    'Status for the jail: claw-nginx-scan',
    '|- Filter',
    '|  |- Currently failed:\t0',
    '|  |- Total failed:\t0',
    '`- Actions',
    '   |- Currently banned:\t0',
    `   |- Total banned:\t${totalBanned}`,
    '   `- Banned IP list:\t',
  ].join('\n');

const EMPTY_SS = 'State Recv-Q Send-Q Local Address:Port Peer Address:Port';

function makeRunner(options: { extraPort?: number; totalBanned: number }): CommandRunner {
  return vi.fn(async (command: string, args: readonly string[]) => {
    if (command === 'ss' && args[0] === '-ltn') {
      return { stdout: PORT_OUTPUT(options.extraPort), stderr: '', exitCode: 0 };
    }
    if (command === 'fail2ban-client' && args.length === 1) {
      return { stdout: F2B_STATUS, stderr: '', exitCode: 0 };
    }
    if (command === 'fail2ban-client') {
      return { stdout: f2bJailStatus(options.totalBanned), stderr: '', exitCode: 0 };
    }
    if (command === 'docker') {
      return { stdout: EMPTY_SS, stderr: '', exitCode: 0 };
    }
    throw new Error(`unexpected command: ${command} ${args.join(' ')}`);
  });
}

describe('runNetworkCheckOnce', () => {
  afterEach(() => {
    stop();
  });

  it('publishes a suspicious event for a port outside the allow-list', async () => {
    const publish = vi.fn<(event: WatchdogEvent) => void>();
    await runNetworkCheckOnce({ run: makeRunner({ extraPort: 3000, totalBanned: 0 }), publish });

    const portEvent = publish.mock.calls
      .map(([event]) => event)
      .find((event) => event.source.endsWith('/port-scanner'));
    expect(portEvent).toMatchObject({ domain: 'network', severity: 'suspicious' });
    expect(portEvent?.summary).toContain('3000');
    expect(portEvent?.rawEvidence).toEqual({ port: 3000 });
    expect(typeof portEvent?.detectedAt).toBe('string');
  });

  it('publishes nothing for ports when every open port is expected', async () => {
    const publish = vi.fn<(event: WatchdogEvent) => void>();
    await runNetworkCheckOnce({ run: makeRunner({ totalBanned: 0 }), publish });
    expect(publish.mock.calls.some(([event]) => event.source.endsWith('/port-scanner'))).toBe(
      false,
    );
  });

  it('publishes a confirmed-threat ban-spike event once the delta across checks clears the threshold', async () => {
    const publish = vi.fn<(event: WatchdogEvent) => void>();
    await runNetworkCheckOnce({
      run: makeRunner({ totalBanned: 5 }),
      publish,
      config: { banSpikeThreshold: 10 },
    });
    publish.mockClear();
    await runNetworkCheckOnce({
      run: makeRunner({ totalBanned: 20 }),
      publish,
      config: { banSpikeThreshold: 10 },
    });

    const spikeEvent = publish.mock.calls
      .map(([event]) => event)
      .find((event) => event.source.endsWith('/fail2ban'));
    expect(spikeEvent).toMatchObject({ domain: 'network', severity: 'confirmed-threat' });
    expect(spikeEvent?.rawEvidence).toEqual({ totalDelta: 15, byJail: { 'claw-nginx-scan': 15 } });
  });

  it('publishes a suspicious outbound-anomaly event for a connection from an internal-only container', async () => {
    const run: CommandRunner = vi.fn(async (command: string, args: readonly string[]) => {
      if (command === 'ss') return { stdout: PORT_OUTPUT(), stderr: '', exitCode: 0 };
      if (command === 'fail2ban-client' && args.length === 1)
        return { stdout: F2B_STATUS, stderr: '', exitCode: 0 };
      if (command === 'fail2ban-client')
        return { stdout: f2bJailStatus(0), stderr: '', exitCode: 0 };
      if (command === 'docker' && args[1] === 'claw-memory-service') {
        return {
          stdout: [
            'State Recv-Q Send-Q Local Address:Port Peer Address:Port',
            'ESTAB 0 0 172.19.0.5:1 93.184.216.34:443',
          ].join('\n'),
          stderr: '',
          exitCode: 0,
        };
      }
      return { stdout: EMPTY_SS, stderr: '', exitCode: 0 };
    });

    const publish = vi.fn<(event: WatchdogEvent) => void>();
    await runNetworkCheckOnce({
      run,
      publish,
      config: { monitoredContainers: ['claw-memory-service'] },
    });

    const outboundEvent = publish.mock.calls
      .map(([event]) => event)
      .find((event) => event.source.endsWith('/outbound-monitor'));
    expect(outboundEvent).toMatchObject({ domain: 'network', severity: 'suspicious' });
    expect(outboundEvent?.summary).toContain('claw-memory-service');
    expect(outboundEvent?.rawEvidence).toEqual({
      containerName: 'claw-memory-service',
      remoteAddress: '93.184.216.34',
      remotePort: 443,
      protocol: 'tcp',
    });
  });
});

describe('start/stop', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    stop();
    vi.useRealTimers();
  });

  it('runs a check on every interval and stop() cancels further checks', async () => {
    const run = makeRunner({ totalBanned: 0 });
    const publish = vi.fn<(event: WatchdogEvent) => void>();

    start({ config: { intervalMs: 1000 }, run, publish });
    await vi.advanceTimersByTimeAsync(1000);
    expect(run).toHaveBeenCalled();

    const callsBeforeStop = (run as unknown as { mock: { calls: unknown[][] } }).mock.calls.length;
    stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect((run as unknown as { mock: { calls: unknown[][] } }).mock.calls.length).toBe(
      callsBeforeStop,
    );
  });

  it('calling start() twice restarts rather than stacking a second interval', async () => {
    const run = makeRunner({ totalBanned: 0 });
    const publish = vi.fn<(event: WatchdogEvent) => void>();

    start({ config: { intervalMs: 1000 }, run, publish });
    start({ config: { intervalMs: 1000 }, run, publish }); // must stop() the first run, not add a second timer
    await vi.advanceTimersByTimeAsync(1000);

    // One check cycle: 1 `ss` call + 1 `fail2ban-client status` + 1 per-jail status (one jail in
    // F2B_STATUS) + 1 `docker exec` per default monitored container (8) = 11. A phantom second
    // interval would double this.
    expect((run as unknown as { mock: { calls: unknown[][] } }).mock.calls.length).toBe(11);
  });
});
