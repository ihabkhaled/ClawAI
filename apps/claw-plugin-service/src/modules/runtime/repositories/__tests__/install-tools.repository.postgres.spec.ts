import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { RiskLevel } from '../../../../common/enums/risk-level.enum';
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
import { type InstallToolWrite } from '../../types/install-tools.types';
import { InstallToolsRepository } from '../install-tools.repository';

describe.skipIf(!specDatabaseUrl)('InstallToolsRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let repository: InstallToolsRepository;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new InstallToolsRepository(prisma);
  });

  afterAll(async () => close());

  const tool = (localName: string, schemaHash = 'h'): InstallToolWrite => ({
    name: localName,
    localName,
    title: 't',
    description: 'd',
    inputSchema: { type: 'object' },
    schemaHash,
    riskLevel: RiskLevel.WRITE,
  });

  it('replaces the list for its owner and withdraws grants of changed tools, never a Never', async () => {
    const userId = uid('user');
    const installId = await installRow(prisma, userId, await catalogRow(prisma));
    expect(await repository.replace(uid('user'), installId, [tool('a')], [])).toBe(false);
    expect(await repository.replace(userId, installId, [tool('a'), tool('b')], [])).toBe(true);
    for (const [toolName, permission] of [
      ['a', 'ALWAYS'],
      ['b', 'NEVER'],
    ] as const) {
      await prisma.orm.public.PluginToolPermission.create({
        userId,
        installId,
        toolName,
        permission,
      });
      await prisma.orm.public.PluginToolConsent.create({ installId, toolName, level: 'WRITE' });
      await prisma.orm.public.PluginChatConsent.create({
        userId,
        conversationId: 'chat',
        targetKey: installId,
        pluginSlug: 'p',
        toolName,
        riskLevel: 'WRITE',
        expiresAt: new Date('2027-01-01'),
      });
    }

    await repository.replace(userId, installId, [tool('a', 'h2')], ['a', 'b']);

    expect(await repository.hashesOf(userId, installId)).toEqual(new Map([['a', 'h2']]));
    expect((await repository.hashesOf(uid('user'), installId)).size).toBe(0);
    expect(await prisma.orm.public.PluginToolConsent.where({ installId }).all()).toEqual([]);
    expect(await prisma.orm.public.PluginChatConsent.where({ userId }).all()).toEqual([]);
    expect(await prisma.orm.public.PluginToolPermission.where({ installId }).all()).toMatchObject([
      { toolName: 'b', permission: 'NEVER' },
    ]);
    await repository.replace(userId, installId, [], []);
    expect((await repository.hashesOf(userId, installId)).size).toBe(0);
  });
});
