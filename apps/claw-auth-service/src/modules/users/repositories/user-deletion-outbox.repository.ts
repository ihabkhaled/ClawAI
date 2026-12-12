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
    return this.prisma.$transaction(async (transaction) => {
      const open = await transaction.session.findMany({
        where: { userId, revokedAt: null },
        select: { id: true },
      });
      await transaction.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: deletedAt },
      });
      await transaction.user.delete({ where: { id: userId } });
      await this.erasure.erase(
        transaction,
        userId,
        `${ERASED_USER_PLACEHOLDER_PREFIX}${randomUUID()}`,
        deletedAt,
      );
      await transaction.userDeletionOutboxEvent.create({
        data: {
          eventId: randomUUID(),
          userId,
          userIdDigest: this.digestUserId(userId),
          deletedAt,
        },
      });
      return open.map((session) => session.id);
    });
  }

  async recoverStalled(stalledBefore: Date): Promise<void> {
    await this.prisma.userDeletionOutboxEvent.updateMany({
      where: { status: 'PUBLISHING', updatedAt: { lte: stalledBefore } },
      data: { status: 'PENDING' },
    });
  }

  async claimBatch(now: Date): Promise<UserDeletionOutboxEvent[]> {
    const candidates = await this.prisma.userDeletionOutboxEvent.findMany({
      where: { status: 'PENDING', availableAt: { lte: now } },
      orderBy: { createdAt: 'asc' },
      take: USER_DELETION_OUTBOX_BATCH_SIZE,
      select: { id: true },
    });
    const claimed: UserDeletionOutboxEvent[] = [];
    for (const candidate of candidates) {
      const result = await this.prisma.userDeletionOutboxEvent.updateMany({
        where: { id: candidate.id, status: 'PENDING' },
        data: { status: 'PUBLISHING', attempts: { increment: 1 } },
      });
      if (result.count !== 1) continue;
      const event = await this.prisma.userDeletionOutboxEvent.findUnique({
        where: { id: candidate.id },
      });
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
    await this.prisma.userDeletionOutboxEvent.update({
      where: { id: event.id },
      data: {
        status: 'PENDING',
        round: next,
        attempts: 0,
        lastErrorCode: null,
        availableAt: new Date(event.deletedAt.getTime() + delay),
      },
    });
  }

  /** The last delivery succeeded: forget the user id, keep only the fact that it was published. */
  async markPublished(id: string): Promise<void> {
    await this.prisma.userDeletionOutboxEvent.update({
      where: { id },
      data: {
        status: 'PUBLISHED',
        userId: null,
        userIdDigest: null,
        publishedAt: new Date(),
      },
    });
  }

  async markFailed(id: string, attempts: number, retryAt: Date): Promise<void> {
    await this.prisma.userDeletionOutboxEvent.update({
      where: { id },
      data: {
        status: 'PENDING',
        attempts,
        availableAt: retryAt,
        lastErrorCode: 'PUBLISH_FAILED',
      },
    });
  }

  private digestUserId(userId: string): string {
    return createHash('sha256').update(userId).digest('hex');
  }
}
