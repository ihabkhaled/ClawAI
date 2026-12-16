import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ResearchUsageService } from '../../../../common/services/research-usage.service';
import { ProviderSelectionMode } from '../../../../common/enums/provider-selection-mode.enum';
import { ResearchWorkflowKind } from '../../../../common/enums/research-workflow-kind.enum';
import { SearchProviderKind } from '../../../../common/enums/search-provider-kind.enum';
import { DEFAULT_RESEARCH_TUNABLES } from '../../../tunable-settings/utilities/research-tunables.utility';
import {
  CHAT_RESEARCH_WAIT_MS,
  ENTITLEMENTS_CALL_TIMEOUT_MS,
  RESEARCH_EXTRACTION_BUDGET_MS,
  RESEARCH_LEDGER_TX_MAX_WAIT_MS,
  RESEARCH_LEDGER_TX_TIMEOUT_MS,
  RESEARCH_MIN_PAGE_PHASE_MS,
  RESEARCH_PLAN_LOOKUP_BUDGET_MS,
  RESEARCH_RUN_DEADLINE_CEILING_MS,
  RESEARCH_USAGE_SETTLE_WAIT_MS,
} from '../../../../common/constants/research-run-budget.constants';
import { OLLAMA_CONNECTOR_KEY_TIMEOUT_MS } from '../../../../common/constants/search.constants';
import { buildGovernance } from '../../../governance/__tests__/governance-harness';
import { PLATFORM_MAX_TIMEOUT_MS } from '../../../platforms/constants/platform-admin.constants';
import { searchResultToEvidence } from '../../utilities/evidence-builder.utility';
import { firstWaveBudgetMs, pagePhaseBudgetMs } from '../../utilities/run-time-budget.utility';
import { ResearchManager } from '../research.manager';
import type { EvidenceBundle } from '../../types/evidence-bundle.types';

const HITS = 20;
const NEVER = Number.POSITIVE_INFINITY;
const SEARCH_AUTO_CEILING_MS_NOW = DEFAULT_RESEARCH_TUNABLES.searchAutoCeilingMs;
const RUN_WORK_DEADLINE_MS_NOW = DEFAULT_RESEARCH_TUNABLES.runWorkDeadlineMs;

type Timing = {
  /** Time spent before the pipeline starts (run row, admission). */
  startMs?: number;
  searchMs?: number;
  /** Per page; NEVER = the page does not answer. */
  pageMs?: (index: number) => number;
  /** One extraction hold; `grants` false = the call times out, as the real adapter does. */
  holdMs?: number;
  holdGrants?: boolean;
  settleMs?: number;
};

const after = <T>(ms: number, value: T): Promise<T> =>
  new Promise((resolve) => {
    if (ms !== NEVER) {
      setTimeout(() => resolve(value), ms);
    }
  });

const urlOf = (index: number): string => `https://site${String(index)}.example.com/inflation`;

function world(timing: Timing) {
  const settled: Array<[string, string]> = [];
  let holds = 0;
  const adapter = {
    reserveFeatureUsage: async () => {
      holds += 1;
      const reservationId = `hold-${String(holds)}`;
      await after(timing.holdMs ?? 0, null);
      if (timing.holdGrants === false) {
        throw new Error('This operation was aborted');
      }
      return { allowed: true, reservationId };
    },
    settleFeatureUsage: async (id: string, outcome: string) => {
      await after(timing.settleMs ?? 0, null);
      settled.push([id, outcome]);
    },
  };
  const runs = {
    create: vi.fn(() => after(timing.startMs ?? 0, { id: 'run-1' })),
    update: vi.fn(async (id: string, data: object) => ({ id, ...data })),
  };
  const hits = Array.from({ length: HITS }, (_, index) =>
    searchResultToEvidence({
      id: `s${String(index)}`,
      title: `Result ${String(index)}`,
      url: urlOf(index),
      snippet: `Hit ${String(index)} about inflation`,
      publishedAt: null,
      freshness: null,
      score: 0.9 - index * 0.01,
      providerKind: SearchProviderKind.OLLAMA_WEB,
    }),
  );
  const multiQuery = {
    run: () =>
      after(timing.searchMs ?? 0, {
        items: hits,
        providerSelection: {
          providerId: 'p',
          providerName: 'Search',
          providerKind: SearchProviderKind.OLLAMA_WEB,
          selectionMode: ProviderSelectionMode.AUTO,
          fallbackUsed: false,
          attemptedProviders: ['Search'],
        },
      }),
  };
  const fetchService = {
    fetchPage: (_user: string, request: { url: string }) => {
      const index = Number(/site(\d+)/u.exec(request.url)?.[1] ?? 0);
      return after(timing.pageMs?.(index) ?? 0, {
        url: request.url,
        finalUrl: request.url,
        httpStatus: 200,
        mimeType: 'text/html',
        title: `Page ${String(index)}`,
        content: `Page text number ${String(index)} about the inflation figures.`,
        links: [],
        byteSize: 50,
        cacheHit: false,
        latencyMs: 1,
      });
    },
  };
  const manager = new ResearchManager(
    runs as never,
    {} as never,
    fetchService as never,
    {
      extract: (_raw: string, url: string) => ({
        structured: {},
        title: null,
        text: `EXTRACTED ${url}`,
        warnings: [],
      }),
    } as never,
    new ResearchUsageService(adapter as never),
    {} as never,
    {} as never,
    multiQuery as never,
    { loadThreadSources: async () => [], persistInBackground: vi.fn() } as never,
  );

  /** Runs one deep extraction run on the fake clock and says how long the caller waited. */
  const run = async (): Promise<{ waitedMs: number; bundle: EvidenceBundle }> => {
    const startedAt = Date.now();
    let answeredAt: number | null = null;
    const pending = manager
      .run('u1', {
        intent: 'inflation figures',
        workflow: ResearchWorkflowKind.SEARCH_FETCH_EXTRACT,
        depth: 5,
      })
      .then(() => {
        answeredAt = Date.now();
      });
    for (let second = 0; second < 600 && answeredAt === null; second += 1) {
      await vi.advanceTimersByTimeAsync(500);
    }
    await pending;
    const data = runs.update.mock.calls.at(-1)?.[1] as unknown as { bundle: EvidenceBundle };
    return { waitedMs: Number(answeredAt) - startedAt, bundle: data.bundle };
  };
  return { run, settled };
}

const extracted = (bundle: EvidenceBundle) =>
  bundle.items.filter((item) => item.snippet.startsWith('EXTRACTED'));
const readOnly = (bundle: EvidenceBundle) =>
  bundle.items.filter((item) => item.snippet.startsWith('Page text'));

describe('the time one research run may take (chat waits 60 s)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('answers in time with what it extracted when every usage hold is slow', async () => {
    const { run } = world({ searchMs: 2_000, holdMs: 5_000, holdGrants: false });

    const { waitedMs, bundle } = await run();

    expect(waitedMs).toBeLessThan(CHAT_RESEARCH_WAIT_MS);
    expect(extracted(bundle).length).toBeGreaterThan(0);
    // Nothing is thrown away: a page that was not extracted keeps the text that was read.
    expect(extracted(bundle).length + readOnly(bundle).length).toBe(HITS);
    expect(bundle.warnings.join(' ')).toContain('Extraction stopped');
  });

  it('still extracts after a page phase that used its whole time', async () => {
    const { run } = world({
      searchMs: 20_000,
      pageMs: (index) => (index < 10 ? 1_000 : NEVER),
      holdMs: 20,
      settleMs: 20,
    });

    const { waitedMs, bundle } = await run();

    expect(waitedMs).toBeLessThan(CHAT_RESEARCH_WAIT_MS);
    expect(extracted(bundle)).toHaveLength(10);
    expect(bundle.warnings.join(' ')).not.toContain('Extraction stopped');
  });

  it('stays under the wait with every phase at its worst', async () => {
    const { run } = world({
      startMs: 10_000,
      searchMs: 26_500,
      pageMs: (index) => (index < 3 ? 500 : NEVER),
      holdMs: NEVER,
    });

    const { waitedMs, bundle } = await run();

    expect(waitedMs).toBeLessThanOrEqual(52_000);
    expect(readOnly(bundle).length).toBe(3);
  });

  it('gives back a hold that was granted after extraction stopped waiting for it', async () => {
    const { run, settled } = world({ searchMs: 1_000, holdMs: 4_000 });

    await run();
    await vi.advanceTimersByTimeAsync(10_000);

    // Every granted hold is settled: consumed for the extracted pages, released for the late one.
    const released = settled.filter(([, outcome]) => outcome === 'RELEASE');
    expect(released).toHaveLength(1);
  });
});

describe('the settings bounds keep the run inside what chat waits for', () => {
  it('the highest run deadline the registry allows still ends 5 s before chat gives up, settlement included', () => {
    expect(RESEARCH_RUN_DEADLINE_CEILING_MS + RESEARCH_USAGE_SETTLE_WAIT_MS).toBeLessThanOrEqual(
      CHAT_RESEARCH_WAIT_MS - 5_000,
    );
  });

  it('the highest page phase the registry allows still leaves extraction time inside the highest run deadline', () => {
    expect(45_000 + RESEARCH_EXTRACTION_BUDGET_MS).toBeLessThanOrEqual(
      RESEARCH_RUN_DEADLINE_CEILING_MS,
    );
  });
});

describe('the sum of every wait in one run', () => {
  // Admission: the plan lookup, then the locked ledger transaction.
  const admission =
    RESEARCH_PLAN_LOOKUP_BUDGET_MS + RESEARCH_LEDGER_TX_MAX_WAIT_MS + RESEARCH_LEDGER_TX_TIMEOUT_MS;
  // Search, all calls side by side: a provider (borrowed key, then its ceiling), or a platform API
  // (its own limit, then one usage hold started just before it), then the settlement.
  const search =
    Math.max(
      OLLAMA_CONNECTOR_KEY_TIMEOUT_MS + SEARCH_AUTO_CEILING_MS_NOW,
      PLATFORM_MAX_TIMEOUT_MS + ENTITLEMENTS_CALL_TIMEOUT_MS,
    ) + RESEARCH_USAGE_SETTLE_WAIT_MS;

  it('leaves a page phase and extraction even when admission and search are at their worst', () => {
    expect(
      admission + search + RESEARCH_MIN_PAGE_PHASE_MS + RESEARCH_EXTRACTION_BUDGET_MS,
    ).toBeLessThanOrEqual(RUN_WORK_DEADLINE_MS_NOW);
  });

  it('ends at least 5 s before chat gives up, the last settlement included', () => {
    // Extraction stops waiting at the work deadline; only its last settlement may follow.
    expect(RUN_WORK_DEADLINE_MS_NOW + RESEARCH_USAGE_SETTLE_WAIT_MS).toBeLessThanOrEqual(
      CHAT_RESEARCH_WAIT_MS - 5_000,
    );
  });

  it('gives pasted links their whole 30 s without reaching into extraction time', () => {
    expect(admission + DEFAULT_RESEARCH_TUNABLES.fetchPhaseDeadlineMs).toBeLessThanOrEqual(
      RUN_WORK_DEADLINE_MS_NOW - RESEARCH_EXTRACTION_BUDGET_MS,
    );
  });

  it('keeps the usual 30 s page phase unless the time left is shorter', () => {
    const deadline = RUN_WORK_DEADLINE_MS_NOW;
    expect(pagePhaseBudgetMs(deadline, false, 21_000)).toBe(30_000);
    expect(pagePhaseBudgetMs(deadline, true, 16_000)).toBe(30_000);
    expect(pagePhaseBudgetMs(deadline, true, admission + search)).toBe(
      deadline - RESEARCH_EXTRACTION_BUDGET_MS - admission - search,
    );
    expect(pagePhaseBudgetMs(deadline, true, deadline)).toBe(0);
    expect(firstWaveBudgetMs(30_000, true)).toBe(22_000);
    expect(firstWaveBudgetMs(30_000, false)).toBe(30_000);
    expect(firstWaveBudgetMs(9_000, true)).toBe(6_600);
  });
});

describe('the other waits that are bounded', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('delivers without waiting for a settlement that hangs', async () => {
    const usage = new ResearchUsageService({
      settleFeatureUsage: () => new Promise(() => {}),
    } as never);
    let done = false;

    void usage.settle('hold-1', 'CONSUME').then(() => {
      done = true;
    });
    await vi.advanceTimersByTimeAsync(RESEARCH_USAGE_SETTLE_WAIT_MS);

    expect(done).toBe(true);
  });

  it('treats a plan lookup that hangs as unreadable after its budget', async () => {
    const g = buildGovernance();
    g.getEntitlements.mockImplementation(() => new Promise(() => {}));
    let depth: number | null = null;

    void g.admission
      .admit({
        userId: 'u1',
        runId: 'r1',
        dto: { intent: 'x', workflow: ResearchWorkflowKind.SEARCH_THEN_FETCH, depth: 5 },
        now: new Date(),
      })
      .then((admitted) => {
        depth = admitted.effectiveDepth;
      });
    await vi.advanceTimersByTimeAsync(RESEARCH_PLAN_LOOKUP_BUDGET_MS);

    expect(depth).toBe(3);
  });
});
