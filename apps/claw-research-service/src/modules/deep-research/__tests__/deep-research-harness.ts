import { type Mock, vi } from 'vitest';

import {
  type ResearchJob,
  type ResearchJobSource,
  ResearchJobStatus,
} from '../../../generated/prisma';
import { ResearchSpendKind } from '../../governance/enums/research-spend-kind.enum';
import { NO_UNIT_COSTS } from '../../governance/constants/research-governance.constants';
import { DEEP_JOB_DEFAULT_SETTINGS } from '../constants/deep-research.constants';
import { DeepJobAcademicManager } from '../managers/deep-job-academic.manager';
import { DeepJobEnginesManager } from '../managers/deep-job-engines.manager';
import { DeepJobSocialManager } from '../managers/deep-job-social.manager';
import { DeepJobEndManager } from '../managers/deep-job-end.manager';
import { DeepJobSettlementService } from '../services/deep-job-settlement.service';
import { DeepJobFinalizeManager } from '../managers/deep-job-finalize.manager';
import { DeepJobOptionsManager } from '../managers/deep-job-options.manager';
import type { DeepJobPauseManager } from '../managers/deep-job-pause.manager';
import { DeepJobPagesManager } from '../managers/deep-job-pages.manager';
import { DeepJobSearchManager } from '../managers/deep-job-search.manager';
import { DeepJobSliceManager } from '../managers/deep-job-slice.manager';
import { DeepJobWorkerManager } from '../managers/deep-job-worker.manager';
import { DeepJobLedgerService } from '../services/deep-job-ledger.service';
import { DeepPlannerLimitsService } from '../services/deep-planner-limits.service';
import { initialPlanState } from '../utilities/deep-job-query-planner.utility';
import { ResearchSpendService } from '../../governance/services/research-spend.service';
import type { DeepJobReadTotals } from '../types/deep-discovery.types';
import type { UnitCosts } from '../../governance/types/research-governance.types';
import type {
  DeepJobCheckpoint,
  DeepJobFinal,
  DeepJobPlan,
  DeepJobSettings,
  DeepJobSourceBrief,
  DeepJobUserFacts,
} from '../types/deep-research.types';
import { JOB_COLUMN_DEFAULTS, SOURCE_COLUMN_DEFAULTS } from './deep-research-row-defaults';

const isActive = (job: ResearchJob): boolean =>
  job.status === ResearchJobStatus.QUEUED || job.status === ResearchJobStatus.RUNNING;

const isUnowned = (job: ResearchJob, now: Date): boolean =>
  job.leaseToken === null || (job.leaseUntil !== null && job.leaseUntil < now);

export const makeJob = (overrides: Partial<ResearchJob> = {}): ResearchJob => {
  const topic = overrides.topic ?? 'solar panel recycling in Europe';
  const questions = overrides.questions ?? [];
  return {
    ...JOB_COLUMN_DEFAULTS,
    id: 'job-1',
    userId: 'user-1',
    runId: 'run-1',
    threadId: null,
    topic,
    questions,
    status: ResearchJobStatus.QUEUED,
    stopReason: null,
    planSlug: 'pro',
    openTier: false,
    maxQueries: 20,
    maxPages: 8,
    maxMinutes: 30,
    maxCostMicroUsd: null,
    reservedMicroUsd: 0n,
    queriesUsed: 0,
    pagesUsed: 0,
    pagesRead: 0,
    sourcesFound: 0,
    failedQueries: 0,
    slices: 0,
    searchCalls: 0,
    platformCalls: 0,
    pageFetches: 0,
    costMicroUsd: 0n,
    activeMs: 0,
    optionCaps: null,
    planState: initialPlanState({ topic, questions }),
    report: null,
    cancelRequested: false,
    leaseToken: null,
    leaseUntil: null,
    nextRunAt: new Date(0),
    consecutiveFailures: 0,
    resumeCount: 0,
    expiresAt: new Date(Date.now() + 86_400_000),
    createdAt: new Date(),
    startedAt: null,
    finishedAt: null,
    updatedAt: new Date(),
    ...overrides,
  };
};

/** The repository's rules in memory: lease fencing, one claim at a time, increments. */
export class FakeJobStore {
  readonly jobs: Map<string, ResearchJob> = new Map();
  readonly sources: Map<string, ResearchJobSource[]> = new Map();
  readonly finals: DeepJobFinal[] = [];
  /** Throws on the next checkpoint with results, to stand in for a dying process. */
  failNextResultCheckpoint = false;

  add(job: ResearchJob): ResearchJob {
    this.jobs.set(job.id, job);
    this.sources.set(job.id, []);
    return job;
  }

  job(id = 'job-1'): ResearchJob {
    const job = this.jobs.get(id);
    if (job === undefined) {
      throw new Error(`no job ${id}`);
    }
    return job;
  }

  private patch(id: string, patch: Partial<ResearchJob>): ResearchJob {
    const next = { ...this.job(id), ...patch };
    this.jobs.set(id, next);
    return next;
  }

  claimNext = async (
    leaseToken: string,
    now: Date,
    leaseUntil: Date,
    maxConcurrent: number,
  ): Promise<ResearchJob | null> => {
    const all = [...this.jobs.values()];
    const held = all.filter(
      (job) =>
        job.status === ResearchJobStatus.RUNNING &&
        job.leaseUntil !== null &&
        job.leaseUntil >= now,
    ).length;
    const next = all.find(
      (job) =>
        isActive(job) &&
        (job.nextRunAt <= now || job.cancelRequested || job.finishReason !== null) &&
        isUnowned(job, now),
    );
    if (held >= maxConcurrent || next === undefined) {
      return null;
    }
    return this.patch(next.id, {
      leaseToken,
      leaseUntil,
      status: ResearchJobStatus.RUNNING,
      resumeCount: next.resumeCount + (next.leaseToken === null ? 0 : 1),
    });
  };

  claimById = async (
    id: string,
    leaseToken: string,
    now: Date,
    leaseUntil: Date,
  ): Promise<ResearchJob | null> => {
    const job = this.job(id);
    return isActive(job) && isUnowned(job, now)
      ? this.patch(id, { leaseToken, leaseUntil, status: ResearchJobStatus.RUNNING })
      : null;
  };

  heartbeat = async (
    id: string,
    leaseToken: string,
    leaseUntil: Date,
  ): Promise<{ cancelRequested: boolean; finishing: boolean } | null> => {
    const job = this.job(id);
    return job.leaseToken !== leaseToken || job.status !== ResearchJobStatus.RUNNING
      ? null
      : this.held(this.patch(id, { leaseUntil }));
  };

  private held = (job: ResearchJob): { cancelRequested: boolean; finishing: boolean } => ({
    cancelRequested: job.cancelRequested,
    finishing: job.finishReason !== null,
  });

  checkpoint = async (input: DeepJobCheckpoint): Promise<ResearchJob | null> => {
    const job = this.job(input.jobId);
    if (job.leaseToken !== input.leaseToken || job.status !== ResearchJobStatus.RUNNING) {
      return null;
    }
    if (this.failNextResultCheckpoint && input.progressed !== undefined) {
      this.failNextResultCheckpoint = false;
      throw new Error('process died');
    }
    const rows = this.sources.get(job.id) ?? [];
    this.writeHits(rows, input);
    const tried = new Set(input.triedSourceIds ?? []);
    const untried = new Set(input.untriedSourceIds ?? []);
    for (const row of rows) {
      row.fetchTried = !untried.has(row.id) && (row.fetchTried || tried.has(row.id));
      const failed = input.failedPages?.find((entry) => entry.id === row.id);
      if (failed !== undefined) {
        row.failureCode = failed.failureCode;
      }
      const page = input.readPages?.find((read) => read.id === row.id);
      if (page !== undefined) {
        const { title, ...rest } = page;
        Object.assign(row, rest, title === null ? {} : { title }, { fetched: true });
      }
    }
    const current = new Map(Object.entries(job));
    const added = Object.fromEntries(
      Object.entries(input.add).map(([field, value]) => {
        const before = current.get(field) as number | bigint;
        return [field, typeof before === 'bigint' ? before + BigInt(value) : before + value];
      }),
    );
    return this.patch(job.id, {
      ...(added as Partial<ResearchJob>),
      leaseUntil: input.leaseUntil,
      sourcesFound: rows.length,
      ...(input.planState === undefined ? {} : { planState: structuredClone(input.planState) }),
      ...(input.consecutiveFailures === undefined
        ? {}
        : { consecutiveFailures: input.consecutiveFailures }),
      ...(input.progressed === true ? { resumeCount: 0 } : {}),
    });
  };

  private writeHits(rows: ResearchJobSource[], input: DeepJobCheckpoint): void {
    for (const hit of input.hits ?? []) {
      const existing = rows.find((row) => row.canonicalKey === hit.canonicalKey);
      if (existing === undefined) {
        rows.push({
          ...SOURCE_COLUMN_DEFAULTS,
          ...hit,
          id: `s${String(rows.length + 1)}`,
          jobId: input.jobId,
          fetchTried: false,
          fetched: false,
          contentHash: null,
          createdAt: new Date(),
        });
      } else {
        existing.score += hit.score;
      }
    }
  }

  release = async (
    id: string,
    leaseToken: string,
    nextRunAt: Date,
    failed: boolean,
  ): Promise<boolean> => {
    const job = this.job(id);
    if (job.leaseToken !== leaseToken || job.cancelRequested) {
      return false;
    }
    this.patch(id, {
      leaseToken: null,
      leaseUntil: null,
      nextRunAt,
      resumeCount: job.resumeCount + (failed ? 1 : 0),
    });
    return true;
  };

  findById = async (id: string): Promise<ResearchJob | null> => this.jobs.get(id) ?? null;

  releaseTokens = async (tokens: string[]): Promise<void> => {
    for (const job of this.jobs.values()) {
      if (job.leaseToken !== null && tokens.includes(job.leaseToken)) {
        this.patch(job.id, { leaseToken: null, leaseUntil: null });
      }
    }
  };

  finalize = async (final: DeepJobFinal): Promise<boolean> => {
    const job = this.job(final.job.id);
    if (job.leaseToken !== final.leaseToken || !isActive(job)) {
      return false;
    }
    this.finals.push(final);
    this.patch(job.id, {
      status: final.status,
      stopReason: final.stopReason,
      finishedAt: final.now,
      leaseToken: null,
      leaseUntil: null,
    });
    return true;
  };

  briefs = async (jobId: string, limit = 5000): Promise<DeepJobSourceBrief[]> =>
    [...(this.sources.get(jobId) ?? [])]
      .sort((a, b) => b.score - a.score || a.canonicalKey.localeCompare(b.canonicalKey))
      .slice(0, limit);

  readTotals = async (jobId: string): Promise<DeepJobReadTotals> => {
    const totals: DeepJobReadTotals = { hosts: new Map(), types: new Map(), languages: new Map() };
    for (const row of this.sources.get(jobId) ?? []) {
      if (!row.fetchTried) {
        continue;
      }
      totals.hosts.set(row.host, (totals.hosts.get(row.host) ?? 0) + 1);
      totals.types.set(row.sourceType, (totals.types.get(row.sourceType) ?? 0) + 1);
      totals.languages.set(row.language ?? '', (totals.languages.get(row.language ?? '') ?? 0) + 1);
    }
    return totals;
  };

  markSettled = async (id: string, now: Date): Promise<boolean> => {
    const job = this.job(id);
    if (job.settledAt !== null) {
      return false;
    }
    this.patch(id, { settledAt: now });
    return true;
  };

  unsettled = async (take: number): Promise<ResearchJob[]> =>
    [...this.jobs.values()]
      .filter(
        (job) =>
          !isActive(job) && job.status !== ResearchJobStatus.WRITING && job.settledAt === null,
      )
      .sort(
        (a, b) =>
          (a.leaseUntil?.getTime() ?? -1) - (b.leaseUntil?.getTime() ?? -1) ||
          (a.finishedAt?.getTime() ?? 0) - (b.finishedAt?.getTime() ?? 0),
      )
      .slice(0, take);

  noteSettleTry = async (id: string, now: Date): Promise<void> => {
    this.patch(id, { leaseUntil: now });
  };

  oldestUnsettledSince = async (): Promise<Date | null> => null;

  forBundle = async (jobId: string): Promise<ResearchJobSource[]> => [
    ...(this.sources.get(jobId) ?? []),
  ];
}

/** One keyless engine row, as the repository returns it. */
const ENGINE_ROW = {
  id: 'row-1',
  name: 'Free Search',
  kind: 'OLLAMA_WEB',
  encryptedSecret: null,
  publicConfig: null,
  costMicroUsdPerCall: null,
};

const ENABLED: DeepJobSettings = {
  ...DEEP_JOB_DEFAULT_SETTINGS,
  enabled: true,
  searchIntervalMs: 0,
};

const PLAN: DeepJobPlan = {
  planSlug: 'pro',
  monthlyJobs: 5,
  maxQueries: 100,
  maxPages: 40,
  maxMinutes: 30,
  maxCostMicroUsd: null,
};

const FACTS: DeepJobUserFacts = {
  readable: true,
  isAdmin: false,
  planSlug: 'pro',
  openTier: false,
  researchAllowed: true,
};

type SearchAnswer = {
  providers: Array<{ name: string; resultCount: number; errorCode: null }>;
  results: Array<Record<string, unknown>>;
  /** How many requests the answer took; a cached answer takes none. */
  searchRequestCount: number;
};

/**
 * Each query finds two pages of its own and one page every query finds. The two
 * new pages share one word nobody had before, so there is always a follow-up.
 */
export const searchAnswer = (query: string, index: number): SearchAnswer => ({
  providers: [{ name: 'Free Search', resultCount: 3, errorCode: null }],
  searchRequestCount: 1,
  results: [
    {
      url: `https://alpha-${String(index)}.example/page`,
      title: `Recycling silicon wafers ${String(index)}marker`,
      snippet: `Report ${query}`,
      score: 1,
      providerKind: 'OLLAMA_WEB',
      publishedAt: null,
    },
    {
      url: `https://beta-${String(index)}.example/page`,
      title: `Silicon recovery policy ${String(index)}marker`,
      snippet: `Policy on ${query}`,
      score: 0.9,
      providerKind: 'OLLAMA_WEB',
      publishedAt: null,
    },
    {
      url: 'https://common.example/overview',
      title: 'Overview',
      snippet: 'Common',
      score: 0.8,
      providerKind: 'OLLAMA_WEB',
      publishedAt: null,
    },
  ],
});

export type DeepHarness = {
  gapRound: Mock<(job: ResearchJob) => Promise<ResearchJob | null>>;
  store: FakeJobStore;
  worker: DeepJobWorkerManager;
  slices: DeepJobSliceManager;
  finalizer: DeepJobFinalizeManager;
  /** The engine call of the discovery step (one result page of one row). */
  executeExpansion: Mock;
  fetchPage: Mock;
  /** The social search port of the job's one social round. */
  social: { search: Mock };
  /** Registry numbers a test changes; every other key keeps its seeded default. */
  tuning: Record<string, number>;
  runApiPlatforms: Mock;
  persist: Mock;
  handOver: Mock;
  planEnsure: Mock;
  notify: Mock;
  events: { audit: Mock; finished: Mock };
  state: {
    settings: DeepJobSettings;
    plans: DeepJobPlan[];
    facts: DeepJobUserFacts;
    prices: UnitCosts;
    platforms: Array<Record<string, unknown>>;
    engines: Array<Record<string, unknown>>;
  };
};

export type HarnessOptions = {
  /** When given, every end path settles through it (the real end manager and settlement service). */
  allowance?: { settle: Mock };
  /** When given, the job asks it for the addresses an equal job left (public research reuse). */
  reuse?: { find: Mock };
  /** When given, paid calls are held on these charge rows and the options of a job run. */
  money?: { charges: object; models: object };
  /** When given, the video option of the slices. */
  video?: { turn: Mock };
  /** When given, a job at its accepted limit pauses through it. */
  pauses?: (parts: {
    store: FakeJobStore;
    finalizer: DeepJobFinalizeManager;
    settings: object;
    reader: object;
    events: object;
  }) => DeepJobPauseManager;
};

export function makeHarness(options: HarnessOptions = {}): DeepHarness {
  const store = new FakeJobStore();
  const state = {
    settings: { ...ENABLED },
    plans: [{ ...PLAN }],
    facts: { ...FACTS },
    prices: { ...NO_UNIT_COSTS },
    platforms: [{ accessMethod: 'SITE_SEARCH', domains: ['news.example'] }] as Array<
      Record<string, unknown>
    >,
    engines: [ENGINE_ROW] as Array<Record<string, unknown>>,
  };
  const tuning: Record<string, number> = {
    'research.deepDiscovery.pagesPerQuery': 1,
    // The size numbers sit above a test job's own caps, so the job's `maxPages` is the page cap (the lower wins).
    'research.deepDiscovery.standardMaxPages': 5000,
    'research.deepDiscovery.largeMaxPages': 5000,
    'research.deepDiscovery.readRetryBackoffMs': 0,
  };
  const reader = {
    get: (definition: { key: string; default: unknown }) =>
      tuning[definition.key] ?? definition.default,
  };
  const settings = {
    current: async () => ({ settings: state.settings, plans: state.plans }),
  };
  const governance = {
    current: async () => ({ settings: { unitCosts: state.prices }, plans: [] }),
  };
  const spend = new ResearchSpendService(
    governance as never,
    { addDirect: vi.fn(async () => {}) } as never,
  );
  let searches = 0;
  const executeExpansion = vi.fn(
    async (
      userId: string,
      dto: { query: string },
      row?: { costMicroUsdPerCall: number | null },
    ) => {
      searches += 1;
      // As the real search service does: the row's own price wins over the kind's.
      spend.record(
        userId,
        ResearchSpendKind.SEARCH,
        1,
        'OLLAMA_WEB',
        row?.costMicroUsdPerCall ?? null,
      );
      return searchAnswer(dto.query, searches);
    },
  );
  const fetchPage = vi.fn(async (userId: string, { url }: { url: string }) => {
    spend.record(userId, ResearchSpendKind.FETCH, 1);
    return { content: `Full text of ${url}. Recycling reached 85 percent.`, title: null };
  });
  const persist = vi.fn();
  // Deep research steps that need a platform model: off in these tests (an empty role), with their own specs.
  const handOver = vi.fn(async () => true);
  const planEnsure = vi.fn(async (context: { job: ResearchJob }) => context.job);
  const notify = vi.fn();
  const gapRound = vi.fn(async (_job: ResearchJob): Promise<ResearchJob | null> => null);
  const runApiPlatforms = vi.fn(
    async (userId: string, platforms: ReadonlyArray<{ slug: string; name: string }>) => {
      spend.record(userId, ResearchSpendKind.PLATFORM, platforms.length);
      return platforms.map(({ slug, name }) => ({
        slug,
        name,
        ok: true,
        results: [
          {
            url: `https://${slug}.example/paper`,
            title: `Paper from ${name}`,
            snippet: 'Abstract',
            score: 1,
            providerKind: `PLATFORM:${slug}`,
            publishedAt: null,
          },
        ],
      }));
    },
  );
  const events = { audit: vi.fn(), finished: vi.fn() };
  const ends =
    options.allowance === undefined
      ? undefined
      : new DeepJobEndManager(
          store as never,
          new DeepJobSettlementService(store as never, options.allowance as never, events as never),
          events as never,
        );
  const finalizer = new DeepJobFinalizeManager(
    store as never,
    store as never,
    { persistInBackground: persist } as never,
    { enabled: () => false, handOver, publish: vi.fn(async () => true) } as never,
    { notifyInBackground: notify } as never,
    ends,
  );
  const pacer = { wait: vi.fn(async () => 0), penalize: vi.fn() };
  const ledger =
    options.money === undefined
      ? undefined
      : new DeepJobLedgerService(options.money.charges as never);
  const engines = new DeepJobEnginesManager(
    { executeEnginePage: executeExpansion, engineIsOpen: async () => false } as never,
    { findForDeepResearch: async () => state.engines } as never,
    spend,
    ledger,
  );
  const social = { search: vi.fn(async () => ({ results: [], costMicroUsd: 0 })) };
  const searchManager = new DeepJobSearchManager(
    engines,
    { fetchPage } as never,
    store as never,
    pacer as never,
    undefined,
    ledger,
  );
  const optionsManager =
    ledger === undefined
      ? undefined
      : new DeepJobOptionsManager(
          options.money?.charges as never,
          ledger,
          store as never,
          store as never,
          { findEnabled: async () => state.platforms } as never,
          engines,
          searchManager,
          options.money?.models as never,
          new DeepPlannerLimitsService(reader as never),
          spend,
        );
  const slices = new DeepJobSliceManager(
    store as never,
    store as never,
    { findEnabled: async () => state.platforms } as never,
    { of: async () => state.facts } as never,
    searchManager,
    new DeepJobPagesManager({ fetchPage } as never, store as never, store as never, spend),
    spend,
    new DeepJobAcademicManager({ runApiPlatforms } as never),
    engines,
    new DeepJobSocialManager(social as never, spend),
    { ensure: planEnsure } as never,
    { run: vi.fn(async () => ({ lost: false, written: 0 })) } as never,
    { round: gapRound } as never,
    { saveStage: vi.fn(async () => true) } as never,
    new DeepPlannerLimitsService(),
    reader as never,
    undefined,
    undefined,
    optionsManager,
    undefined,
    options.reuse as never,
    options.video as never,
  );
  const worker = new DeepJobWorkerManager(
    store as never,
    settings as never,
    governance as never,
    slices,
    finalizer,
    { sweep: vi.fn(async () => {}) } as never,
    undefined,
    undefined,
    undefined,
    undefined,
    options.pauses?.({ store, finalizer, settings, reader, events }),
  );
  return {
    store,
    worker,
    slices,
    finalizer,
    executeExpansion,
    fetchPage,
    social,
    tuning,
    runApiPlatforms,
    persist,
    handOver,
    planEnsure,
    gapRound,
    notify,
    events,
    state,
  };
}
