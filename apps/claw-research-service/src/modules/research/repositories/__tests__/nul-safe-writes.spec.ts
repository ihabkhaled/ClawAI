import { type Mock, vi } from 'vitest';

import { DeepJobReportStatus } from '../../../deep-research/enums/deep-job-report-status.enum';
import { ResearchJobRepository } from '../../../deep-research/repositories/research-job.repository';
import { FetchJobRepository } from '../../../fetch/repositories/fetch-job.repository';
import { PageCacheRepository } from '../../../fetch/repositories/page-cache.repository';
import { ResearchMediaTranscriptionRepository } from '../../../media/repositories/research-media-transcription.repository';
import { RuntimeCrawlPageRepository } from '../../../runtime-crawl/repositories/runtime-crawl-page.repository';
import { RuntimeCrawlRunRepository } from '../../../runtime-crawl/repositories/runtime-crawl-run.repository';
import { SearchRunRepository } from '../../../search/repositories/search-run.repository';
import { ResearchClaimRepository } from '../../../validation/repositories/research-claim.repository';
import { ResearchRunRepository } from '../research-run.repository';
import { ResearchSourceRepository } from '../research-source.repository';
import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';

const NUL = String.fromCharCode(0);
const dirty = `a${NUL}b`;

/** Every table that keeps text from a page, a provider, a model or a user is written without NUL. */
describe('repository writes never carry a NUL character', () => {
  let writes: unknown[];
  let prisma: PrismaService;

  const record = (): Mock =>
    vi.fn(async (args: unknown) => {
      writes.push(args);
      return { count: 1 };
    });

  beforeEach(() => {
    writes = [];
    const model = { create: record(), update: record(), upsert: record(), createMany: record() };
    const handlers = {
      searchRun: model,
      researchRun: model,
      researchSource: model,
      researchClaim: model,
      fetchJob: model,
      pageCache: model,
      runtimeCrawlRun: model,
      runtimeCrawlPage: model,
      researchMediaTranscription: model,
    };
    prisma = prismaDouble(handlers);
  });

  const cases: Array<[string, (db: PrismaService) => Promise<unknown>]> = [
    ['search run create', (db) => new SearchRunRepository(db).create({ query: dirty } as never)],
    [
      'search results',
      (db) => new SearchRunRepository(db).update('1', { results: [{ snippet: dirty }] }),
    ],
    ['run create', (db) => new ResearchRunRepository(db).create({ intent: dirty } as never)],
    [
      'run bundle',
      (db) => new ResearchRunRepository(db).update('1', { bundle: { warnings: [dirty] } }),
    ],
    ['sources', (db) => new ResearchSourceRepository(db).createMany([{ excerpt: dirty } as never])],
    [
      'claims',
      (db) =>
        new ResearchClaimRepository(db).createClaims([{ text: dirty, evidence: [] } as never]),
    ],
    ['fetch job create', (db) => new FetchJobRepository(db).create({ url: dirty } as never)],
    ['fetch job update', (db) => new FetchJobRepository(db).update('1', { links: [dirty] })],
    [
      'page cache',
      (db) => new PageCacheRepository(db).upsert('k', { key: 'k', links: [dirty] } as never),
    ],
    ['crawl run', (db) => new RuntimeCrawlRunRepository(db).create({ intent: dirty } as never)],
    [
      'crawl run update',
      (db) => new RuntimeCrawlRunRepository(db).update('1', { warnings: [dirty] }),
    ],
    [
      'crawl pages',
      (db) =>
        new RuntimeCrawlPageRepository(db).createMany('1', [
          { title: dirty, text: dirty, links: [dirty], injectionFlags: [] } as never,
        ]),
    ],
    [
      'transcript',
      (db) =>
        new ResearchMediaTranscriptionRepository(db).close(
          '1',
          { result: dirty, costMicroUsd: 0 } as never,
          new Date(),
        ),
    ],
  ];

  it.each(cases)('%s', async (_name, write) => {
    await write(prisma);

    expect(writes.length).toBeGreaterThan(0);
    const text = JSON.stringify(writes, (_key, value: unknown) =>
      typeof value === 'bigint' ? value.toString() : value,
    );
    expect(text).not.toContain('\\u0000');
    expect(text).toContain('ab');
  });

  it('deep research sources and read pages', async () => {
    const tx = {
      researchJob: {
        updateMany: record(),
        update: vi.fn(async () => ({ runId: 'r', reservedMicroUsd: 0n, costMicroUsd: 0n })),
      },
      researchJobSource: {
        createMany: record(),
        updateMany: record(),
        count: vi.fn(async () => 1),
      },
      researchCostEntry: { updateMany: record() },
    };
    const db = prismaDouble({
      $transaction: vi.fn(async (work: (client: unknown) => Promise<unknown>) => work(tx)),
    });

    await new ResearchJobRepository(db).checkpoint({
      jobId: 'j',
      leaseToken: 't',
      leaseUntil: new Date(),
      add: {},
      hits: [{ canonicalKey: 'k', title: dirty, snippet: dirty, score: 1 } as never],
      readPages: [{ id: 's', snippet: dirty }],
    } as never);

    const text = JSON.stringify(writes, (_key, value: unknown) =>
      typeof value === 'bigint' ? value.toString() : value,
    );
    expect(text).not.toContain('\\u0000');
    expect(text).toContain('ab');
  });

  it('the written report of a deep research job', async () => {
    const db = prismaDouble({ researchJob: { updateMany: record() } });

    await new ResearchJobRepository(db).saveReport(
      'j',
      {
        status: DeepJobReportStatus.READY,
        model: 'm',
        generatedAt: 'now',
        sections: [{ heading: dirty, paragraphs: [{ text: dirty, sources: [1] }] }],
        sources: [{ index: 1, title: dirty, url: 'https://a.example/' }],
      },
      3,
    );

    const text = JSON.stringify(writes, (_key, value: unknown) =>
      typeof value === 'bigint' ? value.toString() : value,
    );
    expect(text).not.toContain('\\u0000');
    expect(text).toContain('ab');
  });
});
