import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { RiskLevel } from '../../../../common/enums/risk-level.enum';
import { ToolPermission } from '../../../../common/enums/tool-permission.enum';
import {
  catalogRow,
  installRow,
  uid,
} from '../../../../infrastructure/database/prisma/__tests__/support/plugin-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { AgentToolsRepository } from '../agent-tools.repository';

describe.skipIf(!specDatabaseUrl)('AgentToolsRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let repository: AgentToolsRepository;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new AgentToolsRepository(prisma);
  });

  afterAll(async () => close());

  it('reads only the caller installs, with their rules, listed tools and switched off tools', async () => {
    const userId = uid('user');
    const catalog = await catalogRow(prisma, { tools: ['read', 'write'] });
    await prisma.orm.public.PluginTool.where({
      versionId: catalog.versionId,
      name: 'write',
    }).updateAndCount({ disabledByAdmin: true });
    const installId = await installRow(prisma, userId, catalog);
    await installRow(prisma, uid('user'), catalog);
    await prisma.orm.public.PluginToolPermission.create({
      userId,
      installId,
      risk: 'WRITE',
      permission: 'NEVER',
    });
    await prisma.orm.public.PluginInstallTool.create({
      installId,
      name: 'vendor',
      localName: 'local',
      title: 't',
      description: 'd',
      inputSchema: { type: 'object' },
      schemaHash: 'h',
      riskLevel: 'READ',
    });

    const installs = await repository.findInstalls(userId, 10);

    expect(installs).toEqual([
      {
        installId,
        enabled: true,
        slug: catalog.slug,
        catalogStatus: 'PUBLISHED',
        globallyEnabled: true,
        manifest: { slug: catalog.slug },
        disabledTools: ['write'],
        hasCredential: false,
        permissions: [{ toolName: null, risk: RiskLevel.WRITE, permission: ToolPermission.NEVER }],
        installTools: [
          {
            name: 'vendor',
            localName: 'local',
            title: 't',
            description: 'd',
            inputSchema: { type: 'object' },
            riskLevel: RiskLevel.READ,
          },
        ],
      },
    ]);
  });
});
