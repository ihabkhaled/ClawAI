import { withRelation } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { AuthKind } from '../../../common/enums/auth-kind.enum';
import { CatalogStatus } from '../../../common/enums/catalog-status.enum';
import { InstallStatus } from '../../../common/enums/install-status.enum';
import { RiskLevel } from '../../../common/enums/risk-level.enum';
import { ToolPermission } from '../../../common/enums/tool-permission.enum';
import { RuntimeKind } from '../../../common/enums/runtime-kind.enum';
import { ServerState } from '../../../common/enums/server-status.enum';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  INSTALL_TARGET_COLUMNS,
  TARGET_INSTALL_TOOL_COLUMNS,
  TARGET_PERMISSION_COLUMNS,
} from '../constants/target-query.constants';
import { type InstallTargetRecord, type ServerTargetRecord } from '../types/target-record.types';

/** Reads what a call needs about its target. Always `where { id, owner }`: another user's id finds nothing. */
@Injectable()
export class InvokeTargetsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findInstall(userId: string, installId: string): Promise<InstallTargetRecord | null> {
    const found = await this.prisma.orm.public.PluginInstall.where({ id: installId, userId })
      .select(...INSTALL_TARGET_COLUMNS)
      .include('plugin', (plugin) => plugin.select('slug', 'status', 'globallyEnabled'))
      .include('version', (version) =>
        version
          .select('runtimeKind', 'manifest')
          .include('tools', (tools) => tools.select('name', 'disabledByAdmin')),
      )
      .include('credential', (credential) => credential.select('kind', 'headerName', 'ciphertext'))
      .include('consents', (consents) => consents.select('toolName', 'level'))
      .include('permissions', (permissions) => permissions.select(...TARGET_PERMISSION_COLUMNS))
      .include('installTools', (installTools) =>
        installTools.select(...TARGET_INSTALL_TOOL_COLUMNS),
      )
      .first();
    if (found === null) return null;
    const row = withRelation(withRelation(found, 'plugin'), 'version');
    return {
      installId: row.id,
      pluginId: row.pluginId,
      status: InstallStatus[row.status],
      settings: row.settings,
      slug: row.plugin.slug,
      catalogStatus: CatalogStatus[row.plugin.status],
      globallyEnabled: row.plugin.globallyEnabled,
      runtimeKind: RuntimeKind[row.version.runtimeKind],
      manifest: row.version.manifest,
      disabledTools: row.version.tools
        .filter((tool) => tool.disabledByAdmin)
        .map((tool) => tool.name),
      credential:
        row.credential === null
          ? null
          : {
              kind: AuthKind[row.credential.kind],
              headerName: row.credential.headerName,
              ciphertext: row.credential.ciphertext,
            },
      consents: row.consents.map((consent) => ({
        toolName: consent.toolName,
        level: RiskLevel[consent.level],
      })),
      permissions: row.permissions.map((rule) => ({
        toolName: rule.toolName,
        risk: rule.risk === null ? null : RiskLevel[rule.risk],
        grantedRisk: rule.grantedRisk === null ? null : RiskLevel[rule.grantedRisk],
        permission: ToolPermission[rule.permission],
      })),
      installTools: row.installTools.map((tool) => ({
        ...tool,
        riskLevel: RiskLevel[tool.riskLevel],
      })),
    };
  }

  async findServer(
    userId: string,
    serverId: string,
    localToolName: string,
  ): Promise<ServerTargetRecord | null> {
    const row = await this.prisma.orm.public.McpServer.where({ id: serverId, ownerUserId: userId })
      .select(
        'id',
        'ownerUserId',
        'slug',
        'url',
        'authKind',
        'status',
        'failureCount',
        'breakerOpenedAt',
      )
      .include('tools', (tools) =>
        tools
          .where({ localName: localToolName })
          .select(
            'name',
            'localName',
            'description',
            'inputSchema',
            'riskLevel',
            'enabled',
            'consentGranted',
          ),
      )
      .first();
    if (row === null) return null;
    const tool = row.tools.at(0);
    return {
      serverId: row.id,
      ownerUserId: row.ownerUserId,
      slug: row.slug,
      url: row.url,
      authKind: AuthKind[row.authKind],
      status: ServerState[row.status],
      failureCount: row.failureCount,
      breakerOpenedAt: row.breakerOpenedAt,
      tool: tool === undefined ? null : { ...tool, riskLevel: RiskLevel[tool.riskLevel] },
    };
  }
}
