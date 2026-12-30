import { describe, expect, it, vi } from 'vitest';

import { ResearchJobRepository } from '../repositories/research-job.repository';
import { markProviderReads } from '../utilities/deep-job-provider-read.utility';
import { hitsOfPage, mergeHits } from '../utilities/deep-job-sources.utility';
import type { DeepJobHit } from '../types/deep-research.types';

const LONG = 'a real sentence about the strike and its causes. '.repeat(60);

const hitsOf = (rows: Array<{ url: string; snippet: string; pageText?: string }>): DeepJobHit[] =>
  hitsOfPage({
    query: 'the strike',
    results: rows.map((row) => ({
      id: row.url,
      title: 'the strike',
      url: row.url,
      snippet: row.snippet,
      ...(row.pageText === undefined ? {} : { pageText: row.pageText }),
      publishedAt: null,
      freshness: null,
      score: 1,
      providerKind: 'BRAVE',
    })),
    weight: 1,
    engine: 'Brave',
    page: 1,
    perPage: 10,
  });

const options = { minChars: 1_500, concurrency: 2, deadlineMs: 1_000 };

describe('the page text a search provider returns, in a Deep research job', () => {
  it('becomes the excerpt, cut to the excerpt length', () => {
    const [hit] = hitsOf([
      { url: 'https://a.example/1', snippet: 'short', pageText: 'x'.repeat(9_000) },
    ]);

    expect(hit?.snippet).toHaveLength(6_000);
    expect(hit?.providerText).toBe(hit?.snippet);
  });

  it('is kept from the fuller of two answers that found the same page', () => {
    const merged = mergeHits(
      hitsOf([
        { url: 'https://a.example/1', snippet: 'short' },
        { url: 'https://a.example/1', snippet: 'short', pageText: LONG },
      ]),
    );

    expect(merged).toHaveLength(1);
    expect(merged[0]?.providerText).toBe(merged[0]?.snippet);
    expect(merged[0]?.snippet.length).toBeGreaterThan(1_500);
  });

  it('counts as a read only when it is long enough and a fetch would be allowed', async () => {
    const mayUse = vi.fn(async (url: string) => !url.includes('refused'));
    const marked = await markProviderReads(
      hitsOf([
        { url: 'https://open.example/1', snippet: 's', pageText: LONG },
        { url: 'https://refused.example/2', snippet: 's', pageText: LONG },
        { url: 'https://short.example/3', snippet: 's', pageText: 'too short' },
        { url: 'https://plain.example/4', snippet: LONG },
      ]),
      { ...options, mayUse },
    );

    expect(marked.map((hit) => hit.providerRead === true)).toEqual([true, false, false, false]);
    // Robots and domain policy are asked only for a text that could count.
    expect(mayUse).toHaveBeenCalledTimes(2);
  });

  it('leaves a hit to the page phase when the check does not finish in time', async () => {
    const marked = await markProviderReads(
      hitsOf([{ url: 'https://slow.example/1', snippet: 's', pageText: LONG }]),
      { ...options, deadlineMs: 5, mayUse: () => new Promise<boolean>(() => {}) },
    );

    expect(marked[0]?.providerRead).toBeUndefined();
  });
});

describe('storing a page read from the provider text', () => {
  function makeRepository(readCount: number) {
    const job = {
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      update: vi.fn().mockResolvedValue({ reservedMicroUsd: 0n, costMicroUsd: 0n, runId: 'r' }),
    };
    const tx = {
      researchJob: job,
      researchCostEntry: { updateMany: vi.fn() },
      researchJobSource: {
        upsert: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: readCount }),
        count: vi.fn().mockResolvedValue(1),
      },
    };
    const prisma = { $transaction: async (work: (client: typeof tx) => unknown) => work(tx) };
    return { repository: new ResearchJobRepository(prisma as never), tx, job };
  }

  const checkpoint = (hits: DeepJobHit[]) => ({
    jobId: 'j1',
    leaseToken: 't',
    leaseUntil: new Date('2026-12-30T10:00:00Z'),
    add: {},
    hits,
  });

  const read = (): DeepJobHit[] =>
    hitsOf([{ url: 'https://a.example/1', snippet: 's', pageText: LONG }]).map((hit) => ({
      ...hit,
      providerRead: true,
    }));

  it('marks the untried source as read and counts it, without spending a page', async () => {
    const { repository, tx, job } = makeRepository(1);

    await repository.checkpoint(checkpoint(read()));

    const created = tx.researchJobSource.upsert.mock.calls[0]?.[0].create;
    expect(created).not.toHaveProperty('providerText');
    expect(created).not.toHaveProperty('providerRead');
    const marked = tx.researchJobSource.updateMany.mock.calls[0]?.[0];
    expect(marked.where).toMatchObject({ fetched: false, fetchTried: false });
    expect(marked.data).toMatchObject({ fetched: true, fetchTried: true, readRoute: 'VENDOR' });
    expect(job.update.mock.calls[0]?.[0].data).toEqual({
      sourcesFound: 1,
      pagesRead: { increment: 1 },
      pagesAttempted: { increment: 1 },
    });
  });

  it('counts nothing for a source already read or tried', async () => {
    const { repository, job } = makeRepository(0);

    await repository.checkpoint(checkpoint(read()));

    expect(job.update.mock.calls[0]?.[0].data).toEqual({ sourcesFound: 1 });
  });
});
