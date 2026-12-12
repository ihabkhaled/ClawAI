import { randomUUID } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';

import {
  ACCOUNT_DELETION_CONNECTOR_BATCH_SIZE,
  ACCOUNT_DELETION_MAX_ITERATIONS,
  ACCOUNT_DELETION_PLACEHOLDER_PREFIX,
} from '../constants/account-deletion.constants';
import { ConnectorGrantRevokerManager } from '../managers/connector-grant-revoker.manager';
import { AccountDeletionRepository } from '../repositories/account-deletion.repository';
import { userDeletedEventSchema } from '../schemas/user-deleted-event.schema';
import type { AccountDeletionCounts, PurgeTally } from '../types/account-deletion.types';

@Injectable()
export class AccountDeletionService {
  private readonly logger = new Logger(AccountDeletionService.name);

  constructor(
    private readonly repository: AccountDeletionRepository,
    private readonly revoker: ConnectorGrantRevokerManager,
  ) {}

  /**
   * Wipes the user's workspace data: provider grants are revoked (best effort), then connectors and
   * everything under them, then the user's own rows. The same event arrives again later, so a run
   * with nothing left must succeed. Any failure throws and the broker retries. The log carries the
   * event id and counts, never the account id.
   */
  async handle(rawEvent: unknown): Promise<AccountDeletionCounts> {
    const parsed = userDeletedEventSchema.safeParse(rawEvent);
    if (!parsed.success) throw new Error('Invalid user deletion event');
    const { userId, eventId } = parsed.data;

    const counts: AccountDeletionCounts = { connectors: 0, providerGrantsRevoked: 0, rows: 0 };
    for (let iteration = 0; iteration < ACCOUNT_DELETION_MAX_ITERATIONS; iteration += 1) {
      const connectors = await this.repository.findConnectorBatch(
        userId,
        ACCOUNT_DELETION_CONNECTOR_BATCH_SIZE,
      );
      if (connectors.length === 0) break;
      for (const connector of connectors) {
        if (await this.revoker.revoke(connector)) counts.providerGrantsRevoked += 1;
      }
      const purged = await this.repository.purgeConnectors(
        userId,
        connectors.map((connector) => connector.id),
      );
      this.assertComplete(purged);
      counts.rows += purged.removed;
      counts.connectors += connectors.length;
      if (iteration === ACCOUNT_DELETION_MAX_ITERATIONS - 1) {
        throw new Error('Account deletion connector limit reached');
      }
    }
    const userRows = await this.repository.purgeUserRows(userId);
    this.assertComplete(userRows);
    counts.rows += userRows.removed;
    counts.rows += await this.repository.detachUserReferences(
      userId,
      `${ACCOUNT_DELETION_PLACEHOLDER_PREFIX}${randomUUID()}`,
    );
    this.logger.log(
      `handle: event=${eventId} connectors=${String(counts.connectors)} revoked=${String(counts.providerGrantsRevoked)} rows=${String(counts.rows)}`,
    );
    return counts;
  }

  private assertComplete(tally: PurgeTally): void {
    if (!tally.complete) throw new Error('Account deletion batch limit reached');
  }
}
