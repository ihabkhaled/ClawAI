import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ResearchSourceType } from '../../../../generated/prisma';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { seedJob } from '../../__tests__/support/spec-job.factory';
import { ResearchJobSourceViewRepository } from '../research-job-source-view.repository';
import { ResearchJobSourceRepository } from '../research-job-source.repository';

describe.skipIf(!specDatabaseUrl)('ResearchJobSourceRepository on PostgreSQL', () => {
  let database: ReturnType<typeof connectSpecDatabase>;
  let repo: ResearchJobSourceRepository;

  beforeAll(() => {
    database = connectSpecDatabase();
    repo = new ResearchJobSourceRepository(database.prisma);
  });
  afterAll(async () => database.close());

  const seeded = async (): Promise<string> => {
    const { id } = await seedJob(database.prisma);
    await database.prisma.orm.public.ResearchJobSource.where({ jobId: id }).deleteAndCount();
    const source = (name: string, score: number, over: object = {}) => ({
      jobId: id,
      url: `https://${name}`,
      canonicalKey: name,
      host: 'a.example',
      snippet: 's',
      query: 'q',
      score,
      ...over,
    });
    await database.prisma.orm.public.ResearchJobSource.createAndCount([
      source('b', 5),
      source('a', 5),
      source('video', 3, { host: 'video.example' }),
      source('read', 1, {
        fetched: true,
        fetchTried: true,
        language: 'ar',
        sourceType: ResearchSourceType.NEWS,
      }),
      source('tried', 2, { fetchTried: true }),
    ]);
    return id;
  };

  it('lists briefs best first without text, and finds one by address', async () => {
    const id = await seeded();

    const briefs = await repo.briefs(id, 3);

    expect(briefs.map((row) => row.canonicalKey)).toEqual(['a', 'b', 'video']);
    expect(briefs[0]).not.toHaveProperty('snippet');
    expect(await repo.idOfUrl(id, 'https://a')).toBe(briefs[0]?.id);
    expect(await repo.idOfUrl(id, 'https://nope')).toBeNull();
  });

  it('counts what was tried per site, type and language', async () => {
    const totals = await repo.readTotals(await seeded());

    expect([...totals.hosts]).toEqual([['a.example', 2]]);
    expect(totals.types.get(ResearchSourceType.NEWS)).toBe(1);
    expect(totals.types.get(ResearchSourceType.OTHER)).toBe(1);
    expect(totals.languages.get('ar')).toBe(1);
    expect(totals.languages.get('und')).toBe(1);
  });

  it('offers unread videos of the given hosts and puts read pages first in the bundle', async () => {
    const id = await seeded();

    expect(await repo.unreadVideos(id, ['video.example'], 5)).toEqual(['https://video']);
    expect(await repo.unreadVideos(id, [], 5)).toEqual([]);
    const bundle = await repo.forBundle(id);
    expect(bundle[0]?.canonicalKey).toBe('read');
    expect(bundle[1]?.score).toBe(5);
  });

  it('shows cited pages first, then read ones, up to the limit', async () => {
    const id = await seeded();
    await database.prisma.orm.public.ResearchJobSource.where({
      jobId: id,
      canonicalKey: 'tried',
    }).updateAndCount({ citationIndex: 1 });
    const view = new ResearchJobSourceViewRepository(database.prisma);

    expect((await view.forDetail(id, 3)).map((row) => row.canonicalKey)).toEqual([
      'tried',
      'read',
      expect.stringMatching(/^[ab]$/),
    ]);
    expect(await view.forDetail(id)).toHaveLength(5);
  });
});
