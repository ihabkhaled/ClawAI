import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  articleContent,
  seedPublic,
  seedPublication,
} from '../../../../infrastructure/database/prisma/__tests__/support/publication-rows';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';

import { BoardIndexRepository } from '../board-index.repository';

describe.skipIf(!specDatabaseUrl)('BoardIndexRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: BoardIndexRepository;
  let close: () => Promise<void>;

  beforeAll(() => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new BoardIndexRepository(prisma);
  });

  afterAll(async () => close());

  const doc = (
    publication: { id: string; slug: string },
    titleNorm: string,
    overrides: Record<string, unknown> = {},
  ) => ({
    publicationId: publication.id,
    slug: publication.slug,
    contentLocale: 'en',
    publicationType: 'article',
    title: titleNorm,
    excerpt: 'excerpt',
    titleNorm,
    bodyNorm: 'qubits everywhere',
    readingMinutes: 2,
    sourceCount: 1,
    likeCount: 0,
    dislikeCount: 0,
    commentCount: 0,
    viewCount: 0,
    publishedAt: new Date('2026-01-01'),
    textSearchConfig: 'english',
    formatVersion: 2,
    ...overrides,
  });
  const readDoc = (publicationId: string) =>
    prisma.orm.public.ThreadPublicationSearchDoc.where({ publicationId }).first();
  const age = (publicationId: string): Promise<number> =>
    prisma.orm.public.ThreadPublicationSearchDoc.where({ publicationId }).updateAndCount({
      updatedAt: new Date('1970-01-01'),
    });

  it('loads a visible Thread with its counts and nothing for a hidden one', async () => {
    const made = await seedPublic(
      prisma,
      { viewCount: 4 },
      { content: articleContent('# H\n\nb') },
    );
    await prisma.orm.public.ThreadPublicationReaction.createAndCount([
      { publicationId: made.id, userId: 'a', value: 'LIKE' },
      { publicationId: made.id, userId: 'b', value: 'DISLIKE' },
    ]);
    await prisma.orm.public.ThreadPublicationComment.createAndCount([
      { publicationId: made.id, content: 'c' },
      { publicationId: made.id, content: 'h', status: 'HIDDEN' },
    ]);

    expect(await repository.loadVisibleSource(made.id)).toMatchObject({
      slug: made.slug,
      viewCount: 4,
      likeCount: 1,
      dislikeCount: 1,
      commentCount: 1,
      sourceCount: 1,
    });
    expect(await repository.loadVisibleSource((await seedPublication(prisma)).id)).toBeNull();
    expect(await repository.findIdBySlug(made.slug)).toBe(made.id);
    expect(await repository.findIdBySlug('no-such-slug')).toBeNull();
  });

  it('writes and rewrites one doc, and takes its own suggestion words with it', async () => {
    const made = await seedPublic(prisma);
    const word = `w${randomUUID().replaceAll('-', '')}`;
    const shared = `s${randomUUID().replaceAll('-', '')}`;
    const other = await seedPublic(prisma);
    await repository.upsertDoc(doc(made, `${word} ${shared}`));
    await repository.upsertDoc(doc(made, `${word} ${shared}`, { likeCount: 5 }));
    await repository.upsertDoc(doc(other, shared));
    await prisma.orm.public.ThreadBoardWord.createAndCount([
      { lang: 'en', word },
      { lang: 'en', word: shared },
    ]);
    expect(await readDoc(made.id)).toMatchObject({ likeCount: 5, docVersion: 2 });

    expect(await repository.deleteDoc(made.id)).toBe(true);
    expect(await repository.deleteDoc(made.id)).toBe(false);
    const words = await prisma.orm.public.ThreadBoardWord.where((row) =>
      row.word.in([word, shared]),
    ).all();
    expect(words.map((row) => row.word)).toEqual([shared]);
  });

  it('pages visible Threads changed after a cursor', async () => {
    const at = new Date('2095-01-01');
    const first = await seedPublic(prisma, { updatedAt: at });
    const second = await seedPublic(prisma, { updatedAt: at });
    const [low, high] = [first.id, second.id].sort() as [string, string];

    const all = await repository.findChangedSince({ updatedAt: at, id: '' }, 10);
    expect(all.map((row) => row.id)).toEqual([low, high]);
    const rest = await repository.findChangedSince({ updatedAt: at, id: low }, 10);
    expect(rest.map((row) => row.id)).toEqual([high]);
  });

  it('returns drifted, outdated and invisible docs', async () => {
    const drifted = await seedPublic(prisma, { viewCount: 9 });
    const accurate = await seedPublic(prisma);
    const hidden = await seedPublication(prisma, { status: 'UNPUBLISHED' });
    await repository.upsertDoc(doc(drifted, 'drifted'));
    await repository.upsertDoc(doc(accurate, 'accurate'));
    await repository.upsertDoc(doc(hidden, 'hidden', { formatVersion: 1 }));
    await age(drifted.id);
    await age(accurate.id);

    const stale = await repository.findStaleDocIds(new Date('1971-01-01'), 50);
    expect(stale).toEqual([drifted.id]);
    expect((await readDoc(accurate.id))?.updatedAt.getUTCFullYear()).toBeGreaterThan(2000);
    expect((await readDoc(drifted.id))?.updatedAt.getUTCFullYear()).toBe(1970);
    const outdated = await repository.findOutdatedDocIds(2, 1000);
    expect(outdated).toContain(hidden.id);
    expect(outdated).not.toContain(accurate.id);
    const invisible = await repository.findInvisibleDocIds(1000);
    expect(invisible).toContain(hidden.id);
    expect(invisible).not.toContain(accurate.id);
  });
});
