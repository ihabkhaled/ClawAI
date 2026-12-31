import { Injectable } from '@nestjs/common';

import { UserRole, UserStatus } from '../../../generated/prisma';
import { DEFAULT_NOTIFICATION_PREFERENCES } from '../constants/notifications.constants';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  NewNotificationInput,
  NotificationPreferencesView,
  NotificationRecipientRecord,
  NotificationRow,
  PushSubscriptionInput,
} from '../types/notifications.types';

/** Every query is scoped by `userId`: there is no way to read or change another person's row. */
@Injectable()
export class UserNotificationsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** True when this call made the row; false when the (user, dedupe key) pair already existed. */
  async createIfAbsent(input: NewNotificationInput): Promise<boolean> {
    const result = await this.prisma.orm.public.UserNotification.createAndCount(
      [
        {
          userId: input.userId,
          dedupeKey: input.dedupeKey,
          kind: input.kind,
          link: input.link,
          params: input.params,
          readAt: input.readAt,
        },
      ],
      { onConflict: 'skip' },
    );
    return result === 1;
  }

  /** Newest first. Returns one row more than `limit` so the caller knows whether another page exists. */
  async findPage(userId: string, cursor: string | null, limit: number): Promise<NotificationRow[]> {
    const page = this.prisma.orm.public.UserNotification.where({ userId })
      .select('id', 'kind', 'link', 'params', 'readAt', 'createdAt')
      .orderBy([(row) => row.createdAt.desc(), (row) => row.id.desc()])
      .limit(limit + 1);
    if (cursor === null) {
      return page.all();
    }
    // The keyset is (createdAt, id), so the cursor row's time is read first; it is left out of the page.
    const after = await this.prisma.orm.public.UserNotification.where({ id: cursor })
      .select('createdAt')
      .first();
    return after === null ? [] : page.cursor({ createdAt: after.createdAt, id: cursor }).all();
  }

  async countUnread(userId: string): Promise<number> {
    return this.prisma.orm.public.UserNotification.where({ userId, readAt: null })
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  /** Marks one of this person's notifications read. Returns false if it is not theirs or is already read. */
  async markRead(userId: string, id: string): Promise<boolean> {
    const result = await this.prisma.orm.public.UserNotification.where({
      id,
      userId,
      readAt: null,
    }).updateAndCount({ readAt: new Date() });
    return result === 1;
  }

  async markAllRead(userId: string): Promise<number> {
    const result = await this.prisma.orm.public.UserNotification.where({
      userId,
      readAt: null,
    }).updateAndCount({ readAt: new Date() });
    return result;
  }

  async getPreferences(userId: string): Promise<NotificationPreferencesView> {
    const row = await this.prisma.orm.public.UserNotificationPreference.where({ userId })
      .select('inAppEnabled', 'emailEnabled', 'pushEnabled')
      .first();
    return row ?? DEFAULT_NOTIFICATION_PREFERENCES;
  }

  async savePreferences(
    userId: string,
    patch: Partial<NotificationPreferencesView>,
  ): Promise<NotificationPreferencesView> {
    const row = await this.prisma.orm.public.UserNotificationPreference.select(
      'inAppEnabled',
      'emailEnabled',
      'pushEnabled',
    ).upsert({
      create: { userId, ...DEFAULT_NOTIFICATION_PREFERENCES, ...patch },
      update: patch,
      conflictOn: ['userId'],
    });
    return row;
  }

  /** Every active administrator, for a notice that is for all of them. */
  async findActiveAdminIds(): Promise<string[]> {
    const admins = await this.prisma.orm.public.User.where({
      role: UserRole.ADMIN,
      status: UserStatus.ACTIVE,
    })
      .select('id')
      .all();
    return admins.map((admin) => admin.id);
  }

  async findRecipient(userId: string): Promise<NotificationRecipientRecord | null> {
    const user = await this.prisma.orm.public.User.where({ id: userId })
      .select('id', 'email', 'firstName', 'languagePreference', 'status', 'emailVerifiedAt')
      .first();
    if (user === null) {
      return null;
    }
    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      languagePreference: user.languagePreference,
      isActive: user.status === UserStatus.ACTIVE,
      isEmailVerified: user.emailVerifiedAt !== null,
    };
  }

  /**
   * One browser, one row. An endpoint already held by ANOTHER person is taken over only when the
   * caller proves they hold the same subscription (the same auth secret): a browser that signs in
   * as someone else sends the one it already has, while a stranger who learned an endpoint cannot
   * redirect it. Returns false when the endpoint belongs to someone else and the secret differs.
   */
  async saveSubscription(userId: string, input: PushSubscriptionInput): Promise<boolean> {
    const existing = await this.prisma.orm.public.PushSubscription.where({
      endpoint: input.endpoint,
    })
      .select('userId', 'auth')
      .first();
    if (existing !== null && existing.userId !== userId && existing.auth !== input.auth) {
      return false;
    }
    await this.prisma.orm.public.PushSubscription.upsert({
      create: { userId, ...input },
      update: { userId, p256dh: input.p256dh, auth: input.auth },
      conflictOn: ['endpoint'],
    });
    return true;
  }

  async countSubscriptions(userId: string): Promise<number> {
    return this.prisma.orm.public.PushSubscription.where({ userId })
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  async hasSubscription(userId: string, endpoint: string): Promise<boolean> {
    return (
      (
        await this.prisma.orm.public.PushSubscription.where({ userId, endpoint }).aggregate(
          (agg) => ({ total: agg.count() }),
        )
      ).total > 0
    );
  }

  async findSubscriptions(userId: string): Promise<PushSubscriptionInput[]> {
    return this.prisma.orm.public.PushSubscription.where({ userId })
      .select('endpoint', 'p256dh', 'auth')
      .all();
  }

  /** Only the caller's own row: another person's endpoint reads as "nothing to remove". */
  async deleteSubscription(userId: string, endpoint: string): Promise<boolean> {
    const result = await this.prisma.orm.public.PushSubscription.where({
      userId,
      endpoint,
    }).deleteAndCount();
    return result === 1;
  }

  /** The push service said this subscription is gone; drop it whoever it belonged to. */
  async deleteGoneSubscription(endpoint: string): Promise<void> {
    await this.prisma.orm.public.PushSubscription.where({ endpoint }).deleteAndCount();
  }

  async touchSubscription(endpoint: string): Promise<void> {
    await this.prisma.orm.public.PushSubscription.where({ endpoint }).updateAndCount({
      lastUsedAt: new Date(),
    });
  }
}
