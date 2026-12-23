#!/usr/bin/env node
// A small, typed fake of the services the Deep research screens talk to, for the browser lane only.
// It stands in for auth-service (sign-in, entitlements, the public plan catalogue) and research-service
// (`/research/deep/**`, the search providers and the source catalogue), so a test can put the screens in
// every state (switched off, refused, empty, failing, slow) without the shared local stack and without any
// real job, spend or vendor call. Headless tests only; it never listens beyond 127.0.0.1.
//
//   node fake-api.mts            listens on DR_BROWSER_API_PORT (default 3211)
//   POST /__fake/state  {patch}  merge into the scenario    POST /__fake/reset   back to the defaults
//   GET  /__fake/log             requests seen, with the ones nothing answered in `unhandled`
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { seedJobs, type FakeJob } from './fake-data.mts';
import { handleChat } from './fake-chat.mts';
import { handlePlugins } from './fake-plugins.mts';
import { handleResearch, resetResearch } from './fake-research.mts';

const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env['DR_BROWSER_API_PORT'] ?? '3211');
const PERMISSION_FILE = resolve(HERE, '../../../apps/claw-frontend/src/enums/permission.enum.ts');

type Role = 'ADMIN' | 'USER';
type Json = Record<string, unknown> | unknown[] | null;

export type Scenario = {
  /** The signed-in account. */
  role: Role;
  /** The account's language preference, as the profile carries it (EN, AR, ...). */
  language: string;
  /** The account's appearance preference (LIGHT, DARK, SYSTEM). */
  appearance: string;
  /** What an ordinary (non-admin) account may do; the plugin lane adds PLUGINS_USE and CHAT_USE. */
  userPermissions: string[];
  /** The plan slug the account is on. */
  planSlug: string;
  /** The public catalogue carries the Deep research fields: the second launch key. */
  launched: boolean;
  /** Deep research jobs per month each public plan carries in the catalogue (null = no cap). */
  planJobs: Record<string, number | null>;
  /** What the Deep research preflight (can this model write the report?) answers. */
  preflightWarnings: string[];
  preflightFits: boolean;
  /** Deep research eligibility, as research-service answers it. */
  eligibility: Record<string, unknown>;
  jobs: FakeJob[];
  /** An HTTP status to answer the jobs list with instead of the jobs (0 = normal). */
  jobsStatus: number;
  /** Milliseconds every jobs list answer is held back. */
  jobsDelayMs: number;
  /** An HTTP status to answer start, cancel and delete with (0 = normal). */
  mutationStatus: number;
  /** The `code` field of that refusal, for example DEEP_RESEARCH_NO_CREDIT_OR_LIMIT. */
  mutationCode: string;
  admin: Record<string, unknown>;
  dashboard: Record<string, unknown>;
};

const ALLOWANCE = {
  size: 'STANDARD',
  limit: 5,
  used: 2,
  remaining: 3,
  priceMicroUsd: 1_000_000,
  creditAvailableMicroUsd: 5_000_000,
  exempt: false,
  blockedBy: null,
};

function defaults(): Scenario {
  return {
    role: 'ADMIN',
    language: 'EN',
    appearance: 'LIGHT',
    userPermissions: ['RESEARCH_USE'],
    planSlug: 'pro',
    launched: true,
    preflightWarnings: [],
    preflightFits: true,
    planJobs: { free: 0, starter: 1, pro: 5, unlimited: null },
    eligibility: {
      available: true,
      reason: null,
      caps: { maxQueries: 20, maxPages: 40, maxMinutes: 30, maxCostMicroUsd: null },
      pricesSet: true,
      estimatedMaxCostMicroUsd: 1_000_000,
      monthlyJobs: 5,
      jobsUsedThisMonth: 2,
      allowance: ALLOWANCE,
      queueLength: 0,
      running: 0,
    },
    jobs: seedJobs(),
    jobsStatus: 0,
    jobsDelayMs: 0,
    mutationStatus: 0,
    mutationCode: '',
    admin: {
      settings: {
        enabled: true,
        maxConcurrentJobs: 2,
        maxQueuedJobs: 20,
        maxActiveJobsPerUser: 1,
        platformJobsPerDay: 200,
        platformMonthlyBudgetMicroUsd: null,
        maxQueriesPerJob: 40,
        maxPagesPerJob: 120,
        maxMinutesPerJob: 45,
        searchIntervalMs: 1000,
      },
      plans: [
        {
          planSlug: 'pro',
          monthlyJobs: 5,
          maxQueries: 20,
          maxPages: 40,
          maxMinutes: 30,
          maxCostMicroUsd: null,
        },
      ],
      usage: { activeJobs: 1, queuedJobs: 0, jobsToday: 7, monthCostMicroUsd: 3_500_000 },
      planDefaults: {
        monthlyJobs: 0,
        maxQueries: 10,
        maxPages: 20,
        maxMinutes: 15,
        maxCostMicroUsd: null,
      },
    },
    dashboard: {},
  };
}

let scenario: Scenario = defaults();
const seen: string[] = [];
const unhandled: string[] = [];
/** The bodies of the jobs started, newest last, so a test can check what the page asked for. */
const started: Record<string, unknown>[] = [];
/** The chat messages sent, newest last (the body of `POST /chat-messages`). */
const sent: Record<string, unknown>[] = [];

function plans(launched: boolean): Json {
  const base = (slug: string, name: string, order: number, usd: number, jobs: number | null) => ({
    id: `plan-${slug}`,
    slug,
    name,
    description: `${name} plan`,
    displayOrder: order,
    isDefault: slug === 'free',
    isPopular: slug === 'pro',
    isPublic: true,
    isActive: true,
    currency: 'USD',
    isTrial: false,
    trialDurationDays: null,
    paygCreditPercentBps: 3000,
    priceMonthly: usd === 0 ? null : usd,
    priceYearly: null,
    lifecycleStatus: 'ACTIVE',
    replacementPlanId: null,
    retiredAt: null,
    monthlyProviderCostCeilingMicroUsd: null,
    allowedCostClasses: [],
    dailyTokenQuota: 100_000 * (order + 1),
    weeklyTokenQuota: null,
    monthlyTokenQuota: null,
    maxChatsPerDay: null,
    maxMessagesPerDay: null,
    maxWorkspaceConnections: null,
    maxContextPacks: null,
    maxMemoryItems: null,
    prices:
      usd === 0
        ? []
        : [
            {
              id: `price-${slug}`,
              planId: `plan-${slug}`,
              billingInterval: 'MONTHLY',
              currency: 'USD',
              amountMinor: usd * 100,
              version: 1,
              isActive: true,
            },
          ],
    features: [],
    ...(launched
      ? {
          deepResearchJobsPerMonth: jobs,
          deepResearchJobSize: 'STANDARD',
          deepResearchOveragePriceMicroUsd: 1_000_000,
        }
      : {}),
  });
  return [
    base('free', 'Free', 0, 0, scenario.planJobs['free'] ?? 0),
    base('starter', 'Starter', 1, 9, scenario.planJobs['starter'] ?? 1),
    base('pro', 'Pro', 2, 29, scenario.planJobs['pro'] ?? 5),
    base('unlimited', 'Unlimited', 3, 99, scenario.planJobs['unlimited'] ?? null),
  ];
}

function permissions(): string[] {
  const text = readFileSync(PERMISSION_FILE, 'utf8');
  return [...text.matchAll(/=\s*'([A-Z_]+)'/gu)].map((match) => match[1] ?? '');
}

function user(): Record<string, unknown> {
  const admin = scenario.role === 'ADMIN';
  return {
    id: admin ? 'user-admin' : 'user-normal',
    email: admin ? 'admin@example.test' : 'person@example.test',
    username: admin ? 'admin' : 'person',
    firstName: admin ? 'Ada' : 'Pat',
    lastName: 'Tester',
    role: scenario.role,
    permissions: admin ? permissions() : scenario.userPermissions,
    mustChangePassword: false,
    isSuperAdmin: admin,
    languagePreference: scenario.language,
    appearancePreference: scenario.appearance,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function entitlements(): Record<string, unknown> {
  const admin = scenario.role === 'ADMIN';
  const gates = Object.fromEntries(
    [
      'allowCompareMode',
      'allowJudgeMode',
      'allowResearchMode',
      'allowCriticReview',
      'allowWorkspaces',
      'allowMemory',
      'allowContextPacks',
      'allowConsensusMode',
      'allowEscalationChain',
      'allowRepairLab',
      'allowTaskDecomposer',
      'allowBestOfN',
      'allowVerifier',
      'allowPipelineLab',
      'allowCostEnsemble',
      'allowRolePack',
      'allowImageGeneration',
      'allowHelperVision',
      'allowTextToSpeech',
      'allowPlugins',
    ].map((key) => [key, true]),
  );
  return {
    userId: admin ? 'user-admin' : 'user-normal',
    role: scenario.role,
    isAdmin: admin,
    permissions: admin ? permissions() : scenario.userPermissions,
    plan: {
      id: `plan-${scenario.planSlug}`,
      slug: scenario.planSlug,
      name: scenario.planSlug,
      isTrial: false,
      trialEndsAt: null,
      isTrialExpired: false,
      featureGates: gates,
      limits: {
        dailyTokens: 500_000,
        weeklyTokens: null,
        monthlyTokens: null,
        chatsPerDay: null,
        messagesPerDay: null,
        workspaceConnections: null,
        contextPacks: null,
        memoryItems: null,
        deepResearchJobsPerMonth: 5,
        deepResearchJobSize: 'STANDARD',
      },
    },
    featureAccess: {},
    allowedModels: [],
    allowedProviders: [],
    quota: {
      dailyLimit: 500_000,
      used: 1000,
      remaining: 499_000,
      unlimited: false,
      adminBypass: admin,
    },
  };
}

/** A fixed switch, never a lookup keyed by the query, so no query value can choose the function (CodeQL js/unvalidated-dynamic-method-call). */
function sortValueOf(sort: string): (job: FakeJob) => string | number {
  switch (sort) {
    case 'status':
      return (job) => job.status;
    case 'title':
      return (job) => job.title.toLowerCase();
    case 'duration':
      return (job) => job.activeSeconds;
    case 'sources':
      return (job) => job.pagesRead;
    case 'billing':
      return (job) => job.billing;
    case 'origin':
      return (job) => job.origin;
    default:
      return (job) => job.createdAt;
  }
}

function listJobs(query: URLSearchParams): Json {
  const text = (query.get('q') ?? '').toLowerCase();
  let rows = scenario.jobs.filter((job) => {
    if (text !== '' && !job.title.toLowerCase().includes(text)) return false;
    for (const key of ['status', 'origin', 'billing', 'language'] as const) {
      const wanted = query.get(key);
      if (wanted !== null && wanted !== '' && job[key === 'language' ? 'language' : key] !== wanted)
        return false;
    }
    const report = query.get('hasReport');
    if (report === 'true' && !job.hasReport) return false;
    if (report === 'false' && job.hasReport) return false;
    return true;
  });
  const sort = query.get('sort') ?? 'createdAt';
  const dir = query.get('order') === 'asc' ? 1 : -1;
  const pick = sortValueOf(sort);
  rows = [...rows].sort((a, b) => (pick(a) < pick(b) ? -dir : pick(a) > pick(b) ? dir : 0));
  const limit = Number(query.get('limit') ?? '25');
  const page = Math.max(1, Number(query.get('page') ?? '1'));
  return {
    data: rows.slice((page - 1) * limit, page * limit),
    meta: {
      total: rows.length,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(rows.length / limit)),
    },
  };
}

function detail(id: string): Json {
  const job = scenario.jobs.find((candidate) => candidate.id === id);
  if (job === undefined) return null;
  return {
    ...job,
    stopReason: null,
    questions: [],
    threadId: null,
    runId: `run-${job.id}`,
    cancelRequested: false,
    caps: { maxQueries: 20, maxPages: 40, maxMinutes: 30, maxCostMicroUsd: null },
    queriesUsed: job.queriesRun,
    pagesUsed: job.pagesRead,
    sourcesFound: job.pagesRead + 6,
    failedQueries: 0,
    searchCalls: job.queriesRun,
    pageFetches: job.pagesRead,
    costMicroUsd: 400_000,
    waitingUntil: null,
    startedAt: job.createdAt,
    finishedAt: job.hasReport ? job.createdAt : null,
    bundle: null,
    report: null,
    reportMarkdown: job.hasReport
      ? `# ${job.title}\n\nPanels are recycled in three steps.\n\n## Findings\n\n- Glass is recovered first [1].\n- Silicon is the hard part [2].\n\n## Sources\n\n1. Example news\n2. Example agency\n`
      : null,
    reportWordCount: job.hasReport ? 30 : null,
    sources: job.hasReport
      ? [
          {
            id: 's1',
            url: 'https://news.example.test/a',
            host: 'news.example.test',
            title: 'Recycling report',
            sourceType: 'NEWS',
            language: 'en',
            readRoute: 'LIVE',
            ownershipLabel: 'MAINSTREAM',
            ownershipSource: null,
            read: true,
            failureCode: null,
            citationIndex: 1,
          },
          {
            id: 's2',
            url: 'https://agency.example.test/b',
            host: 'agency.example.test',
            title: 'Agency statement',
            sourceType: 'AGENCY',
            language: 'ar',
            readRoute: 'FEED',
            ownershipLabel: 'STATE',
            ownershipSource: 'state-funded',
            read: true,
            failureCode: null,
            citationIndex: 2,
          },
          {
            id: 's3',
            url: 'https://blog.example.test/c',
            host: 'blog.example.test',
            title: null,
            sourceType: 'BLOG',
            language: 'en',
            readRoute: 'LIVE',
            ownershipLabel: 'INDEPENDENT',
            ownershipSource: null,
            read: false,
            failureCode: 'BLOCKED',
            citationIndex: null,
          },
        ]
      : [],
  };
}

const bodies = new WeakMap<IncomingMessage, Record<string, unknown>>();

/** The JSON body of a request, read once: later calls get the same object. */
async function body(request: IncomingMessage): Promise<Record<string, unknown>> {
  const cached = bodies.get(request);
  if (cached !== undefined) return cached;
  const parsed = await readBody(request);
  bodies.set(request, parsed);
  return parsed;
}

async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString('utf8');
  try {
    return text === '' ? {} : (JSON.parse(text) as Record<string, unknown>);
  } catch {
    return {};
  }
}

function send(response: ServerResponse, status: number, payload: Json | string = null): void {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload ?? {});
  response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  response.end(status === 204 ? undefined : text);
}

/**
 * A browser context may carry a `fake-session` cookie (`ROLE|LANGUAGE|APPEARANCE`), so two accounts (an ordinary
 * user and an administrator, English or Arabic, light or dark) can be signed in one after the other without any
 * request to `/__fake/state`. Without the cookie the scenario's own values stay.
 */
function applySession(request: IncomingMessage): void {
  const cookie = /(?:^|;\s*)fake-session=([^;]+)/u.exec(request.headers.cookie ?? '')?.[1];
  if (cookie === undefined) return;
  const [role, language, appearance] = decodeURIComponent(cookie).split('|');
  if (role === 'ADMIN' || role === 'USER') scenario.role = role;
  if (language !== undefined && language !== '') scenario.language = language;
  if (appearance !== undefined && appearance !== '') scenario.appearance = appearance;
}

async function route(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const url = new URL(request.url ?? '/', 'http://fake.local');
  const path = url.pathname.replace(/^\/api\/v1/u, '');
  const method = request.method ?? 'GET';
  seen.push(`${method} ${path}${url.search}`);
  applySession(request);

  if (path === '/__fake/reset') {
    scenario = defaults();
    resetResearch();
    seen.length = 0;
    unhandled.length = 0;
    started.length = 0;
    sent.length = 0;
    return send(response, 200, { ok: true });
  }
  if (path === '/__fake/state') {
    scenario = { ...scenario, ...((await body(request))['patch'] as Partial<Scenario>) };
    return send(response, 200, { ok: true });
  }
  if (path === '/__fake/log') return send(response, 200, { seen, unhandled, started, sent });

  if (path === '/internal/plans/catalog') return send(response, 200, plans(scenario.launched));
  if (path === '/admin/plans' && method === 'GET') return send(response, 200, plans(true));
  if (path === '/plans/public' || path === '/plans')
    return send(response, 200, plans(scenario.launched));
  if (path === '/auth/web-session/refresh' || path === '/auth/refresh') {
    return send(response, 200, { tokens: { accessToken: 'fake-access-token' }, user: user() });
  }
  if (path === '/auth/web-session/logout') return send(response, 204);
  if (path === '/auth/login')
    return send(response, 200, { tokens: { accessToken: 'fake-access-token' }, user: user() });
  if (path === '/auth/me' || path === '/users/me') return send(response, 200, user());
  if (path === '/auth/me/entitlements') return send(response, 200, entitlements());

  if (path === '/research/deep/eligibility') return send(response, 200, scenario.eligibility);
  if (path === '/research/deep/jobs' && method === 'GET') {
    if (scenario.jobsDelayMs > 0)
      await new Promise((done) => setTimeout(done, scenario.jobsDelayMs));
    if (scenario.jobsStatus !== 0)
      return send(response, scenario.jobsStatus, { message: 'fake failure' });
    return send(response, 200, listJobs(url.searchParams));
  }
  if (path === '/research/deep/jobs' && method === 'POST') {
    if (scenario.mutationStatus !== 0)
      return send(response, scenario.mutationStatus, {
        message: 'fake refusal',
        code: scenario.mutationCode,
      });
    const asked = await body(request);
    started.push(asked);
    scenario.jobs = [
      {
        ...seedJobs()[0]!,
        id: `job-new-${scenario.jobs.length}`,
        title: String(asked['topic'] ?? 'New job'),
        status: 'QUEUED',
        hasReport: false,
      },
      ...scenario.jobs,
    ];
    return send(response, 202, detail(scenario.jobs[0]!.id));
  }
  const one = /^\/research\/deep\/jobs\/([^/]+)(\/cancel)?$/u.exec(path);
  if (one !== null) {
    const id = decodeURIComponent(one[1] ?? '');
    if (scenario.mutationStatus !== 0 && method !== 'GET')
      return send(response, scenario.mutationStatus, {
        message: 'fake refusal',
        code: scenario.mutationCode,
      });
    if (method === 'DELETE') {
      scenario.jobs = scenario.jobs.filter((job) => job.id !== id);
      return send(response, 204);
    }
    if (one[2] !== undefined) {
      scenario.jobs = scenario.jobs.map((job) =>
        job.id === id ? { ...job, status: 'CANCELLED' } : job,
      );
      return send(response, 200, detail(id));
    }
    const found = detail(id);
    return found === null
      ? send(response, 404, { message: 'not found' })
      : send(response, 200, found);
  }
  if (path === '/research/deep/admin') {
    if (method === 'PATCH')
      scenario.admin = {
        ...scenario.admin,
        settings: { ...(scenario.admin['settings'] as object), ...(await body(request)) },
      };
    return send(response, 200, scenario.admin);
  }

  const admin = handleResearch(method, path, url.searchParams, await body(request));
  if (admin !== null) return send(response, admin.status, admin.payload as Json);

  if (path === '/chat-messages' && method === 'POST') sent.push(await body(request));
  const plugins = handlePlugins(method, path);
  if (plugins !== null) return send(response, plugins.status, plugins.payload as Json);
  const chat = handleChat(method, path, scenario);
  if (chat !== null) return send(response, chat.status, chat.payload as Json);

  // Export as PDF/Word: the file service converts, the page polls, then downloads with the session.
  if (path === '/file-generations/export')
    return send(response, 202, { generationId: 'gen-1', status: 'QUEUED' });
  if (path === '/file-generations/gen-1') {
    return send(response, 200, {
      id: 'gen-1',
      status: 'COMPLETED',
      provider: 'fake',
      model: 'fake',
      prompt: '',
      format: 'PDF',
      filename: 'report.pdf',
      createdAt: '2026-12-17T10:00:00.000Z',
      assets: [
        {
          id: 'asset-1',
          downloadUrl: '/api/v1/file-generations/gen-1/download',
          createdAt: '2026-12-17T10:00:00.000Z',
          expiresAt: null,
          expiredAt: null,
        },
      ],
    });
  }
  if (path === '/file-generations/gen-1/download') {
    response.writeHead(200, { 'content-type': 'application/pdf' });
    return void response.end('%PDF-1.4\n%fake\n');
  }

  unhandled.push(`${method} ${path}`);
  return send(response, 404, { message: `fake api has no ${method} ${path}` });
}

createServer((request, response) => {
  route(request, response).catch((error: unknown) => {
    send(response, 500, { message: String(error) });
  });
}).listen(PORT, '127.0.0.1', () => {
  console.log(`fake api on http://127.0.0.1:${PORT}`);
});
