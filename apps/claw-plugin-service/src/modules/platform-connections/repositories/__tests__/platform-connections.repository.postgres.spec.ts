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
import { PlatformConnectionsRepository } from '../platform-connections.repository';

describe.skipIf(!specDatabaseUrl)('PlatformConnectionsRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let repository: PlatformConnectionsRepository;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new PlatformConnectionsRepository(prisma);
  });

  afterAll(async () => close());

  const connected = async (): Promise<{
    userId: string;
    installId: string;
    slug: string;
    entryId: string;
  }> => {
    const userId = uid('user');
    const catalog = await catalogRow(prisma, { tools: ['read'] });
    const installId = await installRow(prisma, userId, catalog);
    return { userId, installId, slug: catalog.slug, entryId: catalog.entryId };
  };

  const chatGrant = (userId: string, installId: string, toolName: string): Promise<unknown> =>
    prisma.orm.public.PluginChatConsent.create({
      userId,
      conversationId: uid('chat'),
      targetKey: installId,
      pluginSlug: 'p',
      toolName,
      riskLevel: 'WRITE',
      expiresAt: new Date('2027-01-01'),
    });

  const grantNames = async (userId: string): Promise<string[]> =>
    (await prisma.orm.public.PluginChatConsent.where({ userId }).all())
      .map((row) => row.toolName)
      .sort();

  it('lists connectable platforms with switched off tools and the owner installs', async () => {
    const { userId, installId, slug } = await connected();

    const entry = (await repository.findConnectable(10_000)).find((row) => row.slug === slug);
    expect(entry).toMatchObject({ manifest: { slug }, disabledTools: [] });
    expect(await repository.findOwnedInstalls(userId, 10)).toMatchObject([
      { installId, slug, hasCredential: false, consents: [], permissions: [] },
    ]);
    expect((await repository.findOwnedInstall(userId, slug))?.installId).toBe(installId);
    expect(await repository.findOwnedInstall(uid('user'), slug)).toBeNull();
    await prisma.orm.public.PluginOAuthApp.create({
      name: uid('app'),
      clientId: 'c',
      createdBy: 'a',
      updatedBy: 'a',
    }).then((app) => prisma.orm.public.PluginOAuthAppSlug.create({ slug, appId: app.id }));
    expect(await repository.slugsWithApp()).toContain(slug);
  });

  it('writes a tool rule with its grant, and a stricter one removes both', async () => {
    const { userId, installId, slug } = await connected();
    const base = {
      userId,
      installId,
      toolName: 'read',
      risk: null,
      toolRisk: RiskLevel.READ,
      confirmedDestructive: false,
    };
    await chatGrant(userId, installId, 'read');
    await chatGrant(userId, installId, 'keep');

    await repository.savePermission({ ...base, permission: ToolPermission.ALWAYS });
    const allowed = await repository.findOwnedInstall(userId, slug);
    expect(allowed?.permissions).toEqual([
      {
        toolName: 'read',
        risk: null,
        permission: ToolPermission.ALWAYS,
        grantedRisk: RiskLevel.READ,
      },
    ]);
    expect(allowed?.consents).toEqual([
      { toolName: 'read', level: RiskLevel.READ, confirmedDestructive: false },
    ]);
    expect(await grantNames(userId)).toEqual(['keep', 'read']);

    await repository.savePermission({ ...base, permission: ToolPermission.ASK });
    const asked = await repository.findOwnedInstall(userId, slug);
    expect(asked?.permissions).toMatchObject([{ permission: ToolPermission.ASK }]);
    expect(asked?.consents).toEqual([]);
    expect(await grantNames(userId)).toEqual(['keep']);
  });

  it('writes a class rule, and Ask for a class needs no row', async () => {
    const { userId, installId, slug } = await connected();
    const base = {
      userId,
      installId,
      toolName: null,
      risk: RiskLevel.WRITE,
      toolRisk: null,
      confirmedDestructive: false,
    };
    await chatGrant(userId, installId, 'write');

    await repository.savePermission({ ...base, permission: ToolPermission.NEVER });
    expect((await repository.findOwnedInstall(userId, slug))?.permissions).toMatchObject([
      { risk: RiskLevel.WRITE, permission: ToolPermission.NEVER, grantedRisk: null },
    ]);
    expect(await grantNames(userId)).toEqual([]);
    await chatGrant(userId, installId, 'write');
    await repository.savePermission({ ...base, risk: null, permission: ToolPermission.ASK });
    expect(await grantNames(userId)).toEqual([]);
    await repository.savePermission({ ...base, permission: ToolPermission.ASK });
    expect((await repository.findOwnedInstall(userId, slug))?.permissions).toEqual([]);
  });

  it('deletes only the owner install, with its chat grants, and lowers the count', async () => {
    const { userId, installId, entryId } = await connected();
    await prisma.orm.public.PluginCatalogEntry.where({ id: entryId }).updateAndCount({
      installCount: 1,
    });
    await chatGrant(userId, installId, 'read');
    const count = async (): Promise<number | undefined> =>
      (await prisma.orm.public.PluginCatalogEntry.where({ id: entryId }).first())?.installCount;

    expect(await repository.deleteInstall(uid('user'), installId)).toBe(false);
    expect(await repository.deleteInstall(userId, installId)).toBe(true);
    expect(await repository.deleteInstall(userId, installId)).toBe(false);
    expect(await count()).toBe(0);
    expect(await grantNames(userId)).toEqual([]);
  });
});
