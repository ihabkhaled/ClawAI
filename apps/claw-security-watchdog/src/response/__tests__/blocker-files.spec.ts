/* eslint-disable security/detect-non-literal-fs-filename -- temp directories and files of this repository. */
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { readBlockerStatus, writeBlockRequests } from '../blocker-files';
import { BLOCK_DURATION_MS, MAX_ACTIVE_BLOCKS, MAX_BLOCKS_PER_HOUR } from '../response.constants';
import type { BlockRecord } from '../response.types';

const NOW = new Date('2026-12-11T12:00:00Z');
const directory = (): Promise<string> => mkdtemp(path.join(tmpdir(), 'watchdog-blocks-'));

const record: BlockRecord = {
  id: 'one',
  address: '11.22.33.44',
  status: 'active',
  kind: 'attack-served',
  reason: 'secret reason that stays inside',
  eventId: 'e1',
  requests: 1,
  createdAt: NOW,
  expiresAt: new Date(NOW.getTime() + BLOCK_DURATION_MS),
  endedAt: null,
  endedByUserId: null,
  skipReason: null,
};

describe('block request file', () => {
  it('holds only the address and its expiry', async () => {
    const dir = await directory();
    await writeBlockRequests(dir, [record], NOW);
    expect(JSON.parse(await readFile(path.join(dir, 'requests.json'), 'utf8'))).toEqual({
      version: 1,
      generatedAt: NOW.toISOString(),
      blocks: [{ address: '11.22.33.44', expiresAt: '2026-12-12T12:00:00.000Z' }],
    });
  });

  it('uses the same limits as the host helper', async () => {
    const helper = await readFile(
      path.resolve(__dirname, '../../../../../infra/host/claw-watchdog-blocker.py'),
      'utf8',
    );
    expect(helper).toContain(`MAX_ENTRIES = ${MAX_ACTIVE_BLOCKS}`);
    expect(helper).toContain(`MAX_NEW_BANS_PER_HOUR = ${MAX_BLOCKS_PER_HOUR}`);
    expect(helper).toContain('BLOCK_SECONDS = 24 * 60 * 60');
    expect(BLOCK_DURATION_MS).toBe(24 * 60 * 60 * 1000);
  });
});

describe('readBlockerStatus', () => {
  const report = async (body: unknown): Promise<string> => {
    const dir = await directory();
    await writeFile(path.join(dir, 'blocker.json'), JSON.stringify(body));
    return dir;
  };
  const healthy = {
    collectedAt: '2026-12-11T11:59:55Z',
    jailAvailable: true,
    applied: ['11.22.33.44'],
    refused: [{ address: '11.9.9.9', reason: 'fail2ban-ignored' }],
    ownAddresses: ['11.0.0.1'],
    errors: [],
  };

  it('reads a fresh report', async () => {
    const status = await readBlockerStatus(await report(healthy), NOW);
    expect(status.state).toBe('ok');
    expect(status.applied).toEqual(['11.22.33.44']);
    expect(status.refused).toHaveLength(1);
    expect(status.ownAddresses).toEqual(['11.0.0.1']);
  });

  it.each([
    ['stale', { ...healthy, collectedAt: '2026-12-11T11:00:00Z' }],
    ['stale', { ...healthy, collectedAt: undefined }],
    ['jail-missing', { ...healthy, jailAvailable: false }],
    ['failing', { ...healthy, errors: ['fail2ban-client timed out'] }],
  ])('reports %s', async (state, body) => {
    expect((await readBlockerStatus(await report(body), NOW)).state).toBe(state);
  });

  it('is missing, never fine, when there is no report', async () => {
    expect((await readBlockerStatus(await directory(), NOW)).state).toBe('missing');
  });
});
