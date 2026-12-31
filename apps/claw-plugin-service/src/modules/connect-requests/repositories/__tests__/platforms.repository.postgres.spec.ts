import { afterAll, beforeAll, describe, expect, it } from 'vitest';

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
import { ConnectSettingsRepository } from '../connect-settings.repository';
import { PlatformsRepository } from '../platforms.repository';

describe.skipIf(!specDatabaseUrl)('PlatformsRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let close: () => Promise<void>;
  let repository: PlatformsRepository;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new PlatformsRepository(prisma);
  });

  afterAll(async () => close());

  it('offers published entries only, featured first', async () => {
    const prefix = uid('p');
    const plain = await catalogRow(prisma, { slug: `${prefix}-a` });
    const featured = await catalogRow(prisma, { slug: `${prefix}-b`, featured: true });
    const draft = await catalogRow(prisma, { slug: `${prefix}-c`, published: false });

    const slugs = (await repository.listAvailable(10_000))
      .map((entry) => entry.slug)
      .filter((slug) => slug.startsWith(prefix));

    expect(slugs).toEqual([featured.slug, plain.slug]);
    expect(await repository.findAvailable(plain.slug)).toMatchObject({
      id: plain.entryId,
      manifest: { slug: plain.slug },
      currentVersionId: plain.versionId,
    });
    expect(await repository.findAvailable(draft.slug)).toBeNull();
  });

  it('reads the caller installs and which slugs have a sign-in app', async () => {
    const userId = uid('user');
    const catalog = await catalogRow(prisma);
    const installId = await installRow(prisma, userId, catalog);

    expect(await repository.installsOf(userId)).toEqual([
      { id: installId, slug: catalog.slug, enabled: true, hasCredential: false },
    ]);
    const app = await prisma.orm.public.PluginOAuthApp.create({
      name: uid('app'),
      clientId: 'c',
      createdBy: 'a',
      updatedBy: 'a',
    });
    await prisma.orm.public.PluginOAuthAppSlug.create({ slug: catalog.slug, appId: app.id });

    expect([...(await repository.slugsWithOAuthApp([catalog.slug, uid('none')]))]).toEqual([
      catalog.slug,
    ]);
    expect((await repository.slugsWithOAuthApp([])).size).toBe(0);
  });

  it('reads the settings asked for', async () => {
    const key = uid('key');
    await prisma.orm.public.PluginSetting.create({ key, value: { n: 1 } });

    expect(await new ConnectSettingsRepository(prisma).findByKeys([key, uid('key')])).toEqual([
      { key, value: { n: 1 } },
    ]);
  });
});
