import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type AccountDeletionCounts, type InvocationPurge } from '../types/account-deletion.types';

@Injectable()
export class AccountDeletionRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Removes everything the plugin service holds for one user, in one transaction: credentials,
   * consents, installs and the invocation audit. Running it again finds nothing, so a redelivered
   * event is harmless. Install counts on the catalog entries are brought back down.
   */
  async deleteAllForUser(userId: string): Promise<AccountDeletionCounts> {
    return this.prisma.transaction(async (tx) => {
      const installs = await tx.orm.public.PluginInstall.where({ userId }).select('pluginId').all();
      const credentials = await tx.orm.public.PluginCredential.where({ userId }).deleteAndCount();
      const consents = await tx.orm.public.PluginToolConsent.where((consent) =>
        consent.install.some({ userId }),
      ).deleteAndCount();
      const invocations = await tx.orm.public.PluginInvocation.where({ userId }).deleteAndCount();
      const removed = await tx.orm.public.PluginInstall.where({ userId }).deleteAndCount();
      await tx.orm.public.PluginConsentRequest.where({ userId }).deleteAndCount();
      await tx.orm.public.PluginChatConsent.where({ userId }).deleteAndCount();
      await tx.orm.public.PluginConnectRequest.where({ userId }).deleteAndCount();
      await tx.orm.public.PluginRunClaim.where({ userId }).deleteAndCount();
      await tx.orm.public.PluginOAuthState.where({ userId }).deleteAndCount();
      await tx.orm.public.McpServerCredential.where({ userId }).deleteAndCount();
      const servers = await tx.orm.public.McpServer.where({ ownerUserId: userId }).deleteAndCount();
      await tx.orm.public.ImportedPlugin.where({ userId }).deleteAndCount();
      await tx.orm.public.PluginImportDraft.where({ userId }).deleteAndCount();
      await tx.orm.public.PluginImportAudit.where({ userId }).deleteAndCount();
      for (const pluginId of new Set(installs.map((install) => install.pluginId))) {
        await tx.orm.public.PluginCatalogEntry.where({ id: pluginId })
          .where((entry) => entry.installCount.gt(0))
          .updateAndCount((entry, { fns }) => ({
            installCount: fns.subtract(entry.installCount, 1),
          }));
      }
      return {
        installs: removed,
        credentials,
        consents,
        invocations,
        servers,
      };
    });
  }

  /**
   * The audit trail of a heavy user is deleted in bounded batches before the transaction above, so no
   * single statement holds a table for long. Reports how many rows it removed and whether `maxBatches`
   * batches were enough; the service throws when not, so the broker delivers the event again.
   */
  async deleteInvocationsInBatches(
    userId: string,
    batchSize: number,
    maxBatches: number,
  ): Promise<InvocationPurge> {
    let removed = 0;
    for (let batch = 0; batch < maxBatches; batch += 1) {
      const rows = await this.prisma.orm.public.PluginInvocation.where({ userId })
        .select('id')
        .limit(batchSize)
        .all();
      if (rows.length === 0) return { removed, complete: true };
      const count = await this.prisma.orm.public.PluginInvocation.where({ userId })
        .where((invocation) => invocation.id.in(rows.map((row) => row.id)))
        .deleteAndCount();
      removed += count;
    }
    return { removed, complete: false };
  }

  /**
   * An administrator who is deleted must not stay named on what they did to OTHER people's data: the
   * audit trail, the host rules they wrote, the servers they decided and the settings they last changed. Nothing is removed (those rows are the platform's); the name becomes
   * `placeholder`, a random id made for this deletion that nothing maps back, or null where the column
   * allows it. A second run matches nothing.
   */
  async anonymiseAdminReferences(userId: string, placeholder: string): Promise<void> {
    await this.prisma.transaction(async (tx) => {
      await tx.orm.public.PluginAdminAudit.where({ actorId: userId }).updateAndCount({
        actorId: placeholder,
      });
      await tx.orm.public.PluginHostRule.where({ createdBy: userId }).updateAndCount({
        createdBy: placeholder,
      });
      await tx.orm.public.McpServer.where({ decidedBy: userId }).updateAndCount({
        decidedBy: null,
      });
      await tx.orm.public.PluginSetting.where({ updatedBy: userId }).updateAndCount({
        updatedBy: null,
      });
    });
  }
}
