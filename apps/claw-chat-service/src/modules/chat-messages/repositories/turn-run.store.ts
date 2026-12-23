import { randomUUID } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';

import { RedisService } from '../../../infrastructure/redis/redis.service';
import {
  DEEP_RESEARCH_LOCK_ACQUIRE_LUA,
  DEEP_RESEARCH_LOCK_RELEASE_LUA,
  DEEP_RESEARCH_LOCK_RENEW_LUA,
} from '../constants/deep-research.constants';
import { TURN_RUN_KEY_PREFIX, TURN_RUN_LEASE_MS } from '../constants/turn-run.constants';

/**
 * Which delivery of a routed turn is being answered, across replicas. The broker delivers a turn again
 * when its connection drops, and the first run may still be alive: two runs would give two answers.
 */
@Injectable()
export class TurnRunStore {
  private readonly logger = new Logger(TurnRunStore.name);

  constructor(private readonly redis: RedisService) {}

  /**
   * Ends the run when called. Null: another delivery of this turn is alive. A dead one frees the turn
   * when its lease ends. Without Redis the turn is answered as if it came once.
   */
  async begin(turnKey: string): Promise<(() => Promise<void>) | null> {
    const keys = [`${TURN_RUN_KEY_PREFIX}${turnKey}`];
    const owner = randomUUID();
    const lease = [owner, String(TURN_RUN_LEASE_MS)];
    const taken = await this.run(DEEP_RESEARCH_LOCK_ACQUIRE_LUA, keys, lease);
    if (taken === 0) {
      return null;
    }
    const renewal = setInterval(() => {
      void this.run(DEEP_RESEARCH_LOCK_RENEW_LUA, keys, lease);
    }, TURN_RUN_LEASE_MS / 3);
    renewal.unref();
    return async () => {
      clearInterval(renewal);
      await this.run(DEEP_RESEARCH_LOCK_RELEASE_LUA, keys, [owner]);
    };
  }

  /** Undefined when Redis did not answer. */
  private async run(script: string, keys: string[], args: string[]): Promise<unknown> {
    try {
      return await this.redis.evalFailFast(script, keys, args);
    } catch (error: unknown) {
      this.logger.warn(`run: ${error instanceof Error ? error.message : 'error'}`);
      return undefined;
    }
  }
}
