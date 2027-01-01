import type { Locale } from '@claw/shared-types';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  articleContent,
  PUBLIC_REVISION,
  seedPublic,
  seedPublication,
  seedRevision,
} from '../../../../infrastructure/database/prisma/__tests__/support/publication-rows';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';

import { PublicationTranslationsRepository } from '../publication-translations.repository';

describe.skipIf(!specDatabaseUrl)('PublicationTranslationsRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: PublicationTranslationsRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new PublicationTranslationsRepository(prisma);
  });

  afterAll(async () => close());

  const AR = 'ar' as Locale;
  // Published far ahead, so these are first in the newest-first due list.
  const publish = (publishedAt = new Date('2090-01-01')) =>
    seedPublic(prisma, { publishedAt }, { content: articleContent('Body text') });
  const target = (publicationId: string, revision = 1) => ({
    publicationId,
    locale: AR,
    sourceLocale: 'en' as Locale,
    revision,
  });
  const read = (id: string) => prisma.orm.public.ThreadPublicationTranslation.where({ id }).first();
  const done = { title: 'T', markdown: 'M', model: 'm' };
  const dueLocales = async (publicationId: string): Promise<string[]> =>
    (await repository.findDue(500))
      .filter((row) => row.publicationId === publicationId)
      .map((row) => row.locale);

  it('lists every other language as due, and drops the claimed one', async () => {
    const { id } = await publish();
    const before = await dueLocales(id);
    expect(before).toContain('ar');
    expect(before).not.toContain('en');

    const claimId = (await repository.claim(target(id)))!;
    expect(await repository.claim(target(id))).toBeNull();
    expect(await dueLocales(id)).toEqual(before.filter((locale) => locale !== 'ar'));
    expect(await read(claimId)).toMatchObject({ status: 'RUNNING', attempts: 1 });
  });

  it('completes only the running claim of that revision and serves it', async () => {
    const { id, slug } = await publish();
    const claimId = (await repository.claim(target(id)))!;
    await repository.touch(claimId, 1);

    expect(await repository.complete(claimId, 2, done)).toBe(false);
    expect(await repository.complete(claimId, 1, done)).toBe(true);
    expect(await repository.complete(claimId, 1, done)).toBe(false);
    expect(await repository.claim(target(id))).toBeNull();
    expect(await repository.listReadyLocales(id, 1)).toEqual(['ar']);
    expect(await repository.findReady(id, AR, 1)).toEqual({ title: 'T', markdown: 'M' });
    expect(await repository.findReady(id, 'fr' as Locale, 1)).toBeNull();
    expect(await repository.countTranslatedSitemap(AR)).toBeGreaterThanOrEqual(1);
    const listed = await repository.listTranslatedSitemap(AR, 0, 1000);
    const item = listed.find((row) => row.slug === slug);
    expect(item?.translatedAt).toBeInstanceOf(Date);
  });

  it('records a failure and counts the retry, restarting for a new revision', async () => {
    const { id } = await publish();
    const claimId = (await repository.claim(target(id)))!;
    await repository.fail(claimId, 1, 'x'.repeat(100));
    expect(await read(claimId)).toMatchObject({ status: 'FAILED', failureCode: 'x'.repeat(64) });

    expect(await repository.claim(target(id))).toBe(claimId);
    expect((await read(claimId))?.attempts).toBe(2);
    await repository.fail(claimId, 1, 'again');
    expect(await repository.claim(target(id, 2))).toBe(claimId);
    expect(await read(claimId)).toMatchObject({
      attempts: 1,
      sourceRevision: 2,
      failureCode: null,
    });
  });

  it('loads the public source of a published revision only', async () => {
    const { id } = await publish();
    expect(await repository.loadSource(id, 1)).toMatchObject({ title: 'A title' });
    expect(await repository.loadSource(id, 2)).toBeNull();
    const draft = await seedPublication(prisma);
    await seedRevision(prisma, draft.id, PUBLIC_REVISION);
    expect(await repository.loadSource(draft.id, 1)).toBeNull();
  });
});
