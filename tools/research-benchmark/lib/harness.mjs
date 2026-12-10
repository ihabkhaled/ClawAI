// Runs ONE corpus scenario through the real ResearchManager. Only the edges are
// fake: search providers, page reads and the database. Query planning, provider
// merge, fusion, fetch selection, dedupe, safety filtering and validation are
// the product's own code.
import { ResearchManager } from '../../../apps/claw-research-service/src/modules/research/managers/research.manager.ts';
import { MultiQuerySearchManager } from '../../../apps/claw-research-service/src/modules/research/managers/multi-query-search.manager.ts';
import { ResearchEvidenceStoreService } from '../../../apps/claw-research-service/src/modules/research/services/research-evidence-store.service.ts';
import { mergeProviderResults } from '../../../apps/claw-research-service/src/modules/search/utilities/merge-provider-results.utility.ts';

/** Key of the scenario's main query in `search`: whatever the product sends first. */
const PRIMARY = '$primary';

/** The page served for a URL: written in the corpus, or generated filler for a search hit. */
export function pageOf(scenario, url) {
  const written = scenario.pages[url];
  if (written !== undefined) {
    return { title: written.title, text: written.text, links: written.links ?? [] };
  }
  const listed = Object.values(scenario.search).some((providers) =>
    Object.values(providers).some((urls) => urls.includes(url)),
  );
  return listed
    ? { title: `Filler ${url}`, text: `Background page published at ${url} only.`, links: [] }
    : null;
}

function hitOf(scenario, url) {
  const page = pageOf(scenario, url);
  return {
    id: url,
    title: page?.title ?? url,
    url,
    snippet: (page?.text ?? '').slice(0, 120),
    publishedAt: null,
    freshness: null,
    score: 0.9,
    providerKind: 'OLLAMA_WEB',
  };
}

function searchFake(scenario, queries) {
  const answer = (query, key) => {
    const providers = scenario.search[key] ?? {};
    const sets = Object.entries(providers).map(([provider, urls]) => ({
      provider,
      results: urls.map((url) => hitOf(scenario, url)),
    }));
    const names = sets.map((set) => set.provider);
    return {
      runId: 'bench-search',
      providerId: 'bench-provider',
      providerName: names[0] ?? 'Ollama Web',
      providerKind: 'OLLAMA_WEB',
      selectionMode: 'AUTO',
      mode: 'AUTO_ALL',
      providers: names.map((name) => ({
        name,
        kind: 'OLLAMA_WEB',
        status: 'OK',
        latencyMs: 1,
        resultCount: providers[name].length,
        errorCode: null,
      })),
      fallbackUsed: false,
      attemptedProviders: names,
      searchRequestCount: names.length,
      query,
      results: mergeProviderResults(sets),
      latencyMs: 1,
    };
  };
  const primary = async (_userId, dto) => {
    queries.push(dto.query);
    return answer(dto.query, PRIMARY);
  };
  return {
    findGoogleProvider: async () => null,
    execute: primary,
    executeCached: primary,
    executeExpansion: async (_userId, dto) => {
      queries.push(dto.query);
      return answer(dto.query, dto.query);
    },
  };
}

function fetchFake(scenario, fetched) {
  return {
    fetchPage: async (_userId, dto) => {
      fetched.push(dto.url);
      const page = pageOf(scenario, dto.url);
      if (page === null) {
        throw new Error('not in the corpus');
      }
      return {
        url: dto.url,
        finalUrl: dto.url,
        httpStatus: 200,
        mimeType: 'text/html',
        title: page.title,
        content: page.text,
        links: page.links,
        byteSize: page.text.length,
        cacheHit: false,
        latencyMs: 1,
      };
    },
  };
}

/** `{ bundle, stored, queries, fetched }` of one scenario. Throws when the run did not complete. */
export async function runScenario(scenario) {
  const queries = [];
  const fetched = [];
  const stored = [];
  let saved = null;
  const runs = {
    create: async () => ({ id: `bench-${scenario.id}` }),
    update: async (id, data) => {
      saved = data;
      return { id, ...data };
    },
  };
  const sources = {
    createMany: async (rows) => {
      stored.push(...rows);
      return rows.length;
    },
    findRecentByThread: async () => [],
  };
  const search = searchFake(scenario, queries);
  const unused = (name) =>
    new Proxy(
      {},
      {
        get: (_target, key) => {
          throw new Error(`research benchmark: unexpected call ${name}.${String(key)}`);
        },
      },
    );
  const manager = new ResearchManager(
    runs,
    search,
    fetchFake(scenario, fetched),
    unused('scrape'),
    unused('usage'),
    unused('siteCrawl'),
    unused('siteAudit'),
    new MultiQuerySearchManager(search, unused('platformSearch')),
    new ResearchEvidenceStoreService(sources),
  );
  await manager.run('bench-user', scenario.request);
  if (saved?.bundle === undefined) {
    throw new Error(
      `${scenario.id}: the research run did not complete: ${String(saved?.errorMessage)}`,
    );
  }
  return { bundle: saved.bundle, stored, queries, fetched };
}
