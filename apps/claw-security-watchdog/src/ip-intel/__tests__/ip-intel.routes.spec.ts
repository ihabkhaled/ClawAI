/* eslint-disable security/detect-non-literal-fs-filename -- temp files made by this test */
import { mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import type { IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { UserRole } from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  TEST_JWT_SECRET,
  signTestAccessToken,
} from '../../alerting/http/__tests__/support/sign-test-token';
import { routeIpIntel, type IpIntelDeps } from '../ip-intel.routes';
import type { AddressActivity, AddressProfile } from '../ip-intel.types';

const NO_ACTIVITY: AddressActivity = {
  firstSeenAt: null,
  lastSeenAt: null,
  events: 0,
  alertsByKind: [],
  outcomes: [],
  bans: [],
  recent: [],
};

const admin = `Bearer ${signTestAccessToken({ role: UserRole.ADMIN })}`;

describe('GET /addresses/:ip', () => {
  let directory: string;
  let databaseFile: string;
  let activity: AddressActivity;
  const addressActivity = vi.fn(async () => activity);
  const deps = (over: Partial<IpIntelDeps> = {}): IpIntelDeps => ({
    reader: { addressActivity },
    sessions: async () => ({ revoked: false, passwordChangeSatisfied: false }),
    files: () => ({ databaseFile, torExitFile: join(directory, 'tor.txt') }),
    ...over,
  });
  const call = (
    path: string,
    authorization: string | undefined = admin,
    over: Partial<IpIntelDeps> = {},
    method = 'GET',
  ): ReturnType<typeof routeIpIntel> =>
    routeIpIntel(
      { method, headers: { authorization } } as IncomingMessage,
      new URL(`http://watchdog.internal/api/admin/watchdog/${path}`),
      deps(over),
    );
  const profile = async (path: string): Promise<AddressProfile> =>
    (await call(path))?.body as AddressProfile;

  beforeEach(async () => {
    process.env['JWT_SECRET'] = TEST_JWT_SECRET;
    directory = await mkdtemp(join(tmpdir(), 'ip-intel-'));
    databaseFile = join(directory, 'ip.tsv');
    activity = NO_ACTIVITY;
    addressActivity.mockClear();
  });
  afterEach(async () => {
    delete process.env['JWT_SECRET'];
    await rm(directory, { recursive: true, force: true });
  });

  it('ignores other paths and methods', async () => {
    expect(await call('alerts')).toBeNull();
    expect(await call('addresses')).toBeNull();
    expect(await call('addresses/192.0.2.1/more')).toBeNull();
    expect(await call('addresses/192.0.2.1', admin, {}, 'POST')).toBeNull();
  });

  it('refuses everyone but a live admin, before reading anything', async () => {
    const user = `Bearer ${signTestAccessToken({ role: UserRole.USER })}`;
    await expect(call('addresses/192.0.2.1', '')).rejects.toMatchObject({ statusCode: 401 });
    await expect(call('addresses/192.0.2.1', user)).rejects.toMatchObject({ statusCode: 403 });
    await expect(
      call('addresses/192.0.2.1', admin, {
        sessions: async () => ({ revoked: true, passwordChangeSatisfied: false }),
      }),
    ).rejects.toMatchObject({ statusCode: 401 });
    await expect(call('addresses/nonsense', '')).rejects.toMatchObject({ statusCode: 401 });
    expect(addressActivity).not.toHaveBeenCalled();
  });

  it.each([
    'localhost',
    '192.0.2.999',
    '%7B%22%24ne%22%3Anull%7D',
    'fe80::1%25eth0',
    '%E0%A4%A',
    `${'a'.repeat(500)}`,
  ])('answers 400 for %s', async (id) => {
    await expect(call(`addresses/${id}`)).rejects.toMatchObject({
      statusCode: 400,
      errorCode: 'INVALID_ADDRESS',
    });
    expect(addressActivity).not.toHaveBeenCalled();
  });

  it('still answers when there is no database file, or it is broken', async () => {
    expect(await profile('addresses/192.0.2.1')).toEqual({
      address: '192.0.2.1',
      databaseAvailable: false,
      location: null,
      tags: [],
      ...NO_ACTIVITY,
    });
    await writeFile(databaseFile, 'broken');
    expect(await profile('addresses/192.0.2.1')).toMatchObject({
      databaseAvailable: false,
      location: null,
    });
    databaseFile = directory;
    expect(await profile('addresses/192.0.2.1')).toMatchObject({ databaseAvailable: false });
  });

  it('adds location and tags, and reloads when the file changes', async () => {
    activity = { ...NO_ACTIVITY, bans: [{ at: '2026-01-01T00:00:00.000Z', jail: 'sshd' }] };
    await writeFile(databaseFile, '192.0.2.0\t192.0.2.255\t64500\tUS\tAMAZON-02\n');
    await writeFile(join(directory, 'tor.txt'), '192.0.2.1\n');
    expect(await profile('addresses/192.0.2.1')).toMatchObject({
      databaseAvailable: true,
      location: { country: 'US', asn: 64500, organisation: 'AMAZON-02' },
      tags: ['cloud-provider', 'tor-exit', 'previously-banned'],
    });

    await writeFile(databaseFile, '192.0.2.0\t192.0.2.255\t64501\tDE\tSHODAN-AS\n');
    const later = new Date(Date.now() + 60_000);
    await utimes(databaseFile, later, later);
    expect((await profile('addresses/192.0.2.1')).location?.asn).toBe(64501);
  });

  it('accepts IPv6, encoded or not, and asks for every spelling', async () => {
    expect((await profile('addresses/2001%3ADB8%3A0%3A0%3A0%3A0%3A0%3A1')).address).toBe(
      '2001:db8::1',
    );
    expect(addressActivity).toHaveBeenLastCalledWith([
      '2001:db8::1',
      '2001:DB8:0:0:0:0:0:1',
      '2001:db8:0:0:0:0:0:1',
    ]);
    expect((await profile('addresses/2001:db8::1')).address).toBe('2001:db8::1');
  });

  it('lets a database read failure surface instead of showing a clean address', async () => {
    await expect(
      call('addresses/192.0.2.1', admin, {
        reader: { addressActivity: async () => Promise.reject(new Error('mongo down')) },
      }),
    ).rejects.toThrow('mongo down');
  });
});
