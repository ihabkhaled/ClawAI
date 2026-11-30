import { Inject, Injectable, Logger } from '@nestjs/common';
import { type ClientSurface, knownClientSurface, resolveClientSurface } from '@claw/shared-types';

import { RedisService } from '../../../infrastructure/redis/redis.service';
import {
  TURN_CLIENT_KEY_PREFIX,
  TURN_CLIENT_REDIS_TIMEOUT_MS,
  TURN_CLIENT_TTL_SECONDS,
} from '../constants/client-surface.constants';
import type { TurnClientRedisPort } from '../types/client-surface.types';
import { currentClientKind } from '../utilities/client-surface.utility';

/**
 * Remembers which app sent a turn or started a run.
 *
 * The answer runs on whichever replica consumes `message.routed`, with no user
 * token, so the app is saved when the turn is accepted. Analytics only: both
 * methods swallow a Redis failure, because a statistic must never cost a turn.
 */
@Injectable()
export class TurnClientStore {
  private readonly logger = new Logger(TurnClientStore.name);

  constructor(@Inject(RedisService) private readonly redis: TurnClientRedisPort) {}

  /** Saves the current request's app under the turn's user message id. Unknown is not saved. */
  async remember(userMessageId: string): Promise<void> {
    const client = currentClientKind();
    if (client === undefined) return;
    try {
      await this.bounded(
        this.redis.set(
          `${TURN_CLIENT_KEY_PREFIX}${userMessageId}`,
          client,
          TURN_CLIENT_TTL_SECONDS,
        ),
      );
    } catch (error: unknown) {
      this.logger.warn(
        `remember: client not saved for message=${userMessageId} - ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }

  /** The app saved for this turn, or undefined when none was (or Redis is down). */
  async recall(userMessageId: string): Promise<ClientSurface | undefined> {
    try {
      const saved = await this.bounded(this.redis.get(`${TURN_CLIENT_KEY_PREFIX}${userMessageId}`));
      return saved === null ? undefined : knownClientSurface(resolveClientSurface(saved));
    } catch (error: unknown) {
      this.logger.warn(
        `recall: client not read for message=${userMessageId} - ${error instanceof Error ? error.message : 'unknown error'}`,
      );
      return undefined;
    }
  }

  /** The command's result, or a rejection once the deadline passes. */
  private async bounded<T>(command: Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const deadline = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(
        () => reject(new Error('redis did not answer in time')),
        TURN_CLIENT_REDIS_TIMEOUT_MS,
      );
    });
    try {
      return await Promise.race([command, deadline]);
    } finally {
      clearTimeout(timer);
    }
  }
}
