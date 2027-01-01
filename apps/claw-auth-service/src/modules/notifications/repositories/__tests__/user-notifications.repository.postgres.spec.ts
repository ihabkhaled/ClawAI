import { randomUUID } from 'node:crypto';
import { UserNotificationKind } from '@claw/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { seedUser } from '../../../../infrastructure/database/prisma/__tests__/support/spec-factories.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { DEFAULT_NOTIFICATION_PREFERENCES } from '../../constants/notifications.constants';
import { UserNotificationsRepository } from '../user-notifications.repository';

describe.skipIf(!specDatabaseUrl)('UserNotificationsRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let repository: UserNotificationsRepository;

  beforeAll(() => {
    const database = connectSpecDatabase();
    prisma = database.prisma;
    close = database.close;
    repository = new UserNotificationsRepository(prisma);
  });

  afterAll(async () => close());

  const notify = (userId: string, dedupeKey: string = randomUUID()) =>
    repository.createIfAbsent({
      userId,
      dedupeKey,
      kind: Object.values(UserNotificationKind)[0]!,
      link: '/x',
      params: { a: 'b' },
      readAt: null,
    });

  it('stores one notification per key and pages newest first without the cursor row', async () => {
    const { id: userId } = await seedUser(prisma);
    const { id: other } = await seedUser(prisma);
    expect(await notify(userId, 'k')).toBe(true);
    expect(await notify(userId, 'k')).toBe(false);
    await notify(userId);
    await notify(userId);
    await notify(other);

    const all = await repository.findPage(userId, null, 10);
    expect(all).toHaveLength(3);
    expect(all[0]?.params).toEqual({ a: 'b' });
    const times = all.map((row) => row.createdAt.getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));
    const first = await repository.findPage(userId, null, 1);
    expect(first.map((row) => row.id)).toEqual([all[0]?.id, all[1]?.id]);
    const next = await repository.findPage(userId, all[0]!.id, 10);
    expect(next.map((row) => row.id)).toEqual([all[1]?.id, all[2]?.id]);
    expect(await repository.findPage(userId, 'missing', 10)).toEqual([]);
  });

  it('marks only the owner rows read', async () => {
    const { id: userId } = await seedUser(prisma);
    const { id: other } = await seedUser(prisma);
    await notify(userId);
    await notify(userId);
    const [first] = await repository.findPage(userId, null, 10);

    expect(await repository.markRead(other, first!.id)).toBe(false);
    expect(await repository.markRead(userId, first!.id)).toBe(true);
    expect(await repository.markRead(userId, first!.id)).toBe(false);
    expect(await repository.countUnread(userId)).toBe(1);
    expect(await repository.markAllRead(userId)).toBe(1);
    expect(await repository.countUnread(userId)).toBe(0);
  });

  it('keeps preferences, admins and the recipient view', async () => {
    const admin = await seedUser(prisma, { role: 'ADMIN', status: 'ACTIVE' });
    const user = await seedUser(prisma, { status: 'PENDING', firstName: 'F' });

    expect(await repository.getPreferences(user.id)).toEqual(DEFAULT_NOTIFICATION_PREFERENCES);
    expect(await repository.savePreferences(user.id, { pushEnabled: true })).toEqual({
      ...DEFAULT_NOTIFICATION_PREFERENCES,
      pushEnabled: true,
    });
    await repository.savePreferences(user.id, { emailEnabled: false });
    expect(await repository.getPreferences(user.id)).toMatchObject({
      pushEnabled: true,
      emailEnabled: false,
    });
    const admins = await repository.findActiveAdminIds();
    expect(admins).toContain(admin.id);
    expect(admins).not.toContain(user.id);
    expect(await repository.findRecipient(user.id)).toMatchObject({
      firstName: 'F',
      isActive: false,
      isEmailVerified: false,
    });
    expect(await repository.findRecipient('missing')).toBeNull();
  });

  it('lets a subscription move only to the holder of its secret', async () => {
    const { id: a } = await seedUser(prisma);
    const { id: b } = await seedUser(prisma);
    const sub = { endpoint: `https://push.example/${randomUUID()}`, p256dh: 'p', auth: 'secret' };

    expect(await repository.saveSubscription(a, sub)).toBe(true);
    expect(await repository.saveSubscription(b, { ...sub, auth: 'other' })).toBe(false);
    expect(await repository.hasSubscription(a, sub.endpoint)).toBe(true);
    expect(await repository.saveSubscription(b, sub)).toBe(true);
    expect(await repository.countSubscriptions(a)).toBe(0);
    expect(await repository.findSubscriptions(b)).toEqual([sub]);
    await repository.touchSubscription(sub.endpoint);
    const row = await prisma.orm.public.PushSubscription.where({ userId: b }).first();
    expect(row?.lastUsedAt).toBeInstanceOf(Date);
    expect(await repository.deleteSubscription(a, sub.endpoint)).toBe(false);
    expect(await repository.deleteSubscription(b, sub.endpoint)).toBe(true);
    await repository.saveSubscription(b, sub);
    await repository.deleteGoneSubscription(sub.endpoint);
    expect(await repository.hasSubscription(b, sub.endpoint)).toBe(false);
  });
});
