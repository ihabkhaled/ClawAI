import { Injectable } from '@nestjs/common';

import { CatalogSource } from '../../../common/enums/catalog-source.enum';
import { CatalogStatus } from '../../../common/enums/catalog-status.enum';
import { RiskLevel } from '../../../common/enums/risk-level.enum';
import { ToolPermission } from '../../../common/enums/tool-permission.enum';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  type ConnectableEntryRecord,
  type OwnedInstallRecord,
} from '../types/platform-connections.types';

/** Reads and writes for the connections screen. Every install query is `where { userId }`. */
@Injectable()
export class PlatformConnectionsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Published, switched-on curated platforms, with the tools of their current version. */
  async findConnectable(limit: number): Promise<ConnectableEntryRecord[]> {
    const entries = await this.prisma.pluginCatalogEntry.findMany({
      where: {
        source: CatalogSource.CURATED_MCP,
        status: CatalogStatus.PUBLISHED,
        globallyEnabled: true,
        deletedAt: null,
      },
      orderBy: [{ slug: 'asc' }],
      take: limit,
    });
    const ids = entries.flatMap((entry) =>
      entry.currentVersionId === null ? [] : [entry.currentVersionId],
    );
    const versions = await this.prisma.pluginVersion.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        manifest: true,
        tools: { select: { name: true, disabledByAdmin: true } },
      },
    });
    const byId = new Map(versions.map((version) => [version.id, version]));
    return entries.flatMap((entry) => {
      const version = byId.get(entry.currentVersionId ?? '');
      return version === undefined
        ? []
        : [
            {
              id: entry.id,
              slug: entry.slug,
              category: entry.category,
              iconKey: entry.iconKey,
              translations: entry.translations,
              manifest: version.manifest,
              disabledTools: version.tools
                .filter((tool) => tool.disabledByAdmin)
                .map((tool) => tool.name),
            },
          ];
    });
  }

  async findOwnedInstalls(userId: string, limit: number): Promise<OwnedInstallRecord[]> {
    const rows = await this.prisma.pluginInstall.findMany({
      where: { userId, plugin: { source: CatalogSource.CURATED_MCP } },
      select: {
        id: true,
        pluginId: true,
        plugin: { select: { slug: true } },
        credential: { select: { id: true } },
        consents: { select: { toolName: true, level: true, confirmedDestructive: true } },
        permissions: {
          select: { toolName: true, risk: true, permission: true, grantedRisk: true },
        },
        installTools: { select: { localName: true, title: true, riskLevel: true } },
      },
      take: limit,
    });
    return rows.map((row) => this.toOwned(row));
  }

  async findOwnedInstall(userId: string, slug: string): Promise<OwnedInstallRecord | null> {
    const row = await this.prisma.pluginInstall.findFirst({
      where: { userId, plugin: { slug } },
      select: {
        id: true,
        pluginId: true,
        plugin: { select: { slug: true } },
        credential: { select: { id: true } },
        consents: { select: { toolName: true, level: true, confirmedDestructive: true } },
        permissions: {
          select: { toolName: true, risk: true, permission: true, grantedRisk: true },
        },
        installTools: { select: { localName: true, title: true, riskLevel: true } },
      },
    });
    return row === null ? null : this.toOwned(row);
  }

  /** Slugs an admin has registered an OAuth app for (the app's secret is never read here). */
  async slugsWithApp(): Promise<Set<string>> {
    const rows = await this.prisma.pluginOAuthAppSlug.findMany({ select: { slug: true } });
    return new Set(rows.map((row) => row.slug));
  }

  /** Replaces the rule for one tool or one risk class, and the matching stored grant, all or nothing. */
  async savePermission(input: {
    userId: string;
    installId: string;
    toolName: string | null;
    risk: RiskLevel | null;
    permission: ToolPermission;
    /** For a tool rule: the tool's own risk, so a consent row can be written for ALWAYS. */
    toolRisk: RiskLevel | null;
    confirmedDestructive: boolean;
  }): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const scope = input.toolName === null ? { risk: input.risk } : { toolName: input.toolName };
      await tx.pluginToolPermission.deleteMany({
        where: { installId: input.installId, userId: input.userId, ...scope },
      });
      if (input.toolName !== null) {
        await tx.pluginToolConsent.deleteMany({
          where: { installId: input.installId, toolName: input.toolName },
        });
      }
      if (input.permission !== ToolPermission.ALWAYS) {
        // A stricter setting also ends the "allow for this chat" grants that would still let the tool run.
        await tx.pluginChatConsent.deleteMany({
          where: {
            userId: input.userId,
            targetKey: input.installId,
            ...(input.toolName === null
              ? { riskLevel: input.risk ?? undefined }
              : { toolName: input.toolName }),
          },
        });
      }
      // A class set back to Ask is the default and needs no row. A single tool set to Ask does: it has to
      // win over a class set to Always.
      if (input.permission === ToolPermission.ASK && input.toolName === null) return;
      await tx.pluginToolPermission.create({
        data: {
          userId: input.userId,
          installId: input.installId,
          toolName: input.toolName,
          risk: input.risk,
          permission: input.permission,
          // What the tool's risk was when the user allowed it, so a later re-curation asks again.
          grantedRisk:
            input.permission === ToolPermission.ALWAYS && input.toolName !== null
              ? input.toolRisk
              : null,
        },
      });
      if (
        input.permission === ToolPermission.ALWAYS &&
        input.toolName !== null &&
        input.toolRisk !== null
      ) {
        // The same stored grant the consent card writes, so the invoke path needs no second reader.
        await tx.pluginToolConsent.create({
          data: {
            installId: input.installId,
            toolName: input.toolName,
            level: input.toolRisk,
            confirmedDestructive: input.confirmedDestructive,
          },
        });
      }
    });
  }

  /**
   * Deletes the install (credential, consents, permissions and listed tools cascade). A "this chat" grant has no
   * foreign key to the install (its `targetKey` is the install id), so it is removed here, in the same transaction.
   */
  async deleteInstall(userId: string, installId: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const install = await tx.pluginInstall.findFirst({
        where: { id: installId, userId },
        select: { pluginId: true },
      });
      if (install === null) return false;
      await tx.pluginInstall.delete({ where: { id: installId } });
      await tx.pluginChatConsent.deleteMany({ where: { userId, targetKey: installId } });
      await tx.pluginCatalogEntry.updateMany({
        where: { id: install.pluginId, installCount: { gt: 0 } },
        data: { installCount: { decrement: 1 } },
      });
      return true;
    });
  }

  private toOwned(row: {
    id: string;
    pluginId: string;
    plugin: { slug: string };
    credential: { id: string } | null;
    consents: Array<{ toolName: string; level: string; confirmedDestructive: boolean }>;
    permissions: Array<{
      toolName: string | null;
      risk: string | null;
      permission: string;
      grantedRisk: string | null;
    }>;
    installTools: Array<{ localName: string; title: string; riskLevel: string }>;
  }): OwnedInstallRecord {
    return {
      installId: row.id,
      pluginId: row.pluginId,
      slug: row.plugin.slug,
      hasCredential: row.credential !== null,
      consents: row.consents.map((consent) => ({
        toolName: consent.toolName,
        level: RiskLevel[consent.level as keyof typeof RiskLevel],
        confirmedDestructive: consent.confirmedDestructive,
      })),
      permissions: row.permissions.map((rule) => ({
        toolName: rule.toolName,
        risk: rule.risk === null ? null : RiskLevel[rule.risk as keyof typeof RiskLevel],
        permission: ToolPermission[rule.permission as keyof typeof ToolPermission],
        grantedRisk:
          rule.grantedRisk === null ? null : RiskLevel[rule.grantedRisk as keyof typeof RiskLevel],
      })),
      // The local name is what the user sees and sets permissions by; the vendor's own name stays in the table.
      installTools: row.installTools.map((tool) => ({
        name: tool.localName,
        title: tool.title,
        riskLevel: RiskLevel[tool.riskLevel as keyof typeof RiskLevel],
      })),
    };
  }
}
