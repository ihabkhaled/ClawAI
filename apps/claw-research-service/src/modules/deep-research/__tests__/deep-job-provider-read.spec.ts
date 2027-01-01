import { describe, expect, it, vi } from 'vitest';

import { ResearchJobRepository } from '../repositories/research-job.repository';
import { markProviderReads } from '../utilities/deep-job-provider-read.utility';
import { hitsOfPage, mergeHits } from '../utilities/deep-job-sources.utility';
import type { DeepJobHit } from '../types/deep-research.types';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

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
  it('is held apart from the excerpt, which stays the short search snippet', () => {
    const [hit] = hitsOf([
      { url: 'https://a.example/1', snippet: 'short', pageText: 'x'.repeat(9_000) },
    ]);
    // A provider that sends the whole page as its snippet is cut the same way.
    const [whole] = hitsOf([
      { url: 'https://a.example/2', snippet: 'x'.repeat(9_000), pageText: 'x'.repeat(9_000) },
    ]);

    expect(hit?.snippet).toBe('short');
    expect(hit?.providerText).toHaveLength(6_000);
    expect(whole?.snippet).toHaveLength(1_200);
  });

  it('is kept from the fuller of two answers that found the same page', () => {
    const merged = mergeHits(
      hitsOf([
        { url: 'https://a.example/1', snippet: 'short' },
        { url: 'https://a.example/1', snippet: 'short', pageText: LONG },
      ]),
    );

    expect(merged).toHaveLength(1);
    expect(merged[0]?.snippet).toBe('short');
    expect(merged[0]?.providerText?.length).toBeGreaterThan(1_500);
  });

  it('keeps the read mark of the later of two hits on one page', () => {
    const [first, second] = hitsOf([
      { url: 'https://a.example/1', snippet: 'short' },
      { url: 'https://a.example/1', snippet: 'short', pageText: LONG },
    ]);

    const merged = mergeHits([first!, { ...second!, providerRead: true }]);

    expect(merged[0]?.providerRead).toBe(true);
    expect(merged[0]?.providerText).toBe(second?.providerText);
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
        createMany: vi.fn().mockResolvedValue({ count: 1 }),
        updateMany: vi.fn().mockResolvedValue({ count: readCount }),
        count: vi.fn().mockResolvedValue(1),
      },
    };
    const prisma = { $transaction: async (work: (client: typeof tx) => unknown) => work(tx) };
    return { repository: new ResearchJobRepository(prismaDouble(prisma)), tx, job };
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

    const created = tx.researchJobSource.createMany.mock.calls[0]?.[0].data[0];
    expect(created).not.toHaveProperty('providerText');
    expect(created).not.toHaveProperty('providerRead');
    // The page text reaches the row only through the marked read.
    expect(created.snippet).toBe('s');
    const marked = tx.researchJobSource.updateMany.mock.calls[0]?.[0];
    expect(marked.data.snippet).toBe(read()[0]?.providerText);
    expect(marked.where).toMatchObject({ fetched: false, fetchTried: false });
    expect(marked.data).toMatchObject({ fetched: true, fetchTried: true, readRoute: 'VENDOR' });
    expect(job.update.mock.calls[0]?.[0].data).toEqual({
      sourcesFound: 1,
      pagesRead: { increment: 1 },
      pagesAttempted: { increment: 1 },
    });
  });

  it('stores only the search snippet of a page its own rules refuse, or with the switch off', async () => {
    const { repository, tx } = makeRepository(0);
    const hits = await markProviderReads(
      hitsOf([{ url: 'https://refused.example/2', snippet: 's', pageText: LONG }]),
      { ...options, mayUse: async () => false },
    );

    await repository.checkpoint(checkpoint(hits));

    expect(tx.researchJobSource.createMany.mock.calls[0]?.[0].data[0].snippet).toBe('s');
    expect(tx.researchJobSource.updateMany).not.toHaveBeenCalled();
  });

  it('adds the score to a source found again instead of inserting it twice', async () => {
    const { repository, tx } = makeRepository(0);
    tx.researchJobSource.createMany.mockResolvedValue({ count: 0 });
    const hits = read().map((hit) => ({ ...hit, providerRead: false }));

    await repository.checkpoint(checkpoint(hits));

    expect(tx.researchJobSource.createMany.mock.calls[0]?.[0].skipDuplicates).toBe(true);
    expect(tx.researchJobSource.updateMany.mock.calls[0]?.[0]).toEqual({
      where: { jobId: 'j1', canonicalKey: hits[0]?.canonicalKey },
      data: { score: { increment: hits[0]?.score } },
    });
  });

  it('counts nothing for a source already read or tried', async () => {
    const { repository, job } = makeRepository(0);

    await repository.checkpoint(checkpoint(read()));

    expect(job.update.mock.calls[0]?.[0].data).toEqual({ sourcesFound: 1 });
  });
});
