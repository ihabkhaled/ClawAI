import { describe, expect, it, vi } from 'vitest';

import {
  getPubliclyListeningPorts,
  parseListeningSockets,
  scanListeningPorts,
} from '../port-scanner';
import type { CommandRunner } from '../types';

const SS_OUTPUT = [
  'State    Recv-Q Send-Q  Local Address:Port    Peer Address:Port',
  'LISTEN   0      128     0.0.0.0:22            0.0.0.0:*',
  'LISTEN   0      511     0.0.0.0:80            0.0.0.0:*',
  'LISTEN   0      511     127.0.0.1:5458        0.0.0.0:*',
  'LISTEN   0      128     [::]:443              [::]:*',
  'LISTEN   0      128     [::1]:9000            [::]:*',
].join('\n');

describe('parseListeningSockets', () => {
  it('extracts every LISTEN socket, skipping the header row', () => {
    expect(parseListeningSockets(SS_OUTPUT)).toEqual([
      { address: '0.0.0.0', port: 22 },
      { address: '0.0.0.0', port: 80 },
      { address: '127.0.0.1', port: 5458 },
      { address: '::', port: 443 },
      { address: '::1', port: 9000 },
    ]);
  });

  it('returns an empty list when there is nothing listening', () => {
    expect(
      parseListeningSockets('State Recv-Q Send-Q Local Address:Port Peer Address:Port'),
    ).toEqual([]);
  });
});

describe('getPubliclyListeningPorts', () => {
  it('keeps wildcard-bound ports and drops loopback-only ports', () => {
    const sockets = parseListeningSockets(SS_OUTPUT);
    expect(getPubliclyListeningPorts(sockets)).toEqual([22, 80, 443]);
  });
});

describe('scanListeningPorts', () => {
  it('shells out through the injected runner only, never a real process', async () => {
    const run: CommandRunner = vi.fn(async () => ({ stdout: SS_OUTPUT, stderr: '', exitCode: 0 }));
    const ports = await scanListeningPorts(run);
    expect(run).toHaveBeenCalledWith('ss', ['-ltn']);
    expect(ports).toEqual([22, 80, 443]);
  });

  it('returns an empty list when ss fails', async () => {
    const run: CommandRunner = vi.fn(async () => ({
      stdout: '',
      stderr: 'not found',
      exitCode: 127,
    }));
    expect(await scanListeningPorts(run)).toEqual([]);
  });
});
