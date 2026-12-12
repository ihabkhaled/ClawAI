import { Injectable } from '@nestjs/common';

import { STREAM_KEY_PREFIX } from '../../../common/constants/stream.constants';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { CHANNEL_INBOX_KEY_PREFIX } from '../../channels/constants/channel.constants';
import { REMOTE_TRIGGER_KEY_PREFIX } from '../../agent/constants/remote-trigger.constants';
import { RevocationCacheService } from '../../agent/services/revocation-cache.service';
import {
  ACCOUNT_DELETION_DEVICE_REVOKE_REASON,
  ACCOUNT_DELETION_SCAN_COUNT,
} from '../constants/account-deletion.constants';
import type { RemoteTriggerSweep } from '../types/account-deletion.types';
import { escapeRedisGlob } from '../utilities/redis-glob.utility';

/**
 * The Redis state the agent service keeps for a user: the channel inbox, the live output of the
 * user's commands, remote-trigger idempotency keys and the short revocation mark of a device.
 * Every key is built from an id that comes from the event or from the user's own rows.
 */
@Injectable()
export class AccountDeletionCacheRepository {
  constructor(
    private readonly redis: RedisService,
    private readonly revocations: RevocationCacheService,
  ) {}

  async clearInbox(userId: string): Promise<void> {
    await this.redis.del(`${CHANNEL_INBOX_KEY_PREFIX}${userId}`);
  }

  /** Output chunks and cancel flags of the given commands (24-hour keys holding command output). */
  async forgetCommandStreams(commandIds: string[]): Promise<void> {
    const keys = commandIds.flatMap((id) => [
      `${STREAM_KEY_PREFIX}${id}:chunks`,
      `${STREAM_KEY_PREFIX}${id}:cancel`,
    ]);
    await this.redis.delMany(keys);
  }

  /**
   * One SCAN turn over the idempotency keys `agent:remote-trigger:<userId>:...` and a delete of
   * what it found. The id is glob-escaped, so the pattern can only match this user's keys.
   */
  async forgetRemoteTriggerKeysPage(userId: string, cursor: string): Promise<RemoteTriggerSweep> {
    const pattern = `${REMOTE_TRIGGER_KEY_PREFIX}${escapeRedisGlob(userId)}:*`;
    const page = await this.redis.scan(cursor, pattern, ACCOUNT_DELETION_SCAN_COUNT);
    const removed = await this.redis.delMany(page.keys);
    return { cursor: page.cursor, removed };
  }

  /** A removed device's tokens stop working at once; the mark expires with the access token. */
  async revokeDevices(deviceIds: string[]): Promise<void> {
    for (const deviceId of deviceIds) {
      await this.revocations.revokeDevice(deviceId, ACCOUNT_DELETION_DEVICE_REVOKE_REASON);
    }
  }
}
