import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type InstallToolWrite } from '../types/install-tools.types';

/** The tools one user's own connection listed. Always reached through an install the caller owns. */
@Injectable()
export class InstallToolsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The schema hash of each listed tool, keyed by the local name that grants and permissions use. */
  async hashesOf(userId: string, installId: string): Promise<Map<string, string>> {
    const rows = await this.prisma.pluginInstallTool.findMany({
      where: { installId, install: { userId } },
      select: { localName: true, schemaHash: true },
    });
    return new Map(rows.map((row) => [row.localName, row.schemaHash]));
  }

  /**
   * Replaces the listed tools. A tool that vanished or whose definition changed also loses its standing
   * grants, so "always allow" never carries over to a tool that now does something else.
   */
  async replace(
    userId: string,
    installId: string,
    tools: readonly InstallToolWrite[],
    revokeFor: readonly string[],
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const owned = await tx.pluginInstall.findFirst({
        where: { id: installId, userId },
        select: { id: true },
      });
      if (owned === null) return false;
      await tx.pluginInstallTool.deleteMany({ where: { installId } });
      if (tools.length > 0) {
        await tx.pluginInstallTool.createMany({
          data: tools.map((tool) => ({
            installId,
            name: tool.name,
            localName: tool.localName,
            title: tool.title,
            description: tool.description,
            inputSchema: tool.inputSchema as never,
            schemaHash: tool.schemaHash,
            riskLevel: tool.riskLevel,
          })),
        });
      }
      if (revokeFor.length > 0) {
        const names = [...revokeFor];
        await tx.pluginToolConsent.deleteMany({ where: { installId, toolName: { in: names } } });
        // Only a grant is withdrawn. A tool the user set to Never stays blocked however the vendor changes it.
        await tx.pluginToolPermission.deleteMany({
          where: { installId, toolName: { in: names }, permission: 'ALWAYS' },
        });
        await tx.pluginChatConsent.deleteMany({
          where: { userId, targetKey: installId, toolName: { in: names } },
        });
      }
      return true;
    });
  }
}
