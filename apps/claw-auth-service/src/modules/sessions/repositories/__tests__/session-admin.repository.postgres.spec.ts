import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import {
  later,
  ownEpoch,
  seedUser,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-factories.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { SessionState } from '../../enums/session-state.enum';
import { SessionTerminationReason } from '../../enums/session-termination-reason.enum';
import { SessionAdminRepository } from '../session-admin.repository';

const HOUR = 3_600_000;

describe.skipIf(!specDatabaseUrl)('SessionAdminRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let repository: SessionAdminRepository;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    close = database.close;
    repository = new SessionAdminRepository(prisma);
  });

  afterAll(async () => close());

  const session = (userId: string, familyId: string, over: Record<string, unknown> = {}) =>
    prisma.orm.public.Session.create({
      userId,
      familyId,
      refreshTokenHash: randomUUID(),
      expiresAt: new Date(Date.now() + HOUR),
      ...over,
    });

  const logins = async () => {
    const { id: userId, username } = await seedUser(prisma, { passwordHash: 'hash' });
    const [active, expired, closed] = [randomUUID(), randomUUID(), randomUUID()];
    const old = await session(userId, active, { createdAt: new Date(Date.now() - HOUR) });
    const current = await session(userId, active);
    await session(userId, expired, { expiresAt: new Date(Date.now() - 1000) });
    await session(userId, closed, { revokedAt: new Date(), terminatedByUserId: userId });
    return { userId, username, active, expired, closed, old, current };
  };

  it('lists one row per login with its state', async () => {
    const login = await logins();
    const now = new Date();

    expect(await repository.summarize(login.userId, now)).toEqual({
      active: 1,
      expired: 1,
      terminated: 1,
      total: 3,
    });
    const all = await repository.listFamilies(login.userId, undefined, 1, 10, now);
    expect(all).toHaveLength(3);
    expect(all.find((row) => row.family_id === login.active)).toMatchObject({
      rotations: 2,
      total: 3,
    });
    const terminated = await repository.listFamilies(
      login.userId,
      SessionState.TERMINATED,
      1,
      10,
      now,
    );
    expect(terminated.map((row) => row.terminated_by_name)).toEqual([login.username]);
    expect(await repository.listFamilies(login.userId, undefined, 2, 10, now)).toEqual([]);
    expect(await repository.findFamilyIdBySessionId(login.current.id)).toBe(login.active);
    expect(await repository.findFamilyIdBySessionId('missing')).toBeNull();
    expect(await repository.familyExistsForUser(login.userId, login.active)).toBe(true);
    expect(await repository.familyExistsForUser('nobody', login.active)).toBe(false);
    expect(await repository.isFamilyActive(login.userId, login.active, now)).toBe(true);
    expect(await repository.isFamilyActive(login.userId, login.expired, now)).toBe(false);
    expect(await repository.findPasswordHash(login.userId)).toBe('hash');
    expect(await repository.findPasswordHash('missing')).toBeNull();
  });

  it('closes open rows of one family, or of all but one', async () => {
    const login = await logins();
    const input = {
      userId: login.userId,
      reason: SessionTerminationReason.USER_LOGOUT,
      actorUserId: 'admin',
      at: new Date(),
    };

    expect(await repository.terminateOpenRows({ ...input, familyId: login.expired })).toHaveLength(
      1,
    );
    const rest = await repository.terminateOpenRows({ ...input, exceptFamilyId: 'none' });
    expect(rest.sort()).toEqual([login.old.id, login.current.id].sort());
    expect(await repository.countFamilies(login.userId, rest)).toBe(1);
    expect(await repository.countFamilies(login.userId, [])).toBe(0);
    await repository.writeAudit({
      actorUserId: 'admin',
      action: 'KILL',
      targetUserId: login.userId,
      familyCount: 1,
      rowCount: 2,
    });
    const audit = await prisma.orm.public.SessionAdminAudit.where({
      targetUserId: login.userId,
    }).first();
    expect(audit).toMatchObject({ familyCount: 1, rowCount: 2 });
  });

  it('deletes only the inactive logins of one user', async () => {
    const login = await logins();
    const now = new Date();

    expect(
      await repository.deleteInactiveFamilies({
        userId: login.userId,
        familyId: login.active,
        now,
      }),
    ).toEqual({ families: 0, rows: 0 });
    expect(await repository.deleteInactiveFamilies({ userId: login.userId, now })).toEqual({
      families: 2,
      rows: 2,
    });
    expect(await repository.familyExistsForUser(login.userId, login.active)).toBe(true);
  });

  it('ends in one batch only the logins that existed when the kill began', async () => {
    // A past of this spec's own: the kill is system-wide, so nothing else may be old enough.
    const epoch = ownEpoch();
    const { id: userId } = await seedUser(prisma);
    const spared = randomUUID();
    const at = (ms: number) => ({ createdAt: later(epoch, ms), expiresAt: later(epoch, HOUR) });
    const killed = await session(userId, randomUUID(), at(0));
    await session(userId, spared, at(0));
    await session(userId, randomUUID(), at(10_000));
    const input = {
      startedAt: later(epoch, 1000),
      accessCutoff: epoch,
      actorUserId: 'admin',
      at: new Date(),
    };

    const ids = await repository.terminateBatchGlobally({ ...input, exceptFamilyId: spared });
    expect(ids).toContain(killed.id);
    const row = await prisma.orm.public.Session.where({ id: killed.id }).first();
    expect(row?.terminationReason).toBe('GLOBAL_TERMINATION');
    const open = await prisma.orm.public.Session.where({ userId, revokedAt: null }).all();
    expect(open).toHaveLength(2);
    await repository.terminateBatchGlobally({ ...input, exceptFamilyId: null });
    expect(
      await prisma.orm.public.Session.where({ familyId: spared, revokedAt: null }).first(),
    ).toBeNull();
  });
});
