// The admin side of the fake API: search providers, the source catalogue, platforms, governance and the Deep
// research dashboard. Stateful where a screen edits (providers), fixed where it only reads.
export type Answer = { status: number; payload: unknown };
type Row = Record<string, unknown>;

const NOW = '2026-12-17T09:00:00.000Z';

function provider(id: string, name: string, kind: string, priority: number, enabled = true): Row {
  return {
    id, kind, name, description: `${name} search`, baseUrl: `https://${kind.toLowerCase()}.example.test`,
    hasSecret: true, secretVersion: 1, enabled, priority, status: enabled ? 'ACTIVE' : 'DISABLED',
    publicConfig: {}, allowlistDomains: [], blocklistDomains: [], timeoutMs: 15000,
    lastValidatedAt: NOW, validationError: null, createdAt: NOW, updatedAt: NOW,
    needsKey: true, vendor: kind.toLowerCase(), creditExhaustedAt: null,
  };
}

let providers: Row[] = [];
let sources: Row[] = [];

export function resetResearch(): void {
  providers = [
    provider('prov-1', 'SerpAPI main', 'SERPAPI', 10),
    provider('prov-2', 'Serpent backup', 'SERPENT', 20),
    provider('prov-3', 'Old vendor', 'APIFY', 30, false),
  ];
  sources = Array.from({ length: 30 }, (_, index) => ({
    id: `src-${index + 1}`,
    domain: `site${index + 1}.example.test`,
    name: `Example outlet ${index + 1}`,
    homeUrl: `https://site${index + 1}.example.test`,
    sourceType: ['NEWS', 'AGENCY', 'FORUM', 'BLOG'][index % 4],
    countries: index % 2 === 0 ? ['EG'] : ['US'],
    languages: index % 2 === 0 ? ['ar'] : ['en'],
    ownershipLabel: ['STATE', 'MAINSTREAM', 'INDEPENDENT', 'UNKNOWN'][index % 4],
    ownershipSource: null, feedUrl: null, readRoute: 'LIVE',
    lastVerdict: index % 5 === 0 ? null : 'READ_LIVE', lastProbedAt: index % 5 === 0 ? null : NOW,
    successCount: 4, failureCount: index % 7, enabled: index % 6 !== 0, isSystem: index % 3 === 0,
  }));
}
resetResearch();

const TEMPLATES: Row[] = [
  { id: 'tpl-serpapi', slug: 'serpapi', vendor: 'serpapi', label: 'SerpAPI', description: 'Google results', kind: 'SERPAPI', baseUrl: 'https://serpapi.example.test', engines: [{ id: 'google', label: 'Google' }, { id: 'bing', label: 'Bing' }], needsKey: true, blank: false, isSystem: true, timeoutMs: 15000, defaultPriority: 10, costMicroUsdPerCall: 5000 },
  { id: 'tpl-serpent', slug: 'serpent', vendor: 'serpent', label: 'Serpent', description: null, kind: 'SERPENT', baseUrl: 'https://serpent.example.test', engines: [], needsKey: true, blank: false, isSystem: true, timeoutMs: 15000, defaultPriority: 20, costMicroUsdPerCall: 2000 },
  { id: 'tpl-custom', slug: 'custom', vendor: 'custom', label: 'Custom JSON search', description: null, kind: 'CUSTOM_HTTP', baseUrl: '', engines: [], needsKey: false, blank: true, isSystem: true, timeoutMs: 15000, defaultPriority: 50, costMicroUsdPerCall: null },
];

const KINDS: Row[] = ['SERPAPI', 'SERPENT', 'APIFY', 'CUSTOM_HTTP'].map((kind) => ({
  kind, label: kind, brand: kind, purpose: 'SEARCH', defaultBaseUrl: `https://${kind.toLowerCase()}.example.test`,
  key: kind === 'CUSTOM_HTTP' ? 'OPTIONAL' : 'REQUIRED', fields: [], engines: [],
}));

function emptyStatus(byStatus = 0): Row {
  return Object.fromEntries(['QUEUED', 'RUNNING', 'WRITING', 'COMPLETED', 'COMPLETED_PARTIAL', 'CANCELLED', 'FAILED'].map((s) => [s, byStatus]));
}

export function handleResearch(method: string, path: string, query: URLSearchParams, body: Row): Answer | null {
  if (path === '/research/search-provider-templates') return { status: 200, payload: TEMPLATES };
  if (path === '/research/search-providers/kinds') return { status: 200, payload: KINDS.map(({ kind, label, brand, purpose }) => ({ kind, label, brand, purpose })) };
  if (path === '/research/search-providers/kinds/details') return { status: 200, payload: KINDS };
  if (path === '/research/fetch-strategies') return { status: 200, payload: [{ kind: 'DIRECT', enabled: true, tier: 1 }, { kind: 'READER', enabled: true, tier: 2 }, { kind: 'ARCHIVE', enabled: false, tier: 3 }] };
  if (path === '/research/search-providers/choices') return { status: 200, payload: providers.map(({ id, name, kind }) => ({ id, name, kind })) };
  if (path === '/research/search-providers' && method === 'GET') return { status: 200, payload: providers };
  if (path === '/research/search-providers' && method === 'POST') {
    const row = { ...provider(`prov-${providers.length + 1}`, String(body['name'] ?? 'New'), String(body['kind'] ?? 'CUSTOM_HTTP'), 40), ...body };
    providers = [...providers, row];
    return { status: 201, payload: row };
  }
  if (path === '/research/search-providers/from-template') {
    const row = provider(`prov-${providers.length + 1}`, String(body['name'] ?? 'From template'), 'SERPAPI', 40);
    providers = [...providers, row];
    return { status: 201, payload: row };
  }
  if (path === '/research/search-providers/vendor-key') return { status: 200, payload: { vendor: String(body['vendor'] ?? ''), updated: 2, enabled: 2 } };
  const one = /^\/research\/search-providers\/([^/]+)(?:\/([a-z-]+))?$/u.exec(path);
  if (one !== null && one[1] !== 'kinds') {
    const id = decodeURIComponent(one[1] ?? '');
    const found = providers.find((row) => row['id'] === id);
    if (found === undefined) return { status: 404, payload: { message: 'not found' } };
    const action = one[2];
    if (action === 'duplicate') {
      const copy = { ...found, id: `prov-${providers.length + 1}`, name: String(body['name'] ?? `${String(found['name'])} copy`), hasSecret: false };
      providers = [...providers, copy];
      return { status: 201, payload: copy };
    }
    if (action === 'try') return { status: 200, payload: { ok: true, latencyMs: 180, query: 'example query', results: [{ title: 'Example result', url: 'https://result.example.test/a', snippet: 'A snippet.' }] } };
    if (action === 'usage') return { status: 200, payload: { providerId: id, name: found['name'], runs: 3, sameVendorRows: [], onlyAskableProvider: false, deepResearchOnly: false } };
    if (action === 'clear-credit') return { status: 204, payload: null };
    if (action === 'test') return { status: 200, payload: { healthy: true, latencyMs: 120 } };
    if (method === 'PATCH') {
      providers = providers.map((row) => (row['id'] === id ? { ...row, ...body } : row));
      return { status: 200, payload: providers.find((row) => row['id'] === id) };
    }
    if (method === 'DELETE') {
      providers = providers.filter((row) => row['id'] !== id);
      return { status: 204, payload: null };
    }
    return { status: 200, payload: found };
  }

  if (path === '/research/catalog/sources' && method === 'GET') {
    const text = (query.get('q') ?? '').toLowerCase();
    const rows = sources.filter((row) => text === '' || String(row['domain']).includes(text) || String(row['name']).toLowerCase().includes(text));
    const limit = Number(query.get('limit') ?? '25');
    const page = Math.max(1, Number(query.get('page') ?? '1'));
    return { status: 200, payload: { data: rows.slice((page - 1) * limit, page * limit), meta: { total: rows.length, page, limit, totalPages: Math.max(1, Math.ceil(rows.length / limit)) } } };
  }
  if (path === '/research/catalog/sources' && method === 'POST') {
    const row = { ...sources[0], id: `src-${sources.length + 1}`, ...body, lastVerdict: null };
    sources = [row, ...sources];
    return { status: 201, payload: row };
  }
  const src = /^\/research\/catalog\/sources\/([^/]+)(\/probe)?$/u.exec(path);
  if (src !== null) {
    const id = decodeURIComponent(src[1] ?? '');
    if (src[2] !== undefined) return { status: 200, payload: { verdict: 'READ_LIVE', readRoute: 'LIVE', httpStatus: 200, textLength: 4200, reason: null } };
    sources = sources.map((row) => (row['id'] === id ? { ...row, ...body } : row));
    return { status: 200, payload: sources.find((row) => row['id'] === id) };
  }

  if (path === '/research/platforms' && method === 'GET') {
    return { status: 200, payload: [{ id: 'plat-1', slug: 'news-site', name: 'News site search', category: 'NEWS', accessMethod: 'SITE_SEARCH', apiKind: null, domains: ['news.example.test'], languages: [], enabled: true, priority: 10, maxResults: 10, timeoutMs: 10000, notes: null }] };
  }

  if (path === '/research/governance' && method === 'GET') {
    return { status: 200, payload: { settings: { level5Enabled: false, fallbackMaxDepth: 3, levelBudgets: [{ queries: 3, pages: 6 }], unitCosts: { search: {}, platformCall: 0, pageFetch: 0, pageExtract: 0 }, updatedBy: null, updatedAt: null }, plans: [{ planSlug: 'pro', maxDepth: 3, monthlyDeepRuns: 10, monthlyBudgetMicroUsd: null }], defaultLevelBudgets: [{ queries: 3, pages: 6 }] } };
  }
  if (path === '/research/governance/costs') return { status: 200, payload: { days: 30, since: NOW, totals: { runs: 4, deepRuns: 1, searchCalls: 20, platformCalls: 0, pageFetches: 30, pageExtracts: 30, costMicroUsd: 120000 }, pricesSet: true, users: [], threads: [] } };
  if (path === '/research/governance/provider-health') return { status: 200, payload: { since: NOW, providers: providers.map((row) => ({ id: row['id'], name: row['name'], kind: row['kind'], enabled: row['enabled'], status: row['status'], breakerOpen: false, ok: 40, failed: 2, timeout: 1, skipped: 0, failureRate: 0.05 })) } };

  if (path === '/research/deep/admin/dashboard') {
    return {
      status: 200,
      payload: {
        windowDays: Number(query.get('days') ?? '7'), from: NOW, generatedAt: NOW,
        switches: { enabled: true, platformJobsPerDay: 200, jobsToday: 7, platformMonthlyBudgetMicroUsd: 50_000_000, monthCostMicroUsd: 3_500_000 },
        queue: { queued: 2, running: 1, writing: 0, oldestQueuedWaitSeconds: 45 },
        jobs: { total: 40, byStatus: emptyStatus(5), byPlan: [{ planSlug: 'pro', total: 25, byStatus: emptyStatus(3) }, { planSlug: null, total: 5, byStatus: emptyStatus(1) }], partialShare: 0.12, failedShare: 0.05 },
        measures: { k1PageSuccess: 0.87, k2SearchSuccess: 0.95, k3JobSuccess: 1, pagesAttempted: 900, pagesRead: 783, pagesReplaced: 40, pagesBlocked: 77, searchesSent: 200, searchesAnswered: 190 },
        failedSources: [{ code: 'BLOCKED', count: 40 }, { code: 'TIMEOUT', count: 12 }],
        readRoutes: [{ code: 'LIVE', count: 600 }, { code: 'FEED', count: 120 }],
        spend: { vendorToday: { spentMicroUsd: 400_000, capMicroUsd: 5_000_000, source: 'LEDGER' }, windowCostMicroUsd: 3_500_000, windowVendorCostMicroUsd: 1_200_000 },
        refunds: { jobs: 2, paidJobs: 1, paidValueMicroUsd: 1_000_000 },
      },
    };
  }
  if (path === '/research/deep/admin/jobs') {
    const rows = Array.from({ length: 35 }, (_, index) => ({
      id: `dj-${index + 1}`, userId: `user-${(index % 5) + 1}`, status: ['COMPLETED', 'FAILED', 'RUNNING'][index % 3], stopReason: null, planSlug: index % 2 === 0 ? 'pro' : 'starter',
      origin: 'PAGE', size: 'STANDARD', billing: 'INCLUDED', language: 'en', pagesAttempted: 40, pagesRead: 35, sourcesFound: 50, activeMs: 120000,
      costMicroUsd: 400000, vendorCostMicroUsd: 100000, priceMicroUsd: 0, removedByOwner: false, createdAt: NOW, finishedAt: NOW,
    }));
    const limit = Number(query.get('limit') ?? '25');
    const page = Math.max(1, Number(query.get('page') ?? '1'));
    return { status: 200, payload: { data: rows.slice((page - 1) * limit, page * limit), meta: { total: rows.length, page, limit, totalPages: Math.ceil(rows.length / limit) } } };
  }
  return null;
}
