import { and } from '@prisma/orm-postgres/orm-client';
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
  async findConnectorBatch(userId: string, take: number): Promise<DeletableConnector[]> {
    return this.prisma.orm.public.WorkspaceConnector.where({ userId })
      .select('id', 'provider', 'encryptedTokens')
      .orderBy((connector) => connector.id.asc())
      .limit(take)
      .all();
  }

  /**
   * Removes the rows that hang off these connectors but have no foreign key to them (webhook
   * deliveries, workspace events, grants and the grant audit log), then everything that cascades
   * from a connector in batches (objects, actions, sync runs, health events), and the connectors
   * last, so a failed run still finds the ids on retry.
   */
  async purgeConnectors(userId: string, connectorIds: string[]): Promise<PurgeTally> {
    const tally: PurgeTally = { removed: 0, complete: true };
    await this.drain(
      tally,
      (take) =>
        this.prisma.orm.public.WebhookDelivery.where((delivery) =>
          delivery.connectorId.in(connectorIds),
        )
          .select('id')
          .limit(take)
          .all(),
      (ids) =>
        this.prisma.orm.public.WebhookDelivery.where((delivery) =>
          and(delivery.id.in(ids), delivery.connectorId.in(connectorIds)),
        ).deleteAndCount(),
    );
    await this.drain(
      tally,
      (take) =>
        this.prisma.orm.public.WorkspaceEvent.where((event) => event.connectorId.in(connectorIds))
          .select('id')
          .limit(take)
          .all(),
      (ids) =>
        this.prisma.orm.public.WorkspaceEvent.where((event) =>
          and(event.id.in(ids), event.connectorId.in(connectorIds)),
        ).deleteAndCount(),
    );
    tally.removed += await this.prisma.orm.public.WorkspaceConnectorGrant.where((grant) =>
      grant.connectorId.in(connectorIds),
    ).deleteAndCount();
    tally.removed += await this.prisma.orm.public.WorkspaceConnectorGrantAuditLog.where((log) =>
      log.connectorId.in(connectorIds),
    ).deleteAndCount();
    await this.drain(
      tally,
      (take) =>
        this.prisma.orm.public.WorkspaceObject.where((object) =>
          object.connectorId.in(connectorIds),
        )
          .select('id')
          .limit(take)
          .all(),
      (ids) =>
        this.prisma.orm.public.WorkspaceObject.where((object) =>
          and(object.id.in(ids), object.connectorId.in(connectorIds)),
        ).deleteAndCount(),
    );
    await this.drain(
      tally,
      (take) =>
        this.prisma.orm.public.WorkspaceAction.where((action) =>
          action.connectorId.in(connectorIds),
        )
          .select('id')
          .limit(take)
          .all(),
      (ids) =>
        this.prisma.orm.public.WorkspaceAction.where((action) =>
          and(action.id.in(ids), action.connectorId.in(connectorIds)),
        ).deleteAndCount(),
    );
    await this.drain(
      tally,
      (take) =>
        this.prisma.orm.public.WorkspaceSyncRun.where((run) => run.connectorId.in(connectorIds))
          .select('id')
          .limit(take)
          .all(),
      (ids) =>
        this.prisma.orm.public.WorkspaceSyncRun.where((run) =>
          and(run.id.in(ids), run.connectorId.in(connectorIds)),
        ).deleteAndCount(),
    );
    await this.drain(
      tally,
      (take) =>
        this.prisma.orm.public.WorkspaceHealthEvent.where((event) =>
          event.connectorId.in(connectorIds),
        )
          .select('id')
          .limit(take)
          .all(),
      (ids) =>
        this.prisma.orm.public.WorkspaceHealthEvent.where((event) =>
          and(event.id.in(ids), event.connectorId.in(connectorIds)),
        ).deleteAndCount(),
    );
    if (!tally.complete) return tally;
    tally.removed += await this.prisma.orm.public.WorkspaceConnector.where({ userId })
      .where((connector) => connector.id.in(connectorIds))
      .deleteAndCount();
    return tally;
  }

  /** Removes every remaining row keyed by the user: chains and runs, queue, actions, objects, prefs. */
  async purgeUserRows(userId: string): Promise<PurgeTally> {
    const tally: PurgeTally = { removed: 0, complete: true };
    await this.drain(
      tally,
      (take) =>
        this.prisma.orm.public.WorkspaceChainRun.where({ userId }).select('id').limit(take).all(),
      (ids) =>
        this.prisma.orm.public.WorkspaceChainRun.where({ userId })
          .where((run) => run.id.in(ids))
          .deleteAndCount(),
    );
    await this.drain(
      tally,
      (take) =>
        this.prisma.orm.public.WorkspaceChain.where({ userId }).select('id').limit(take).all(),
      (ids) =>
        this.prisma.orm.public.WorkspaceChain.where({ userId })
          .where((chain) => chain.id.in(ids))
          .deleteAndCount(),
    );
    await this.drain(
      tally,
      (take) =>
        this.prisma.orm.public.AiActionApprovalQueue.where({ userId })
          .select('id')
          .limit(take)
          .all(),
      (ids) =>
        this.prisma.orm.public.AiActionApprovalQueue.where({ userId })
          .where((queue) => queue.id.in(ids))
          .deleteAndCount(),
    );
    await this.drain(
      tally,
      (take) =>
        this.prisma.orm.public.WorkspaceAction.where({ userId }).select('id').limit(take).all(),
      (ids) =>
        this.prisma.orm.public.WorkspaceAction.where({ userId })
          .where((action) => action.id.in(ids))
          .deleteAndCount(),
    );
    await this.drain(
      tally,
      (take) =>
        this.prisma.orm.public.WorkspaceObject.where({ userId }).select('id').limit(take).all(),
      (ids) =>
        this.prisma.orm.public.WorkspaceObject.where({ userId })
          .where((object) => object.id.in(ids))
          .deleteAndCount(),
    );
    await this.drain(
      tally,
      (take) =>
        this.prisma.orm.public.SuggestionDeduplication.where({ userId })
          .select('id')
          .limit(take)
          .all(),
      (ids) =>
        this.prisma.orm.public.SuggestionDeduplication.where({ userId })
          .where((deduplication) => deduplication.id.in(ids))
          .deleteAndCount(),
    );
    await this.drain(
      tally,
      (take) =>
        this.prisma.orm.public.ImplPromptHandoff.where({ userId }).select('id').limit(take).all(),
      (ids) =>
        this.prisma.orm.public.ImplPromptHandoff.where({ userId })
          .where((handoff) => handoff.id.in(ids))
          .deleteAndCount(),
    );
    await this.drain(
      tally,
      (take) =>
        this.prisma.orm.public.DigestSnapshot.where({ userId }).select('id').limit(take).all(),
      (ids) =>
        this.prisma.orm.public.DigestSnapshot.where({ userId })
          .where((snapshot) => snapshot.id.in(ids))
          .deleteAndCount(),
    );
    tally.removed += await this.prisma.orm.public.UserDigestPreference.where({
      userId,
    }).deleteAndCount();
    tally.removed += await this.prisma.orm.public.UserAutomationPreference.where({
      userId,
    }).deleteAndCount();
    tally.removed += await this.prisma.orm.public.UserEmailSignature.where({
      userId,
    }).deleteAndCount();
    tally.removed += await this.prisma.orm.public.UserEmailTemplate.where({
      userId,
    }).deleteAndCount();
    tally.removed += await this.prisma.orm.public.FileDeliveryReceipt.where({
      userId,
    }).deleteAndCount();
    tally.removed += await this.prisma.orm.public.WorkspaceConnectorGrant.where({
      userId,
    }).deleteAndCount();
    tally.removed += await this.prisma.orm.public.WorkspaceConnectorGrantAuditLog.where({
      granteeUserId: userId,
    }).deleteAndCount();
    return tally;
  }

  /**
   * Rows that stay because they are shared configuration or other people's records keep no trace of
   * the user: a nullable `createdBy`/`reviewedBy` becomes null, a required one the placeholder.
   */
  async detachUserReferences(userId: string, placeholder: string): Promise<number> {
    const results = [
      await this.prisma.orm.public.AiActionPolicy.where({ createdBy: userId }).updateAndCount({
        createdBy: null,
      }),
      await this.prisma.orm.public.SuggestionTriggerRule.where({
        createdBy: userId,
      }).updateAndCount({ createdBy: null }),
      await this.prisma.orm.public.WorkspaceAction.where({ reviewedBy: userId }).updateAndCount({
        reviewedBy: null,
      }),
      await this.prisma.orm.public.WorkspaceProviderAppConfig.where({
        createdBy: userId,
      }).updateAndCount({ createdBy: placeholder }),
      await this.prisma.orm.public.WorkspaceConnectorGrant.where({
        grantedBy: userId,
      }).updateAndCount({ grantedBy: placeholder }),
      await this.prisma.orm.public.WorkspaceConnectorGrantAuditLog.where({
        grantedBy: userId,
      }).updateAndCount({ grantedBy: placeholder }),
      await this.prisma.orm.public.WorkspaceConnectorGrantAuditLog.where({
        revokedBy: userId,
      }).updateAndCount({ revokedBy: placeholder }),
    ];
    return results.reduce((total, count) => total + count, 0);
  }

  /**
   * Reads a page of ids, deletes exactly those, and repeats until a page comes back short. Reaching
   * the iteration cap marks the tally incomplete: the service turns that into a failure, so a
   * half-finished purge is retried by the broker instead of being reported as done.
   */
  private async drain(
    tally: PurgeTally,
    findIds: (take: number) => PromiseLike<IdRow[]>,
    deleteIds: (ids: string[]) => PromiseLike<number>,
  ): Promise<void> {
    for (let iteration = 0; iteration < ACCOUNT_DELETION_MAX_ITERATIONS; iteration += 1) {
      const rows = await findIds(ACCOUNT_DELETION_BATCH_SIZE);
      if (rows.length === 0) return;
      tally.removed += await deleteIds(rows.map((row) => row.id));
      if (rows.length < ACCOUNT_DELETION_BATCH_SIZE) return;
    }
    tally.complete = false;
  }
}
