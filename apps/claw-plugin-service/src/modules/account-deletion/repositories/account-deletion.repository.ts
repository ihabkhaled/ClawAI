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
    return this.prisma.$transaction(async (tx) => {
      const installs = await tx.pluginInstall.findMany({
        where: { userId },
        select: { pluginId: true },
      });
      const credentials = await tx.pluginCredential.deleteMany({ where: { userId } });
      const consents = await tx.pluginToolConsent.deleteMany({ where: { install: { userId } } });
      const invocations = await tx.pluginInvocation.deleteMany({ where: { userId } });
      const removed = await tx.pluginInstall.deleteMany({ where: { userId } });
      await tx.pluginConsentRequest.deleteMany({ where: { userId } });
      await tx.pluginChatConsent.deleteMany({ where: { userId } });
      await tx.pluginConnectRequest.deleteMany({ where: { userId } });
      await tx.pluginRunClaim.deleteMany({ where: { userId } });
      await tx.pluginOAuthState.deleteMany({ where: { userId } });
      await tx.mcpServerCredential.deleteMany({ where: { userId } });
      const servers = await tx.mcpServer.deleteMany({ where: { ownerUserId: userId } });
      await tx.importedPlugin.deleteMany({ where: { userId } });
      await tx.pluginImportDraft.deleteMany({ where: { userId } });
      await tx.pluginImportAudit.deleteMany({ where: { userId } });
      for (const pluginId of new Set(installs.map((install) => install.pluginId))) {
        await tx.pluginCatalogEntry.updateMany({
          where: { id: pluginId, installCount: { gt: 0 } },
          data: { installCount: { decrement: 1 } },
        });
      }
      return {
        installs: removed.count,
        credentials: credentials.count,
        consents: consents.count,
        invocations: invocations.count,
        servers: servers.count,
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
      const rows = await this.prisma.pluginInvocation.findMany({
        where: { userId },
        select: { id: true },
        take: batchSize,
      });
      if (rows.length === 0) return { removed, complete: true };
      const { count } = await this.prisma.pluginInvocation.deleteMany({
        where: { userId, id: { in: rows.map((row) => row.id) } },
      });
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
    await this.prisma.$transaction([
      this.prisma.pluginAdminAudit.updateMany({
        where: { actorId: userId },
        data: { actorId: placeholder },
      }),
      this.prisma.pluginHostRule.updateMany({
        where: { createdBy: userId },
        data: { createdBy: placeholder },
      }),
      this.prisma.mcpServer.updateMany({
        where: { decidedBy: userId },
        data: { decidedBy: null },
      }),
      this.prisma.pluginSetting.updateMany({
        where: { updatedBy: userId },
        data: { updatedBy: null },
      }),
    ]);
  }
}
