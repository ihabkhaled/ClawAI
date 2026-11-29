import type { HighlightStreamEvent } from '@claw/shared-types';
import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import type Redis from 'ioredis';

import { LIVE_REDIS_CLIENT } from '../../../../infrastructure/redis/constants/redis.constants';
import { LIVE_EVENT_PUBLISH_SCRIPT } from '../../../realtime/constants/live-event-bus.constants';
import {
  HIGHLIGHT_EVENT_MAX_BYTES,
  HIGHLIGHT_JOB_CHANNEL_PREFIX,
  HIGHLIGHT_REPLAY_KEY_PREFIX,
  HIGHLIGHT_REPLAY_LIMIT,
  HIGHLIGHT_REPLAY_TTL_SECONDS,
  HIGHLIGHT_SEQUENCE_KEY_PREFIX,
} from '../../contracts/constants/highlight-realtime.constants';
// Also what keeps a job id safe to splice into JSON inside the publish script.
import { HIGHLIGHT_PATH_ID_PATTERN } from '../../contracts/constants/highlight-storage.constants';
import type { EventPort } from '../../contracts/ports/highlight-event.port';
import type { HighlightEventDraft } from '../../contracts/types/highlight-event.types';
import { HIGHLIGHT_ENVELOPE_ID_BYTES } from '../constants/highlight-sse.constants';
import type {
  HighlightStreamListener,
  HighlightStreamUnsubscribe,
} from '../types/highlight-realtime.types';
import { parseStreamFrame } from '../utilities/highlight-stream-frame.utility';

/**
 * The job stream's transport, the same shape as Live's run event bus (its atomic Lua publish:
 * sequence, replay list, PUBLISH) on `claw:highlight:*` keys, with one shared subscriber
 * connection per replica. Frames carry untrusted text (research queries, page titles), so a log
 * line names the job and the type only.
 */
@Injectable()
export class HighlightEventBusService implements EventPort, OnModuleDestroy {
  private readonly logger = new Logger(HighlightEventBusService.name);
  private readonly listeners = new Map<string, Set<HighlightStreamListener>>();
  private readonly subscriptions = new Map<string, Promise<unknown>>();
  private subscriber: Redis | undefined;

  constructor(@Inject(LIVE_REDIS_CLIENT) private readonly redis: Redis) {}

  /** Never throws: a fan-out failure must not fail a worker's job or a route. */
  async publish(jobId: string, event: HighlightEventDraft): Promise<void> {
    if (!HIGHLIGHT_PATH_ID_PATTERN.test(jobId)) {
      this.logger.warn(`dropped a frame with an invalid job id type=${event.type}`);
      return;
    }
    try {
      const json = JSON.stringify({
        jobId,
        type: event.type,
        at: new Date().toISOString(),
        data: event.data,
      });
      const bytes = Buffer.byteLength(json, 'utf8') + jobId.length + HIGHLIGHT_ENVELOPE_ID_BYTES;
      if (bytes > HIGHLIGHT_EVENT_MAX_BYTES) {
        this.logger.warn(
          `dropped an oversized frame jobId=${jobId} type=${event.type} bytes=${String(bytes)}`,
        );
        return;
      }
      await this.redis.eval(
        LIVE_EVENT_PUBLISH_SCRIPT,
        2,
        `${HIGHLIGHT_SEQUENCE_KEY_PREFIX}${jobId}`,
        `${HIGHLIGHT_REPLAY_KEY_PREFIX}${jobId}`,
        `${HIGHLIGHT_JOB_CHANNEL_PREFIX}${jobId}`,
        json,
        jobId,
        HIGHLIGHT_REPLAY_LIMIT,
        HIGHLIGHT_REPLAY_TTL_SECONDS,
      );
    } catch (error: unknown) {
      const name = error instanceof Error ? error.name : typeof error;
      this.logger.warn(`publish failed jobId=${jobId} type=${event.type} error=${name}`);
    }
  }

  /** Throws on a Redis failure, so a deletion is retried. */
  async discard(jobId: string): Promise<void> {
    await this.redis.del(
      `${HIGHLIGHT_REPLAY_KEY_PREFIX}${jobId}`,
      `${HIGHLIGHT_SEQUENCE_KEY_PREFIX}${jobId}`,
    );
  }

  /** The sequence of the newest frame; 0 when none was published or the buffer expired. */
  async currentSequence(jobId: string): Promise<number> {
    const stored = await this.redis.get(`${HIGHLIGHT_SEQUENCE_KEY_PREFIX}${jobId}`);
    const sequence = Number(stored ?? 0);
    return Number.isSafeInteger(sequence) ? sequence : 0;
  }

  /** The buffered frames newer than `afterSeq`, oldest first. */
  async replay(jobId: string, afterSeq: number): Promise<HighlightStreamEvent[]> {
    const raw = await this.redis.lrange(`${HIGHLIGHT_REPLAY_KEY_PREFIX}${jobId}`, 0, -1);
    return raw
      .map((frame) => parseStreamFrame(frame, jobId))
      .filter((frame): frame is HighlightStreamEvent => frame !== null && frame.seq > afterSeq);
  }

  /** Resolves once Redis confirmed the channel, also for a second listener of the same job. */
  async subscribe(
    jobId: string,
    listener: HighlightStreamListener,
  ): Promise<HighlightStreamUnsubscribe> {
    const set = this.listeners.get(jobId) ?? new Set<HighlightStreamListener>();
    this.listeners.set(jobId, set);
    set.add(listener);
    const remove = (): void => this.remove(jobId, listener);
    const pending =
      this.subscriptions.get(jobId) ??
      this.ensureSubscriber().subscribe(`${HIGHLIGHT_JOB_CHANNEL_PREFIX}${jobId}`);
    this.subscriptions.set(jobId, pending);
    try {
      await pending;
    } catch (error: unknown) {
      remove();
      throw error;
    }
    return remove;
  }

  onModuleDestroy(): void {
    this.listeners.clear();
    this.subscriptions.clear();
    this.subscriber?.disconnect();
    this.subscriber = undefined;
  }

  private remove(jobId: string, listener: HighlightStreamListener): void {
    const set = this.listeners.get(jobId);
    if (!set?.delete(listener) || set.size > 0) return;
    this.listeners.delete(jobId);
    this.subscriptions.delete(jobId);
    this.subscriber?.unsubscribe(`${HIGHLIGHT_JOB_CHANNEL_PREFIX}${jobId}`).catch(() => {
      this.logger.warn(`unsubscribe failed jobId=${jobId}`);
    });
  }

  private ensureSubscriber(): Redis {
    if (this.subscriber) return this.subscriber;
    const subscriber = this.redis.duplicate();
    subscriber.on('message', (channel: string, message: string) => {
      this.dispatch(channel, message);
    });
    subscriber.on('error', (error: Error) => {
      this.logger.warn(`subscriber error: ${error.name}`);
    });
    this.subscriber = subscriber;
    return subscriber;
  }

  private dispatch(channel: string, message: string): void {
    if (!channel.startsWith(HIGHLIGHT_JOB_CHANNEL_PREFIX)) return;
    const jobId = channel.slice(HIGHLIGHT_JOB_CHANNEL_PREFIX.length);
    const set = this.listeners.get(jobId);
    if (!set) return;
    const frame = parseStreamFrame(message, jobId);
    if (!frame) return;
    for (const listener of set) {
      try {
        listener(frame);
      } catch {
        this.logger.warn(`a listener threw jobId=${jobId} type=${frame.type}`);
      }
    }
  }
}
