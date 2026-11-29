import { randomUUID } from 'node:crypto';

import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import type Redis from 'ioredis';

import { currentRoleRunsHighlightPublishing } from '../../../../common/utilities/live-role.utility';
import { LIVE_REDIS_CLIENT } from '../../../../infrastructure/redis/constants/redis.constants';
import { LIVE_LOCK_RELEASE_SCRIPT } from '../../../sessions/constants/live-session.constants';
import {
  HIGHLIGHT_OUTBOX_BATCH,
  HIGHLIGHT_OUTBOX_GIVE_UP_MS,
  HIGHLIGHT_OUTBOX_INTERVAL_MS,
  HIGHLIGHT_OUTBOX_LOCK_KEY,
  HIGHLIGHT_OUTBOX_LOCK_TTL_MS,
  HIGHLIGHT_OUTBOX_RETRY_MS,
} from '../constants/highlight-finalize.constants';
import { HighlightOutboxRepository } from '../repositories/highlight-outbox.repository';
import type { HighlightPendingFinishedJob } from '../types/highlight-outbox.types';
import { HighlightFinishedDeliveryService } from './highlight-finished-delivery.service';

/**
 * Sends what ended jobs still owe, from their pending marker (the worker ends a job; the API sends,
 * because queuing uploads belongs to it). One replica at a time; a job that cannot be delivered
 * moves to the back of the queue and is given up after a day.
 */
@Injectable()
export class HighlightFinishedPublisherService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(HighlightFinishedPublisherService.name);
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(
    private readonly outbox: HighlightOutboxRepository,
    private readonly delivery: HighlightFinishedDeliveryService,
    @Inject(LIVE_REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  onModuleInit(): void {
    if (!currentRoleRunsHighlightPublishing()) return;
    this.timer = setInterval(() => void this.tick(), HIGHLIGHT_OUTBOX_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** How many jobs were fully delivered in this pass. */
  async tick(now: Date = new Date()): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    const token = randomUUID();
    try {
      const locked = await this.redis.set(
        HIGHLIGHT_OUTBOX_LOCK_KEY,
        token,
        'PX',
        HIGHLIGHT_OUTBOX_LOCK_TTL_MS,
        'NX',
      );
      if (locked !== 'OK') return 0;
      try {
        return await this.drain(now);
      } finally {
        await this.redis.eval(LIVE_LOCK_RELEASE_SCRIPT, 1, HIGHLIGHT_OUTBOX_LOCK_KEY, token);
      }
    } catch {
      this.logger.warn('finished-event pass failed; the markers stay for the next one');
      return 0;
    } finally {
      this.running = false;
    }
  }

  private async drain(now: Date): Promise<number> {
    let delivered = 0;
    for (const job of await this.outbox.findDue(now, HIGHLIGHT_OUTBOX_BATCH)) {
      if (await this.send(job, now)) delivered += 1;
    }
    return delivered;
  }

  private async send(job: HighlightPendingFinishedJob, now: Date): Promise<boolean> {
    const marker = job.finishedEventPendingAt;
    if (marker === null) return false;
    if (await this.delivery.deliver(job, now)) {
      await this.outbox.moveMarker(job.id, marker, null);
      return true;
    }
    const endedAt = job.finishedAt ?? marker;
    const expired = now.getTime() - endedAt.getTime() > HIGHLIGHT_OUTBOX_GIVE_UP_MS;
    if (expired) this.logger.error(`job ${job.id}: finished delivery given up after a day`);
    await this.outbox.moveMarker(
      job.id,
      marker,
      expired ? null : new Date(now.getTime() + HIGHLIGHT_OUTBOX_RETRY_MS),
    );
    return false;
  }
}
