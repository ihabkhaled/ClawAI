import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  ACCOUNT_DELETION_BATCH_SIZE,
  ACCOUNT_DELETION_MAX_ITERATIONS,
} from '../constants/account-deletion.constants';
import type { DeletableConnector, IdRow, PurgeTally } from '../types/account-deletion.types';

/**
 * Every query here is built from the user id in the event (or from connector ids that this very
 * user owns), never from a pattern over other users. Deletes run in bounded batches of ids and are
 * idempotent: a second run finds nothing and removes nothing.
 */
@Injectable()
export class AccountDeletionRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The next connectors the user still owns. Deleted ones no longer match, so this always advances. */
  findConnectorBatch(userId: string, take: number): Promise<DeletableConnector[]> {
    return this.prisma.workspaceConnector.findMany({
      where: { userId },
      select: { id: true, provider: true, encryptedTokens: true },
      orderBy: { id: 'asc' },
      take,
    });
  }

  /**
   * Removes the rows that hang off these connectors but have no foreign key to them (webhook
   * deliveries, workspace events, grants and the grant audit log), then everything that cascades
   * from a connector in batches (objects, actions, sync runs, health events), and the connectors
   * last, so a failed run still finds the ids on retry.
   */
  async purgeConnectors(userId: string, connectorIds: string[]): Promise<PurgeTally> {
    const byConnector = { connectorId: { in: connectorIds } };
    const tally: PurgeTally = { removed: 0, complete: true };
    await this.drain(
      tally,
      (take) =>
        this.prisma.webhookDelivery.findMany({ where: byConnector, select: { id: true }, take }),
      (ids) =>
        this.prisma.webhookDelivery.deleteMany({ where: { id: { in: ids }, ...byConnector } }),
    );
    await this.drain(
      tally,
      (take) =>
        this.prisma.workspaceEvent.findMany({ where: byConnector, select: { id: true }, take }),
      (ids) =>
        this.prisma.workspaceEvent.deleteMany({ where: { id: { in: ids }, ...byConnector } }),
    );
    tally.removed += (
      await this.prisma.workspaceConnectorGrant.deleteMany({ where: byConnector })
    ).count;
    tally.removed += (
      await this.prisma.workspaceConnectorGrantAuditLog.deleteMany({ where: byConnector })
    ).count;
    await this.drain(
      tally,
      (take) =>
        this.prisma.workspaceObject.findMany({ where: byConnector, select: { id: true }, take }),
      (ids) =>
        this.prisma.workspaceObject.deleteMany({ where: { id: { in: ids }, ...byConnector } }),
    );
    await this.drain(
      tally,
      (take) =>
        this.prisma.workspaceAction.findMany({ where: byConnector, select: { id: true }, take }),
      (ids) =>
        this.prisma.workspaceAction.deleteMany({ where: { id: { in: ids }, ...byConnector } }),
    );
    await this.drain(
      tally,
      (take) =>
        this.prisma.workspaceSyncRun.findMany({ where: byConnector, select: { id: true }, take }),
      (ids) =>
        this.prisma.workspaceSyncRun.deleteMany({ where: { id: { in: ids }, ...byConnector } }),
    );
    await this.drain(
      tally,
      (take) =>
        this.prisma.workspaceHealthEvent.findMany({
          where: byConnector,
          select: { id: true },
          take,
        }),
      (ids) =>
        this.prisma.workspaceHealthEvent.deleteMany({ where: { id: { in: ids }, ...byConnector } }),
    );
    if (!tally.complete) return tally;
    tally.removed += (
      await this.prisma.workspaceConnector.deleteMany({
        where: { id: { in: connectorIds }, userId },
      })
    ).count;
    return tally;
  }

  /** Removes every remaining row keyed by the user: chains and runs, queue, actions, objects, prefs. */
  async purgeUserRows(userId: string): Promise<PurgeTally> {
    const tally: PurgeTally = { removed: 0, complete: true };
    await this.drain(
      tally,
      (take) =>
        this.prisma.workspaceChainRun.findMany({ where: { userId }, select: { id: true }, take }),
      (ids) => this.prisma.workspaceChainRun.deleteMany({ where: { id: { in: ids }, userId } }),
    );
    await this.drain(
      tally,
      (take) =>
        this.prisma.workspaceChain.findMany({ where: { userId }, select: { id: true }, take }),
      (ids) => this.prisma.workspaceChain.deleteMany({ where: { id: { in: ids }, userId } }),
    );
    await this.drain(
      tally,
      (take) =>
        this.prisma.aiActionApprovalQueue.findMany({
          where: { userId },
          select: { id: true },
          take,
        }),
      (ids) => this.prisma.aiActionApprovalQueue.deleteMany({ where: { id: { in: ids }, userId } }),
    );
    await this.drain(
      tally,
      (take) =>
        this.prisma.workspaceAction.findMany({ where: { userId }, select: { id: true }, take }),
      (ids) => this.prisma.workspaceAction.deleteMany({ where: { id: { in: ids }, userId } }),
    );
    await this.drain(
      tally,
      (take) =>
        this.prisma.workspaceObject.findMany({ where: { userId }, select: { id: true }, take }),
      (ids) => this.prisma.workspaceObject.deleteMany({ where: { id: { in: ids }, userId } }),
    );
    await this.drain(
      tally,
      (take) =>
        this.prisma.suggestionDeduplication.findMany({
          where: { userId },
          select: { id: true },
          take,
        }),
      (ids) =>
        this.prisma.suggestionDeduplication.deleteMany({ where: { id: { in: ids }, userId } }),
    );
    await this.drain(
      tally,
      (take) =>
        this.prisma.implPromptHandoff.findMany({ where: { userId }, select: { id: true }, take }),
      (ids) => this.prisma.implPromptHandoff.deleteMany({ where: { id: { in: ids }, userId } }),
    );
    await this.drain(
      tally,
      (take) =>
        this.prisma.digestSnapshot.findMany({ where: { userId }, select: { id: true }, take }),
      (ids) => this.prisma.digestSnapshot.deleteMany({ where: { id: { in: ids }, userId } }),
    );
    tally.removed += (
      await this.prisma.userDigestPreference.deleteMany({ where: { userId } })
    ).count;
    tally.removed += (
      await this.prisma.userAutomationPreference.deleteMany({ where: { userId } })
    ).count;
    tally.removed += (await this.prisma.userEmailSignature.deleteMany({ where: { userId } })).count;
    tally.removed += (await this.prisma.userEmailTemplate.deleteMany({ where: { userId } })).count;
    tally.removed += (
      await this.prisma.fileDeliveryReceipt.deleteMany({ where: { userId } })
    ).count;
    tally.removed += (
      await this.prisma.workspaceConnectorGrant.deleteMany({ where: { userId } })
    ).count;
    tally.removed += (
      await this.prisma.workspaceConnectorGrantAuditLog.deleteMany({
        where: { granteeUserId: userId },
      })
    ).count;
    return tally;
  }

  /**
   * Rows that stay because they are shared configuration or other people's records keep no trace of
   * the user: a nullable `createdBy`/`reviewedBy` becomes null, a required one the placeholder.
   */
  async detachUserReferences(userId: string, placeholder: string): Promise<number> {
    const results = [
      await this.prisma.aiActionPolicy.updateMany({
        where: { createdBy: userId },
        data: { createdBy: null },
      }),
      await this.prisma.suggestionTriggerRule.updateMany({
        where: { createdBy: userId },
        data: { createdBy: null },
      }),
      await this.prisma.workspaceAction.updateMany({
        where: { reviewedBy: userId },
        data: { reviewedBy: null },
      }),
      await this.prisma.workspaceProviderAppConfig.updateMany({
        where: { createdBy: userId },
        data: { createdBy: placeholder },
      }),
      await this.prisma.workspaceConnectorGrant.updateMany({
        where: { grantedBy: userId },
        data: { grantedBy: placeholder },
      }),
      await this.prisma.workspaceConnectorGrantAuditLog.updateMany({
        where: { grantedBy: userId },
        data: { grantedBy: placeholder },
      }),
      await this.prisma.workspaceConnectorGrantAuditLog.updateMany({
        where: { revokedBy: userId },
        data: { revokedBy: placeholder },
      }),
    ];
    return results.reduce((total, result) => total + result.count, 0);
  }

  /**
   * Reads a page of ids, deletes exactly those, and repeats until a page comes back short. Reaching
   * the iteration cap marks the tally incomplete: the service turns that into a failure, so a
   * half-finished purge is retried by the broker instead of being reported as done.
   */
  private async drain(
    tally: PurgeTally,
    findIds: (take: number) => Promise<IdRow[]>,
    deleteIds: (ids: string[]) => Promise<{ count: number }>,
  ): Promise<void> {
    for (let iteration = 0; iteration < ACCOUNT_DELETION_MAX_ITERATIONS; iteration += 1) {
      const rows = await findIds(ACCOUNT_DELETION_BATCH_SIZE);
      if (rows.length === 0) return;
      tally.removed += (await deleteIds(rows.map((row) => row.id))).count;
      if (rows.length < ACCOUNT_DELETION_BATCH_SIZE) return;
    }
    tally.complete = false;
  }
}
