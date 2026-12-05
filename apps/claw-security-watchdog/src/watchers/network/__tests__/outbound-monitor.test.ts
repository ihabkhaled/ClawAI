import { describe, expect, it, vi } from 'vitest';

import { listContainerOutboundConnections, parseEstablishedConnections } from '../outbound-monitor';
import type { CommandRunner } from '../types';

const ESTAB_OUTPUT = [
  'State    Recv-Q Send-Q  Local Address:Port     Peer Address:Port',
  'ESTAB    0      0       172.19.0.5:54321       93.184.216.34:443',
  'ESTAB    0      0       172.19.0.5:54322       172.19.0.9:5432',
  'ESTAB    0      0       172.19.0.5:54323       10.0.0.4:4001',
  'ESTAB    0      0       172.19.0.5:54324       192.168.1.9:22',
  'ESTAB    0      0       172.19.0.5:54325       [2606:4700::1]:443',
].join('\n');

describe('parseEstablishedConnections', () => {
  it('keeps only connections to real (non-private) internet addresses', () => {
    expect(parseEstablishedConnections('claw-memory-service', ESTAB_OUTPUT)).toEqual([
      {
        containerName: 'claw-memory-service',
        remoteAddress: '93.184.216.34',
        remotePort: 443,
        protocol: 'tcp',
      },
      {
        containerName: 'claw-memory-service',
        remoteAddress: '2606:4700::1',
        remotePort: 443,
        protocol: 'tcp',
      },
    ]);
  });

  it('returns an empty list when every peer is private', () => {
    const output = [
      'State Recv-Q Send-Q Local Address:Port Peer Address:Port',
      'ESTAB 0 0 172.19.0.5:1 172.19.0.9:2',
    ].join('\n');
    expect(parseEstablishedConnections('claw-memory-service', output)).toEqual([]);
  });
});

describe('listContainerOutboundConnections', () => {
  it('queries each container through the injected runner and merges the results', async () => {
    const run: CommandRunner = vi.fn(async (command: string, args: readonly string[]) => {
      expect(command).toBe('docker');
      const container = args[1];
      if (container === 'claw-connector-service') {
        return { stdout: ESTAB_OUTPUT, stderr: '', exitCode: 0 };
      }
      return {
        stdout: 'State Recv-Q Send-Q Local Address:Port Peer Address:Port',
        stderr: '',
        exitCode: 0,
      };
    });

    const connections = await listContainerOutboundConnections(run, [
      'claw-connector-service',
      'claw-memory-service',
    ]);
    expect(run).toHaveBeenCalledWith('docker', ['exec', 'claw-connector-service', 'ss', '-tn']);
    expect(run).toHaveBeenCalledWith('docker', ['exec', 'claw-memory-service', 'ss', '-tn']);
    expect(connections).toHaveLength(2);
    expect(
      connections.every((connection) => connection.containerName === 'claw-connector-service'),
    ).toBe(true);
  });

  it('skips a container whose exec fails, with no real docker/shell call', async () => {
    const run: CommandRunner = vi.fn(async () => ({
      stdout: '',
      stderr: 'no such container',
      exitCode: 1,
    }));
    expect(await listContainerOutboundConnections(run, ['gone'])).toEqual([]);
  });
});
