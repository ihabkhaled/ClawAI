import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { type UserDeletionOutboxEvent } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  ERASED_USER_PLACEHOLDER_PREFIX,
  USER_DELETION_DELIVERY_DELAYS_MS,
  USER_DELETION_OUTBOX_BATCH_SIZE,
} from '../constants/user-deletion-outbox.constants';
import { UserErasureRepository } from './user-erasure.repository';

@Injectable()
export class UserDeletionOutboxRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly erasure: UserErasureRepository,
  ) {}

  /**
   * One transaction: close the sessions, delete the user, erase what no foreign key reaches, and
   * write the outbox event. Returns the ids of the sessions that were open, for the revocation cache.
   */
  async deleteAccount(userId: string, deletedAt = new Date()): Promise<string[]> {
    return this.prisma.transaction(async (transaction) => {
      const open = await transaction.orm.public.Session.where({ userId, revokedAt: null })
        .select('id')
        .all();
      await transaction.orm.public.Session.where({ userId, revokedAt: null }).updateAndCount({
        revokedAt: deletedAt,
      });
      requireRow(await transaction.orm.public.User.where({ id: userId }).deleteFirst(), 'User');
      await this.erasure.erase(
        transaction,
        userId,
        `${ERASED_USER_PLACEHOLDER_PREFIX}${randomUUID()}`,
        deletedAt,
      );
      await transaction.orm.public.UserDeletionOutboxEvent.create({
        eventId: randomUUID(),
        userId,
        userIdDigest: this.digestUserId(userId),
        deletedAt,
      });
      return open.map((session) => session.id);
    });
  }

  async recoverStalled(stalledBefore: Date): Promise<void> {
    await this.prisma.orm.public.UserDeletionOutboxEvent.where({ status: 'PUBLISHING' })
      .where((event) => event.updatedAt.lte(stalledBefore))
      .updateAndCount({ status: 'PENDING' });
  }

  async claimBatch(now: Date): Promise<UserDeletionOutboxEvent[]> {
    const candidates = await this.prisma.orm.public.UserDeletionOutboxEvent.where({
      status: 'PENDING',
    })
      .where((event) => event.availableAt.lte(now))
      .select('id')
      .orderBy((event) => event.createdAt.asc())
      .limit(USER_DELETION_OUTBOX_BATCH_SIZE)
      .all();
    const claimed: UserDeletionOutboxEvent[] = [];
    for (const candidate of candidates) {
      const result = await this.prisma.orm.public.UserDeletionOutboxEvent.where({
        id: candidate.id,
        status: 'PENDING',
      }).updateAndCount((event, { fns }) => ({
        status: 'PUBLISHING',
        attempts: fns.raw`${event.attempts} + ${1}`.returns('pg/int4@1'),
      }));
      if (result !== 1) continue;
      const event = await this.prisma.orm.public.UserDeletionOutboxEvent.where({
        id: candidate.id,
      }).first();
      if (event) claimed.push(event);
    }
    return claimed;
  }

  /**
   * The delivery of round `event.round` succeeded and another is due: keep the user id (the next
   * delivery needs it) and wait for the next delay, counted from the deletion (ADR-293).
   */
  async scheduleNextRound(event: UserDeletionOutboxEvent): Promise<void> {
    const next = event.round + 1;
    const delay = USER_DELETION_DELIVERY_DELAYS_MS.at(next) ?? 0;
    requireRow(
      await this.prisma.orm.public.UserDeletionOutboxEvent.where({ id: event.id }).updateFirst({
        status: 'PENDING',
        round: next,
        attempts: 0,
        lastErrorCode: null,
        availableAt: new Date(event.deletedAt.getTime() + delay),
      }),
      'UserDeletionOutboxEvent',
    );
  }

  /** The last delivery succeeded: forget the user id, keep only the fact that it was published. */
  async markPublished(id: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.UserDeletionOutboxEvent.where({ id }).updateFirst({
        status: 'PUBLISHED',
        userId: null,
        userIdDigest: null,
        publishedAt: new Date(),
      }),
      'UserDeletionOutboxEvent',
    );
  }

  async markFailed(id: string, attempts: number, retryAt: Date): Promise<void> {
    requireRow(
      await this.prisma.orm.public.UserDeletionOutboxEvent.where({ id }).updateFirst({
        status: 'PENDING',
        attempts,
        availableAt: retryAt,
        lastErrorCode: 'PUBLISH_FAILED',
      }),
      'UserDeletionOutboxEvent',
    );
  }

  private digestUserId(userId: string): string {
    return createHash('sha256').update(userId).digest('hex');
  }
}
