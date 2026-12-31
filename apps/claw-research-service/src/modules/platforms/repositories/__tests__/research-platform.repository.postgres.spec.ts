import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PlatformAccessMethod, PlatformCategory } from '../../../../generated/prisma';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { ResearchPlatformRepository } from '../research-platform.repository';

describe.skipIf(!specDatabaseUrl)('ResearchPlatformRepository on PostgreSQL', () => {
  let repo: ResearchPlatformRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    const database = connectSpecDatabase();
    repo = new ResearchPlatformRepository(database.prisma);
    close = database.close;
  });
  afterAll(async () => close());

  const row = (slug: string, priority: number, enabled = true) => ({
    slug,
    name: slug,
    category: PlatformCategory.NEWS,
    accessMethod: PlatformAccessMethod.SITE_SEARCH,
    domains: ['a.example', 'b.example'],
    priority,
    enabled,
  });

  it('adds only new slugs, orders by priority and hides disabled ones from a run', async () => {
    const [late, early, off] = [`p-${randomUUID()}`, `p-${randomUUID()}`, `p-${randomUUID()}`];
    expect(await repo.createMissing([row(late, 20), row(off, 1, false)])).toBe(2);
    expect(await repo.createMissing([row(late, 1), row(early, 10)])).toBe(1);
    const mine = [late, early, off];
    const slugs = (rows: Array<{ slug: string }>): string[] =>
      rows.map((found) => found.slug).filter((slug) => mine.includes(slug));

    expect(slugs(await repo.findEnabled())).toEqual([early, late]);
    expect(slugs(await repo.list())).toEqual([off, early, late]);
    expect(await repo.listSlugs()).toEqual(expect.arrayContaining(mine));
    expect((await repo.findBySlug(late))?.priority).toBe(20);
  });

  it('refuses a second row with the same slug, changes and deletes one by id', async () => {
    const slug = `p-${randomUUID()}`;
    const made = await repo.create(row(slug, 5));
    await expect(repo.create(row(slug, 5))).rejects.toThrow();

    await repo.update(made.id, { notes: 'kept', enabled: false });
    expect(await repo.findById(made.id)).toMatchObject({
      notes: 'kept',
      enabled: false,
      domains: ['a.example', 'b.example'],
    });
    expect((await repo.delete(made.id)).slug).toBe(slug);
    expect(await repo.findById(made.id)).toBeNull();
    await expect(repo.delete(made.id)).rejects.toThrow('ResearchPlatform');
    await expect(repo.update(made.id, { notes: 'x' })).rejects.toThrow('ResearchPlatform');
  });
});
