import { Injectable } from '@nestjs/common';

import { RedisService } from '../../../infrastructure/redis/redis.service';
import { ABUSE_REPORT_KEY_PREFIX } from '../../chat-messages/constants/abuse-report.constants';
import {
  CHAT_STREAM_REPLAY_KEY_PREFIX,
  CHAT_STREAM_SEQUENCE_KEY_PREFIX,
} from '../../chat-messages/constants/chat-stream-bus.constants';
import { GENERATION_CONCURRENCY_KEY_PREFIX } from '../../chat-messages/constants/generation-concurrency.constants';
import { NARRATION_LOG_KEY_PREFIX } from '../../chat-messages/constants/narration.constants';
import {
  STREAM_CANCEL_ACTIVE_KEY_PREFIX,
  STREAM_CANCEL_CARRY_KEY_PREFIX,
} from '../../chat-messages/constants/stream-cancellation.constants';
import { AbuseSignalCode } from '../../chat-messages/enums/abuse-signal-code.enum';
import { ACCOUNT_DELETION_REDIS_DEL_CHUNK } from '../constants/account-deletion.constants';

/**
 * The Redis keys chat holds for one user or one thread. Every one expires within an hour (the
 * abuse and concurrency keys within minutes); this removes them now. A Redis failure throws, so the
 * broker retries. Deleting a key that is not there is a no-op, which keeps a second run harmless.
 */
@Injectable()
export class AccountDeletionCacheStore {
  constructor(private readonly redis: RedisService) {}

  /** Stream sequence, replay buffer, narration log, in-flight run marker and stop carry of each thread. */
  async deleteThreadKeys(threadIds: string[]): Promise<number> {
    return this.deleteKeys(
      threadIds.flatMap((threadId) => [
        `${CHAT_STREAM_SEQUENCE_KEY_PREFIX}${threadId}`,
        `${CHAT_STREAM_REPLAY_KEY_PREFIX}${threadId}`,
        `${NARRATION_LOG_KEY_PREFIX}${threadId}`,
        `${STREAM_CANCEL_ACTIVE_KEY_PREFIX}${threadId}`,
        `${STREAM_CANCEL_CARRY_KEY_PREFIX}${threadId}`,
      ]),
    );
  }

  /** The user's own generation slots and abuse-report windows. */
  async deleteUserKeys(userId: string): Promise<number> {
    return this.deleteKeys([
      `${GENERATION_CONCURRENCY_KEY_PREFIX}${userId}`,
      ...Object.values(AbuseSignalCode).map(
        (code) => `${ABUSE_REPORT_KEY_PREFIX}${code}:${userId}`,
      ),
    ]);
  }

  private async deleteKeys(keys: string[]): Promise<number> {
    const client = this.redis.getClient();
    let removed = 0;
    for (let start = 0; start < keys.length; start += ACCOUNT_DELETION_REDIS_DEL_CHUNK) {
      removed += await client.del(...keys.slice(start, start + ACCOUNT_DELETION_REDIS_DEL_CHUNK));
    }
    return removed;
  }
}
