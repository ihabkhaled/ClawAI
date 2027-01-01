import { randomUUID } from 'node:crypto';
import { ClientSurface } from '@claw/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { UserRole, UserStatus } from '../../../../common/enums';
import { PresenceFilter } from '../../../../common/enums/presence-state.enum';
import { SortOrder } from '../../../../common/enums/sort-order.enum';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import {
  seedPlan,
  seedUser,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-factories.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { SessionTerminationReason } from '../../../sessions/enums/session-termination-reason.enum';
import { UserDeletionOutboxRepository } from '../user-deletion-outbox.repository';
import { UserErasureRepository } from '../user-erasure.repository';
import { UsersRepository } from '../users.repository';

const HOUR = 3_600_000;

describe.skipIf(!specDatabaseUrl)('users repositories on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let users: UsersRepository;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    close = database.close;
    users = new UsersRepository(prisma);
  });

  afterAll(async () => close());

  const session = (userId: string) =>
    prisma.orm.public.Session.create({
      userId,
      familyId: randomUUID(),
      refreshTokenHash: randomUUID(),
      expiresAt: new Date(Date.now() + HOUR),
    });

  describe('UsersRepository', () => {
    it('reads one account by every key and updates it', async () => {
      const username = randomUUID();
      const user = await users.create({
        email: `${username}@example.test`,
        username,
        passwordHash: 'h',
      });

      expect((await users.findById(user.id))?.username).toBe(username);
      expect((await users.findByEmail(user.email))?.id).toBe(user.id);
      expect((await users.findByUsername(username))?.id).toBe(user.id);
      expect((await users.findByIdWithPresence(user.id))?.clientPresences).toEqual([]);
      expect((await users.updateById(user.id, { firstName: 'A' })).firstName).toBe('A');
      expect((await users.updatePreferences(user.id, { ttsVoice: 'v' })).ttsVoice).toBe('v');
      expect((await users.findStandingByIds([user.id]))[0]).toMatchObject({
        id: user.id,
        bannedAt: null,
      });
      await users.updateById(user.id, { mustChangePassword: true });
      expect(await users.findIdsPendingPasswordChange()).toContain(user.id);
      await users.updateById(user.id, { bannedAt: new Date(), banReason: 'x' });
      expect((await users.clearBan(user.id)).bannedAt).toBeNull();
      expect((await users.deleteById(user.id)).id).toBe(user.id);
      await expect(users.deleteById(user.id)).rejects.toThrow('User');
      await expect(users.updateById(user.id, { firstName: 'B' })).rejects.toThrow('User');
    });

    it('resolves a mention only when it is unambiguous and the account is active', async () => {
      const tag = randomUUID().slice(0, 8);
      const upper = await seedUser(prisma, { username: `Ann_${tag}`, status: UserStatus.ACTIVE });
      await seedUser(prisma, { username: `ann_${tag}`, status: UserStatus.ACTIVE });
      const solo = await seedUser(prisma, { username: `Solo_${tag}`, status: UserStatus.ACTIVE });
      const pending = await seedUser(prisma, { status: 'PENDING' });

      expect((await users.findActiveProfileByUsername(`Ann_${tag}`))?.id).toBe(upper.id);
      expect(await users.findActiveProfileByUsername(`ANN_${tag}`)).toBeNull();
      expect((await users.findActiveProfileByUsername(`solo_${tag}`))?.id).toBe(solo.id);
      expect(await users.findActiveProfileByUsername(`Solo%`)).toBeNull();
      expect(
        (await users.findActiveProfilesByIds([solo.id, pending.id])).map((row) => row.id),
      ).toEqual([solo.id]);
    });

    it('filters, sorts and pages the admin list', async () => {
      const tag = `f${randomUUID().slice(0, 8)}`;
      const plan = await seedPlan(prisma);
      const now = new Date();
      const a = await seedUser(prisma, {
        username: `${tag}-a`,
        status: 'ACTIVE',
        activePlanId: plan.id,
        emailVerifiedAt: now,
        lastSeenAt: now,
      });
      const b = await seedUser(prisma, {
        username: `${tag}-b`,
        status: 'SUSPENDED',
        role: 'ADMIN',
        bannedAt: now,
      });
      await users.touchClientPresence(a.id, ClientSurface.CLI, now, now);
      const ids = async (filters: Parameters<UsersRepository['countAll']>[0]) => {
        const page = await users.findAll({
          skip: 0,
          take: 10,
          filters: { search: tag, ...filters },
          sortBy: 'username',
          sortOrder: SortOrder.ASC,
        });
        expect(page.total).toBe(await users.countAll({ search: tag, ...filters }));
        return page.users.map((user) => user.id);
      };

      expect(await ids({})).toEqual([a.id, b.id]);
      expect(await ids({ status: UserStatus.ACTIVE })).toEqual([a.id]);
      expect(await ids({ role: UserRole.ADMIN })).toEqual([b.id]);
      expect(await ids({ planId: plan.id })).toEqual([a.id]);
      expect(await ids({ verification: 'VERIFIED' })).toEqual([a.id]);
      expect(await ids({ verification: 'UNVERIFIED' })).toEqual([b.id]);
      expect(await ids({ presence: PresenceFilter.ONLINE })).toEqual([a.id]);
      expect(await ids({ client: ClientSurface.CLI })).toEqual([a.id]);
      expect(await ids({ client: ClientSurface.VSCODE })).toEqual([]);
      expect(await ids({ banned: true })).toEqual([b.id]);
      const second = await users.findAll({ skip: 1, take: 1, filters: { search: tag } });
      expect(second.users).toHaveLength(1);
    });

    it('writes presence only when stale and leaves updatedAt alone', async () => {
      const user = await seedUser(prisma);
      const now = new Date();
      const stale = new Date(now.getTime() - HOUR);

      expect(await users.touchLastSeen(user.id, now, stale)).toBe(1);
      expect(await users.touchLastSeen(user.id, now, stale)).toBe(0);
      expect((await users.findById(user.id))?.updatedAt).toEqual(user.updatedAt);
      expect((await users.findById(user.id))?.lastSeenAt).toEqual(now);
      expect(await users.touchClientPresence(user.id, ClientSurface.WEB, stale, stale)).toBe(1);
      expect(await users.touchClientPresence(user.id, ClientSurface.WEB, now, stale)).toBe(0);
      expect(await users.touchClientPresence(user.id, ClientSurface.WEB, now, now)).toBe(1);
      const summary = await users.countPresence(now);
      expect(summary.onlineNow).toBeGreaterThanOrEqual(1);
      expect(summary.active24h).toBeGreaterThanOrEqual(summary.onlineNow);
      expect(summary.onlineByClient.WEB).toBeGreaterThanOrEqual(1);
    });

    it('activates an account and burns its open token together', async () => {
      const user = await seedUser(prisma, { status: 'PENDING' });
      const token = await prisma.orm.public.EmailVerificationToken.create({
        userId: user.id,
        tokenHash: randomUUID(),
        expiresAt: new Date(Date.now() + HOUR),
      });

      expect((await users.activateAndVerify(user.id, new Date())).status).toBe('ACTIVE');
      const stored = await prisma.orm.public.EmailVerificationToken.where({ id: token.id }).first();
      expect(stored?.consumedAt).toBeInstanceOf(Date);
    });

    it('revokes sessions, sparing the one that asked', async () => {
      const user = await seedUser(prisma);
      const keep = await session(user.id);
      const other = await session(user.id);
      const reason = SessionTerminationReason.USER_LOGOUT;

      expect(await users.revokeOtherSessionsReturningIds(user.id, keep.id, reason)).toEqual([
        other.id,
      ]);
      expect(await users.revokeOtherSessionsReturningIds(user.id, keep.id, reason)).toEqual([]);
      expect(await users.revokeSessionsReturningIds(user.id, reason)).toEqual([keep.id]);
      expect(await users.revokeSessionsReturningIds(user.id, reason)).toEqual([]);
    });
  });

  describe('UserDeletionOutboxRepository', () => {
    it('deletes the account and carries its event through claim, retry and publish', async () => {
      const outbox = new UserDeletionOutboxRepository(prisma, new UserErasureRepository());
      const user = await seedUser(prisma);
      const open = await session(user.id);
      const at = new Date(Date.now() - 1000);
      const mine = async () =>
        (await prisma.orm.public.UserDeletionOutboxEvent.where({ userId: user.id }).first())!;

      expect(await outbox.deleteAccount(user.id, at)).toEqual([open.id]);
      expect(await users.findById(user.id)).toBeNull();
      await outbox.recoverStalled(new Date(0));
      const claimed = (await outbox.claimBatch(new Date())).find((row) => row.userId === user.id);
      expect(claimed).toMatchObject({ status: 'PUBLISHING', attempts: 1 });
      await outbox.recoverStalled(new Date(Date.now() + 60_000));
      expect((await mine()).status).toBe('PENDING');

      const retryAt = new Date(Date.now() + HOUR);
      await outbox.markFailed((await mine()).id, 2, retryAt);
      expect(await mine()).toMatchObject({ attempts: 2, lastErrorCode: 'PUBLISH_FAILED' });
      await outbox.scheduleNextRound(await mine());
      expect(await mine()).toMatchObject({ round: 1, attempts: 0, lastErrorCode: null });
      const { id } = await mine();
      await outbox.markPublished(id);
      expect(await prisma.orm.public.UserDeletionOutboxEvent.where({ id }).first()).toMatchObject({
        status: 'PUBLISHED',
        userId: null,
        userIdDigest: null,
      });
    });
  });
});
