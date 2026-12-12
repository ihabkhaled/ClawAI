import { Injectable, Logger } from '@nestjs/common';

import { ACCOUNT_DELETION_SCAN_MAX_TURNS } from '../constants/account-deletion.constants';
import { AccountDeletionCacheRepository } from '../repositories/account-deletion-cache.repository';
import { AccountDeletionRepository } from '../repositories/account-deletion.repository';
import { OrganizationHandoverRepository } from '../repositories/organization-handover.repository';
import { userDeletedEventSchema } from '../schemas/user-deleted-event.schema';
import type {
  AccountDeletionCounts,
  OrganizationHandoverCounts,
} from '../types/account-deletion.types';
import { drainInBatches } from '../utilities/drain-in-batches.utility';

@Injectable()
export class AccountDeletionService {
  private readonly logger = new Logger(AccountDeletionService.name);

  constructor(
    private readonly repository: AccountDeletionRepository,
    private readonly cache: AccountDeletionCacheRepository,
    private readonly organizations: OrganizationHandoverRepository,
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
    const organizations = await this.leaveOrganizations(userId);
    const counts: AccountDeletionCounts = {
      ...remaining,
      ...organizations,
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

  /**
   * The user leaves every organization, one transaction each. A sole OWNER hands ownership to the
   * longest-standing admin (else member) inside that same transaction; an organization with nobody
   * left is deleted. A repeated event finds no membership and does nothing.
   */
  private async leaveOrganizations(userId: string): Promise<OrganizationHandoverCounts> {
    const counts: OrganizationHandoverCounts = {
      organizations: 0,
      organizationPolicies: 0,
      memberships: 0,
      ownersPromoted: 0,
    };
    await drainInBatches(
      () => this.organizations.takeOrganizationIds(userId),
      async (organizationIds) => {
        let left = 0;
        for (const organizationId of organizationIds) {
          const departure = await this.organizations.leave(organizationId, userId);
          if (departure.outcome === 'conflict') {
            throw new Error('Organization hand-over found no successor to promote');
          }
          if (departure.outcome === 'deleted') {
            counts.organizations += 1;
            counts.organizationPolicies += departure.policies;
          } else if (departure.outcome !== 'absent') {
            counts.memberships += 1;
            if (departure.outcome === 'promoted') counts.ownersPromoted += 1;
          }
          if (departure.outcome !== 'absent') left += 1;
        }
        // A batch that removed nothing would be found again forever: stop it with the loop cap.
        return { count: left };
      },
    );
    return counts;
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
