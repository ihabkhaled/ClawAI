import { describe, expect, it, vi } from 'vitest';

import { getAllJailStatuses, parseJailList, parseJailStatus } from '../fail2ban-client';
import type { CommandRunner } from '../types';

const STATUS_OUTPUT = [
  'Status',
  '|- Number of jail:\t2',
  '`- Jail list:\tclaw-nginx-scan, claw-nginx-flood',
].join('\n');

const jailStatusOutput = (jail: string, totalBanned: number, bannedIPs: string[]): string =>
  [
    `Status for the jail: ${jail}`,
    '|- Filter',
    '|  |- Currently failed:\t0',
    '|  |- Total failed:\t12',
    '|  `- File list:\t/var/log/claw-nginx/access.log',
    '`- Actions',
    `   |- Currently banned:\t${bannedIPs.length}`,
    `   |- Total banned:\t${totalBanned}`,
    `   \`- Banned IP list:\t${bannedIPs.join(' ')}`,
  ].join('\n');

describe('parseJailList', () => {
  it('reads the comma-separated jail list', () => {
    expect(parseJailList(STATUS_OUTPUT)).toEqual(['claw-nginx-scan', 'claw-nginx-flood']);
  });

  it('returns an empty list when the line is missing', () => {
    expect(parseJailList('garbage output')).toEqual([]);
  });
});

describe('parseJailStatus', () => {
  it('extracts counts and the banned-IP list', () => {
    const output = jailStatusOutput('claw-nginx-scan', 9, ['203.0.113.7', '203.0.113.9']);
    expect(parseJailStatus('claw-nginx-scan', output)).toEqual({
      jail: 'claw-nginx-scan',
      currentlyFailed: 0,
      totalFailed: 12,
      currentlyBanned: 2,
      totalBanned: 9,
      bannedIPs: ['203.0.113.7', '203.0.113.9'],
    });
  });

  it('defaults every missing field to zero/empty', () => {
    expect(parseJailStatus('recidive', 'Status for the jail: recidive')).toEqual({
      jail: 'recidive',
      currentlyFailed: 0,
      totalFailed: 0,
      currentlyBanned: 0,
      totalBanned: 0,
      bannedIPs: [],
    });
  });
});

describe('getAllJailStatuses', () => {
  it('fetches the jail list then each jail status, all through the injected runner', async () => {
    const run: CommandRunner = vi.fn(async (command: string, args: readonly string[]) => {
      expect(command).toBe('fail2ban-client');
      if (args.length === 1 && args[0] === 'status') {
        return { stdout: STATUS_OUTPUT, stderr: '', exitCode: 0 };
      }
      const jail = args[1] ?? '';
      return { stdout: jailStatusOutput(jail, 3, ['203.0.113.1']), stderr: '', exitCode: 0 };
    });

    const statuses = await getAllJailStatuses(run);
    expect(run).toHaveBeenCalledWith('fail2ban-client', ['status']);
    expect(run).toHaveBeenCalledWith('fail2ban-client', ['status', 'claw-nginx-scan']);
    expect(run).toHaveBeenCalledWith('fail2ban-client', ['status', 'claw-nginx-flood']);
    expect(statuses.map((status) => status.jail)).toEqual(['claw-nginx-scan', 'claw-nginx-flood']);
    expect(statuses.every((status) => status.totalBanned === 3)).toBe(true);
  });

  it('returns an empty list when fail2ban-client is unavailable', async () => {
    const run: CommandRunner = vi.fn(async () => ({
      stdout: '',
      stderr: 'command not found',
      exitCode: 127,
    }));
    expect(await getAllJailStatuses(run)).toEqual([]);
  });

  it('skips a jail whose own status call fails, but keeps the rest', async () => {
    const run: CommandRunner = vi.fn(async (_command: string, args: readonly string[]) => {
      if (args.length === 1) {
        return { stdout: STATUS_OUTPUT, stderr: '', exitCode: 0 };
      }
      if (args[1] === 'claw-nginx-flood') {
        return { stdout: '', stderr: 'no such jail', exitCode: 255 };
      }
      return { stdout: jailStatusOutput('claw-nginx-scan', 1, []), stderr: '', exitCode: 0 };
    });

    const statuses = await getAllJailStatuses(run);
    expect(statuses.map((status) => status.jail)).toEqual(['claw-nginx-scan']);
  });
});
