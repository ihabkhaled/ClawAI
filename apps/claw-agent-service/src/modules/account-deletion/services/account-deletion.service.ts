import { Injectable, Logger } from '@nestjs/common';

import { ACCOUNT_DELETION_SCAN_MAX_TURNS } from '../constants/account-deletion.constants';
import { AccountDeletionCacheRepository } from '../repositories/account-deletion-cache.repository';
import { AccountDeletionRepository } from '../repositories/account-deletion.repository';
import { userDeletedEventSchema } from '../schemas/user-deleted-event.schema';
import type { AccountDeletionCounts } from '../types/account-deletion.types';
import { drainInBatches } from '../utilities/drain-in-batches.utility';

@Injectable()
export class AccountDeletionService {
  private readonly logger = new Logger(AccountDeletionService.name);

  constructor(
    private readonly repository: AccountDeletionRepository,
    private readonly cache: AccountDeletionCacheRepository,
  ) {}

  /**
   * Wipes the user's agent data and the Redis state that goes with it. Auth re-sends the same
   * event at +1h and +24h, so this is idempotent and cheap when nothing is left. Any failure
   * throws and the broker retries. Redis is cleared BEFORE the rows that name its keys go, so a
   * retry can still find them. The log carries the event id and counts, never the account id.
   */
  async handle(rawEvent: unknown): Promise<void> {
    const parsed = userDeletedEventSchema.safeParse(rawEvent);
    if (!parsed.success) throw new Error('Invalid user deletion event');
    const { userId } = parsed.data;

    await this.cache.clearInbox(userId);
    const remoteTriggerKeys = await this.forgetRemoteTriggerKeys(userId);
    const commands = await drainInBatches(
      () => this.repository.takeCommandIds(userId),
      async (ids) => {
        await this.cache.forgetCommandStreams(ids);
        return { count: await this.repository.deleteCommands(userId, ids) };
      },
    );
    const devices = { devices: 0, refreshTokens: 0, routines: 0, routineSecrets: 0 };
    await drainInBatches(
      () => this.repository.takeDeviceIds(userId),
      async (ids) => {
        await this.cache.revokeDevices(ids);
        const removed = await this.repository.deleteDevices(userId, ids);
        devices.devices += removed.devices;
        devices.refreshTokens += removed.refreshTokens;
        devices.routines += removed.routines;
        devices.routineSecrets += removed.routineSecrets;
        return { count: removed.devices };
      },
    );
    const remaining = await this.repository.deleteRemaining(userId);
    const counts: AccountDeletionCounts = {
      ...remaining,
      commands,
      remoteTriggerKeys,
      devices: devices.devices,
      refreshTokens: devices.refreshTokens,
      routines: remaining.routines + devices.routines,
      routineSecrets: remaining.routineSecrets + devices.routineSecrets,
    };
    const summary = Object.entries(counts)
      .map(([name, count]) => `${name}=${String(count)}`)
      .join(' ');
    this.logger.log(
      `handle: event=${parsed.data.eventId} round=${String(parsed.data.round ?? 0)} ${summary}`,
    );
  }

  /** Sweeps the user's remote-trigger keys page by page; a scan that never ends throws. */
  private async forgetRemoteTriggerKeys(userId: string): Promise<number> {
    let cursor = '0';
    let removed = 0;
    for (let turn = 0; turn < ACCOUNT_DELETION_SCAN_MAX_TURNS; turn += 1) {
      const sweep = await this.cache.forgetRemoteTriggerKeysPage(userId, cursor);
      removed += sweep.removed;
      cursor = sweep.cursor;
      if (cursor === '0') return removed;
    }
    throw new Error('Account deletion scan limit reached');
  }
}
