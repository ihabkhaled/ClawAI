// The attack block and its undo on a REAL PostgreSQL: the raw device join, the ban and mark updates.
// Opt-in: ATTACK_BLOCK_PG_URL names a throwaway database with every auth migration applied.
// Only the event bus and the revocation cache are replaced.
import { randomUUID } from 'node:crypto';
import { UserRole } from '@claw/shared-types';
import { requireRow } from '@claw/shared-utilities';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { UserStatus } from '../../../generated/prisma';
import { createPrismaDatabase, type PrismaDatabase } from '../../../generated/prisma/client';
import { UserDeviceRepository } from '../../anti-abuse/repositories/user-device.repository';
import { UsersRepository } from '../../users/repositories/users.repository';
import { DeviceMarkReason } from '../enums/device-mark-reason.enum';
import { AbuseSuspensionRepository } from '../repositories/abuse-suspension.repository';
import { AttackSourceRepository } from '../repositories/attack-source.repository';
import { BannedDeviceRepository } from '../repositories/banned-device.repository';
import { AbuseSuspensionService } from '../services/abuse-suspension.service';
import { AttackBlockService } from '../services/attack-block.service';
import { BannedDeviceService } from '../services/banned-device.service';

const PG_URL = process.env['ATTACK_BLOCK_PG_URL'] ?? process.env['CLAW_SPEC_DATABASE_URL'];
const DAY_MS = 86_400_000;
// A fresh documentation range each run, so rows an earlier run left are never found.
const RUN = randomUUID().slice(0, 4);
const address = (host: number): string => `2001:db8:${RUN}::${String(host)}`;

describe.skipIf(PG_URL === undefined)('attack block on a real PostgreSQL', () => {
  let prisma: PrismaDatabase;
  let service: AttackBlockService;
  let devices: BannedDeviceService;

  beforeAll(() => {
    prisma = createPrismaDatabase(PG_URL ?? '');
    const db = prisma as never;
    const users = new UsersRepository(db);
    const suspensions = new AbuseSuspensionRepository(db);
    const audit = {
      suspended: vi.fn(),
      suspensionLifted: vi.fn(),
      deviceMarked: vi.fn(),
      deviceMarksLifted: vi.fn(),
    } as never;
    devices = new BannedDeviceService(
      new BannedDeviceRepository(db),
      new UserDeviceRepository(db),
      audit,
    );
    service = new AttackBlockService(
      new AttackSourceRepository(db),
      users,
      suspensions,
      new AbuseSuspensionService(users, suspensions, { revoke: vi.fn() } as never, audit, {
        publish: vi.fn(),
      } as never),
      devices,
      audit,
    );
  });

  afterAll(async () => {
    await prisma.close();
  });

  const account = async (ip: string, role: UserRole = UserRole.USER): Promise<string> => {
    const id = `ab-${randomUUID()}`;
    await prisma.orm.public.User.create({
      id,
      email: `${id}@example.test`,
      username: id,
      passwordHash: 'x',
      role,
      status: UserStatus.ACTIVE,
    });
    await prisma.orm.public.UserDevice.create({
      userId: id,
      fingerprintHash: `fp-${id}`,
      deviceIdHash: `id-${id}`,
      firstIp: ip,
      lastIp: ip,
    });
    return id;
  };
  const deviceOf = (id: string): { fingerprintHash: string; deviceIdHash: string } => ({
    fingerprintHash: `fp-${id}`,
    deviceIdHash: `id-${id}`,
  });
  const block = (ip: string, now: Date): ReturnType<AttackBlockService['blockByIp']> =>
    service.blockByIp({ ip, attackKind: 'sqli', blockDays: 7, lookbackDays: 30 }, now);
  const bannedAt = async (id: string): Promise<Date | null> =>
    requireRow(await await prisma.orm.public.User.where({ id }).first(), 'User').bannedAt;

  it('bans the account, spares the administrator, and sees the device behind a request that names none', async () => {
    const [user, admin] = [await account(address(1)), await account(address(1), UserRole.ADMIN)];
    const result = await block(address(1), new Date());

    expect(result.blockedUserIds).toEqual([user]);
    expect(await bannedAt(admin)).toBeNull();
    expect(await devices.isAttackBlocked(deviceOf(user) as never)).toBe(true);
    expect(await devices.isAttackBlocked(deviceOf(admin) as never)).toBe(false);
    const behind = (userId: string | null, ip: string): Promise<boolean> =>
      devices.isAttackBlockedWithoutDevice({ userId, ip });
    expect(await behind(null, address(1))).toBe(true);
    expect(await behind(user, '198.51.100.9')).toBe(true);
    expect(await behind(null, '198.51.100.9')).toBe(false);
  });

  it('undoes the block for the account and its devices, and only once', async () => {
    const now = new Date();
    const user = await account(address(2));
    const { accountIds } = await block(address(2), now);
    const undo = {
      ip: address(2),
      blockedAt: now.toISOString(),
      actorUserId: 'admin',
      accountIds,
    };

    expect(await service.unblock(undo)).toEqual({ unblockedUserIds: [user], liftedDevices: 2 });
    expect(await bannedAt(user)).toBeNull();
    expect(await devices.isAttackBlocked(deviceOf(user) as never)).toBe(false);
    expect(await devices.isAttackBlockedWithoutDevice({ userId: user, ip: address(2) })).toBe(
      false,
    );
    expect(await service.unblock(undo)).toEqual({ unblockedUserIds: [], liftedDevices: 0 });
  });

  it('keeps the ban and the lifetime mark an administrator set', async () => {
    const now = new Date();
    const user = await account(address(3));
    await block(address(3), now);
    requireRow(
      await prisma.orm.public.User.where({ id: user }).updateFirst({
        bannedByUserId: 'admin',
        banReason: 'fraud',
        bannedUntil: null,
      }),
      'User',
    );
    await prisma.orm.public.BannedDeviceMark.create({
      hashKind: 'FINGERPRINT',
      hashValue: `fp-${user}`,
      sourceUserId: user,
      reasonCode: DeviceMarkReason.ADMIN_LIFETIME_BAN,
    });
    await service.unblock({
      ip: address(3),
      blockedAt: now.toISOString(),
      actorUserId: 'admin',
    });

    expect(await bannedAt(user)).not.toBeNull();
    const active = await prisma.orm.public.BannedDeviceMark.where({
      sourceUserId: user,
      liftedAt: null,
    }).all();
    expect(active.map((mark) => mark.reasonCode)).toEqual([DeviceMarkReason.ADMIN_LIFETIME_BAN]);
  });

  it('forgets an expired mark', async () => {
    const user = await account(address(4));
    await block(address(4), new Date(Date.now() - 8 * DAY_MS));
    expect(await devices.isAttackBlockedWithoutDevice({ userId: user, ip: address(4) })).toBe(
      false,
    );
  });
});
