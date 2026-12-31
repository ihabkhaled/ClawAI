import { describe, expect, it } from 'vitest';

import { ResearchJobSize, type ResearchJobSource } from '../../../generated/prisma';
import { DEEP_JOB_QUERIES_CEILING } from '../constants/deep-research.constants';
import { DEEP_JOB_HARD_LINKS } from '../constants/deep-discovery.constants';
import { planStateOf } from '../utilities/deep-job-plan-state.utility';
import { type DeepHarness, makeHarness, makeJob } from './deep-research-harness';

/**
 * The largest profile a job can be given, on mocks only (brief: 5,000 to 6,000 searches, 20,000 links, 300 to 700
 * reads). A logical search is capped at 1,000 per job, so the 6,000 are what goes over the wire: 1,000 searches, two
 * engines, three result pages each. Every number checked is counted again from the calls, never taken from the job.
 */
const ENGINES = 2;
const RESULT_PAGES = 3;
const RESULTS = 10;
const PAGE_CAP = 700;

/** One result in three is a new page, the other two repeat an earlier one: about 20,000 pages in 60,000 results. */
const mostlyRepeats = (n: number): string => {
  const id = n % 3 === 0 ? n : Math.floor(n / 21) * 3;
  return `https://site-${String(Math.floor(id / 9))}.example/page-${String(id)}`;
};

type Wire = { calls: number; results: number; addresses: Set<string>; reads: Set<string> };

/** `address` answers which page the n-th result of the whole run points at. */
function extreme(address: (n: number) => string): { harness: DeepHarness; wire: Wire } {
  const harness = makeHarness();
  const wire: Wire = { calls: 0, results: 0, addresses: new Set(), reads: new Set() };
  Object.assign(harness.tuning, {
    'research.deepDiscovery.pagesPerQuery': RESULT_PAGES,
    'research.deepDiscovery.maxLinksPerJob': DEEP_JOB_HARD_LINKS,
    'research.deepAdmission.largeMaxQueries': DEEP_JOB_QUERIES_CEILING,
  });
  const [row] = harness.state.engines;
  harness.state.engines = [row ?? {}, { ...row, id: 'row-2', name: 'Second Search' }];
  // The harness's own engine books the call as the real search service does; only its results are replaced.
  const booked = harness.executeExpansion.getMockImplementation();
  harness.executeExpansion.mockImplementation(async (...args: unknown[]) => {
    await booked?.(...args);
    wire.calls += 1;
    const results = Array.from({ length: RESULTS }, () => {
      const url = address(wire.results);
      wire.results += 1;
      wire.addresses.add(url);
      return {
        url,
        title: `Finding ${String(wire.results)}`,
        snippet: 'text',
        score: 1,
        providerKind: 'OLLAMA_WEB',
        publishedAt: null,
      };
    });
    return {
      providers: [{ name: 'Free Search', resultCount: RESULTS, errorCode: null }],
      searchRequestCount: 1,
      results,
    };
  });
  harness.fetchPage.mockImplementation(async (_user: string, { url }: { url: string }) => {
    // One page in five cannot be read, as on the real web.
    if (Number(url.split('-').at(-1)) % 5 === 0) {
      throw new Error('HTTP 404');
    }
    wire.reads.add(url);
    return { content: `Text of ${url}`, title: null };
  });
  harness.store.add(
    makeJob({
      size: ResearchJobSize.LARGE,
      maxQueries: DEEP_JOB_QUERIES_CEILING,
      maxPages: PAGE_CAP,
      maxMinutes: 180,
      researchPlan: {
        queries: Array.from({ length: DEEP_JOB_QUERIES_CEILING }, (_, at) => ({
          query: `question number ${String(at)} about recycling`,
        })),
      },
    }),
  );
  return { harness, wire };
}

async function runToEnd(harness: DeepHarness): Promise<void> {
  for (let turn = 0; turn < 2_000 && harness.store.job().finishedAt === null; turn += 1) {
    await harness.worker.processNext();
  }
}

const rowsOf = (harness: DeepHarness): ResearchJobSource[] =>
  harness.store.sources.get('job-1') ?? [];

describe('the largest profile, on mocks', () => {
  it('holds every cap at 6,000 calls and 60,000 results, and counts only what happened', async () => {
    const { harness, wire } = extreme(mostlyRepeats);

    await runToEnd(harness);

    const job = harness.store.job();
    const rows = rowsOf(harness);
    expect(job.finishedAt).not.toBeNull();
    // Logical searches and the requests they became are two numbers.
    expect(job.queriesUsed).toBeLessThanOrEqual(DEEP_JOB_QUERIES_CEILING);
    expect(new Set(planStateOf(job.planState).used).size).toBeGreaterThanOrEqual(job.queriesUsed);
    expect(wire.calls).toBeGreaterThan(5_000);
    expect(wire.calls).toBeLessThanOrEqual(DEEP_JOB_QUERIES_CEILING * ENGINES * RESULT_PAGES);
    expect(job.searchCalls).toBe(wire.calls);
    // Links: each address once, never past the ceiling, although three times as many results came back.
    expect(wire.results).toBeGreaterThan(50_000);
    expect(rows.length).toBeGreaterThan(19_000);
    expect(rows.length).toBeLessThanOrEqual(DEEP_JOB_HARD_LINKS);
    expect(job.sourcesFound).toBe(rows.length);
    expect(new Set(rows.map((row) => row.url)).size).toBe(rows.length);
    expect(rows.every((row) => wire.addresses.has(row.url))).toBe(true);
    // Pages: an attempt that failed is charged, and is never counted as a page read.
    expect(job.pagesUsed).toBeLessThanOrEqual(PAGE_CAP);
    expect(job.pagesRead).toBeGreaterThan(300);
    expect(job.pagesRead).toBe(wire.reads.size);
    expect(job.pagesRead).toBe(rows.filter((row) => row.fetched).length);
    expect(job.pagesRead).toBeLessThan(job.pagesAttempted);
    // The pages read are spread over independent sites.
    expect(new Set(rows.filter((row) => row.fetched).map((row) => row.host)).size).toBeGreaterThan(
      job.pagesRead / 5,
    );
  }, 120_000);

  it('stops early when more searches bring nothing new, and does not fill the count', async () => {
    const { harness, wire } = extreme((n) => {
      const id = n % 60;
      return `https://site-${String(id)}.example/page-${String(id)}`;
    });

    await runToEnd(harness);

    const job = harness.store.job();
    expect(job.finishedAt).not.toBeNull();
    expect(job.queriesUsed).toBeLessThan(DEEP_JOB_QUERIES_CEILING / 2);
    expect(job.sourcesFound).toBe(60);
    expect(wire.addresses.size).toBe(60);
    expect(job.pagesRead).toBe(wire.reads.size);
  }, 60_000);
});
