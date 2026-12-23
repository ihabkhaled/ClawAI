import { Injectable } from '@nestjs/common';

import { InstallStatus } from '../../../common/enums/install-status.enum';
import { RiskLevel } from '../../../common/enums/risk-level.enum';
import { ToolPermission } from '../../../common/enums/tool-permission.enum';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { AgentInstallRecord } from '../types/agent-tools.types';

/** Reads the caller's installs for the tool list. Always `where { userId }`: nobody else's row can come back. */
@Injectable()
export class AgentToolsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findInstalls(userId: string, limit: number): Promise<AgentInstallRecord[]> {
    const rows = await this.prisma.pluginInstall.findMany({
      where: { userId },
      select: {
        id: true,
        status: true,
        plugin: { select: { slug: true, status: true, globallyEnabled: true } },
        version: {
          select: { manifest: true, tools: { select: { name: true, disabledByAdmin: true } } },
        },
        credential: { select: { kind: true } },
        permissions: { select: { toolName: true, risk: true, permission: true } },
        installTools: {
          select: {
            name: true,
            localName: true,
            title: true,
            description: true,
            inputSchema: true,
            riskLevel: true,
          },
        },
      },
      orderBy: [{ installedAt: 'desc' }, { id: 'asc' }],
      take: limit,
    });
    return rows.map((row) => ({
      installId: row.id,
      enabled: row.status === InstallStatus.ENABLED,
      slug: row.plugin.slug,
      catalogStatus: row.plugin.status,
      globallyEnabled: row.plugin.globallyEnabled,
      manifest: row.version.manifest,
      disabledTools: row.version.tools.filter((tool) => tool.disabledByAdmin).map((t) => t.name),
      hasCredential: row.credential !== null,
      permissions: row.permissions.map((rule) => ({
        toolName: rule.toolName,
        risk: rule.risk === null ? null : RiskLevel[rule.risk],
        permission: ToolPermission[rule.permission],
      })),
      installTools: row.installTools.map((tool) => ({
        ...tool,
        riskLevel: RiskLevel[tool.riskLevel],
      })),
    }));
  }
}
