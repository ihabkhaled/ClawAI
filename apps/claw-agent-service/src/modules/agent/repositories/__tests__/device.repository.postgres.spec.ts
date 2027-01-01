import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { DeviceStatus } from '../../../../common/enums/device-status.enum';
import {
  agentRows,
  at,
  DAY_MS,
} from '../../../../infrastructure/database/prisma/__tests__/support/agent-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { DeviceRepository } from '../device.repository';

describe.skipIf(!specDatabaseUrl)('DeviceRepository on PostgreSQL', () => {
  let repository: DeviceRepository;
  let rows: ReturnType<typeof agentRows>;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repository = new DeviceRepository(database.prisma);
    rows = agentRows(database.prisma);
    close = database.close;
  });

  afterAll(async () => close());

  const enrol = (userId: string, over: Record<string, unknown> = {}) =>
    repository.create({
      userId,
      name: 'laptop',
      hostname: 'host',
      os: 'linux',
      platform: 'linux-x64',
      agentVersion: '1.0.0',
      scopesCsv: 'a',
      ...over,
    });

  it('stores a device with its defaults and reads it only for its owner', async () => {
    const userId = randomUUID();
    const device = await enrol(userId);

    expect(device).toMatchObject({ status: DeviceStatus.ACTIVE, tokenClass: 'device' });
    expect(await repository.findById(device.id)).toEqual(device);
    expect(await repository.findByIdForUser(device.id, userId)).toEqual(device);
    expect(await repository.findByIdForUser(device.id, randomUUID())).toBeNull();
    expect(await repository.findByIdForUser(randomUUID(), userId)).toBeNull();
  });

  it('counts the sessions and refresh tokens of a device', async () => {
    const userId = randomUUID();
    const device = await enrol(userId);
    await rows.session(userId, { deviceId: device.id });

    const found = await repository.findByIdWithCounts(device.id);
    expect(found?._count).toEqual({ sessions: 1, refreshTokens: 0 });
    expect(await repository.findByIdWithCounts(randomUUID())).toBeNull();
  });

  it('pages the owner’s devices by last seen and filters by status', async () => {
    const userId = randomUUID();
    const seen = await enrol(userId, { lastSeenAt: at(-DAY_MS) });
    const recent = await enrol(userId, { lastSeenAt: at(0) });
    const revoked = await enrol(userId, {
      status: DeviceStatus.REVOKED,
      lastSeenAt: at(-2 * DAY_MS),
      tokenClass: 'mobile',
    });
    await enrol(randomUUID());

    const list = await repository.listByUser(userId, { page: 1, pageSize: 2 });
    expect(list.total).toBe(3);
    expect(list.data.map((row) => row.id)).toEqual([recent.id, seen.id]);
    const only = await repository.listByUser(userId, {
      page: 1,
      pageSize: 10,
      status: DeviceStatus.REVOKED,
    });
    expect(only.data.map((row) => row.id)).toEqual([revoked.id]);
    expect(await repository.countActiveByClass(userId, 'device')).toBe(2);
    expect(await repository.countActiveByClass(userId, 'mobile')).toBe(0);
  });

  it('renames, rescopes, stamps and revokes a device, refusing an unknown one', async () => {
    const { id } = await enrol(randomUUID());

    expect((await repository.updateName(id, 'desk')).name).toBe('desk');
    expect((await repository.updateScopes(id, 'x,y')).scopesCsv).toBe('x,y');
    await repository.updateLastSeen(id, '10.0.0.1');
    expect(await repository.findById(id)).toMatchObject({ lastIp: '10.0.0.1' });
    await repository.updateLastSeen(id, null);
    expect((await repository.findById(id))?.lastIp).toBeNull();
    const revoked = await repository.markRevoked(id, 'lost');
    expect(revoked).toMatchObject({ status: DeviceStatus.REVOKED, revokeReason: 'lost' });
    expect(revoked.revokedAt).toBeInstanceOf(Date);

    const missing = randomUUID();
    await expect(repository.updateName(missing, 'a')).rejects.toThrow('Device');
    await expect(repository.updateScopes(missing, 'a')).rejects.toThrow('Device');
    await expect(repository.updateLastSeen(missing, null)).rejects.toThrow('Device');
    await expect(repository.markRevoked(missing, null)).rejects.toThrow('Device');
  });
});
