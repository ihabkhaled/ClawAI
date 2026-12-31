import { withRelation } from '@claw/shared-utilities';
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
    const rows = await this.prisma.orm.public.PluginInstall.where({ userId })
      .select('id', 'status')
      .include('plugin', (plugin) => plugin.select('slug', 'status', 'globallyEnabled'))
      .include('version', (version) =>
        version
          .select('manifest')
          .include('tools', (tools) => tools.select('name', 'disabledByAdmin')),
      )
      .include('credential', (credential) => credential.select('kind'))
      .include('permissions', (permissions) => permissions.select('toolName', 'risk', 'permission'))
      .include('installTools', (installTools) =>
        installTools.select(
          'name',
          'localName',
          'title',
          'description',
          'inputSchema',
          'riskLevel',
        ),
      )
      .orderBy([(install) => install.installedAt.desc(), (install) => install.id.asc()])
      .limit(limit)
      .all();
    return rows
      .map((install) => withRelation(withRelation(install, 'plugin'), 'version'))
      .map((row) => ({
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
