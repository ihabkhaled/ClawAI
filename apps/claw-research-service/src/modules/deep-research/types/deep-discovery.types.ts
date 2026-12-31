import type { DeepLedgerJob } from './deep-ledger.types';
import type { DeepDateWindow } from './deep-research-scope.types';
import type {
  ResearchJobSource,
  ResearchReadRoute,
  ResearchSourceType,
  SearchProvider,
} from '../../../generated/prisma';
import type { DeepJobHit } from './deep-research.types';
import type { DeepJobReadFailure } from '../enums/deep-job-read-failure.enum';

/** Every number discovery uses, read once per slice from the registry (`research.deepDiscovery.*`). */
export type DeepDiscoveryTunables = {
  adaptiveRoutingEnabled: boolean;
  routingSampleQueries: number;
  routingEnginesPerQuery: number;
  maxQueriesWithoutNewSite: number;
  pagesPerQuery: number;
  resultsPerPage: number;
  rateLimitBackoffMs: number;
  maxPagesPerSite: number;
  maxSourceTypeSharePercent: number;
  maxLanguageSharePercent: number;
  deepRankSharePercent: number;
  newSiteSharePercent: number;
  extraCandidatePercent: number;
  readRetries: number;
  readRetryBackoffMs: number;
  standardMaxPages: number;
  largeMaxPages: number;
  standardMaxQueries: number;
  largeMaxQueries: number;
  standardMaxMinutes: number;
  largeMaxMinutes: number;
  standardMaxCostMicroUsd: number;
  largeMaxCostMicroUsd: number;
  maxLinksPerJob: number;
  readBatchSize: number;
  newsResolvePerSlice: number;
};

/**
 * One query the job sends, and what the planner knows about it. The planner (or the code-written fallback, with
 * every field null) supplies a list of these; the engines receive the language and country as filters.
 */
export type DeepJobQuerySpec = {
  query: string;
  language: string | null;
  country: string | null;
  sourceType: ResearchSourceType | null;
};

/** What the planner stored for a queued query, by `queryKeyOf(query)`. */
export type DeepJobQueryMeta = Pick<DeepJobQuerySpec, 'language' | 'country' | 'sourceType'>;

/** The bounds of one job after its size, the registry and the hard code ceilings were applied. */
export type DeepJobBounds = {
  maxQueries: number;
  maxMinutes: number;
  maxPages: number;
  maxLinks: number;
  /** Answered searches in a row with no new website before the job is saturated; 0 or absent = no such rule. */
  maxDrySiteQueries?: number;
  /** Null = no money cap. */
  maxCostMicroUsd: number | null;
};

/** One search engine row a job may ask, with what one call is estimated to cost. */
export type DeepJobEngine = {
  row: SearchProvider;
  /** Micro-USD per call: the row's own price, else the admin's price of its kind, else 0. */
  callPriceMicroUsd: number;
  /** What the search service itself already books for one answered call of this row. */
  bookedPriceMicroUsd: number;
  /** False when nobody set a price for this row and its kind is not free: a ledger job does not ask it. */
  priced: boolean;
  /** 1 when the row cannot be asked for a deeper page; absent when it can. */
  maxPages?: number;
};

/** A source as the selector sees it: where it ranked, what it is, how it was reached. */
export type DeepJobCandidate = Pick<
  ResearchJobSource,
  | 'id'
  | 'url'
  | 'canonicalKey'
  | 'host'
  | 'title'
  | 'score'
  | 'fetchTried'
  | 'rankPage'
  | 'rankPosition'
  | 'language'
  | 'sourceType'
>;

/** The shares and limits one selection works under, already turned into counts for this slice. */
export type DeepJobSelectionRules = {
  /** Pages the slice must read; the selector returns this many plus the extra candidates. */
  wanted: number;
  /** Extra candidates beyond `wanted`, held back as replacements. */
  extra: number;
  maxPerSite: number;
  maxSourceTypeSharePercent: number;
  maxLanguageSharePercent: number;
  deepRankSharePercent: number;
  newSiteSharePercent: number;
  /** Pages already read per host, per type and per language in earlier slices (the quotas span the job). */
  readHosts: ReadonlyMap<string, number>;
  readTypes: ReadonlyMap<string, number>;
  readLanguages: ReadonlyMap<string, number>;
};

/** What a selection returns: the pages to read now, and the replacements by source type. */
export type DeepJobSelection = {
  primary: DeepJobCandidate[];
  /** The same candidates the selector would pick next, in order, grouped by their source type. */
  reserve: Map<string, DeepJobCandidate[]>;
};

/** The outcome of one candidate after its retries. */
export type DeepJobReadOutcome =
  | { kind: 'READ'; id: string; page: DeepJobReadPageResult }
  | { kind: 'BLOCKED'; id: string; failure: DeepJobReadFailure }
  | { kind: 'FAILED'; id: string; failure: DeepJobReadFailure; attempts: number }
  /** Never fetched: the pages phase ended while it still waited behind other reads. It goes back to the unread pages. */
  | { kind: 'DEFERRED'; id: string };

export type DeepJobReadPageResult = {
  title: string | null;
  excerpt: string;
  contentHash: string;
  route: ResearchReadRoute;
};

/** The coverage ledger of one job, as counters (plan 6.4). Shown to the owner as honest counts. */
export type DeepJobCoverage = {
  searchesSent: number;
  searchesAnswered: number;
  linksSeen: number;
  pagesAttempted: number;
  pagesRead: number;
  pagesReplaced: number;
  pagesBlocked: number;
};

/** What a job has already tried to read, as counts (the quotas span the whole job, not one slice). */
export type DeepJobReadTotals = {
  hosts: Map<string, number>;
  types: Map<string, number>;
  languages: Map<string, number>;
};

/** What every engine answered for one query. */
/** What one engine row did for a job: requests, answers, links the job did not have, time. */
export type DeepEngineStats = { sent: number; answered: number; unique: number; ms: number };

/** One row's part of one query. */
export type DeepEngineAnswer = {
  rowId: string;
  sent: number;
  answered: number;
  keys: string[];
  ms: number;
};

export type DeepJobQueryAnswer = {
  byEngine?: DeepEngineAnswer[];
  hits: DeepJobHit[];
  /** Result-page requests sent and answered (a cache hit counts as answered). */
  sent: number;
  answered: number;
  cached: number;
  /** Engine names that returned at least one result. */
  engines: string[];
  /** An engine said "too many requests": that row was set aside, the others went on. */
  rateLimited: boolean;
  /** The owner's search allowance refused a call: nothing more may be asked. */
  allowanceRefused: boolean;
  /** The job's money cap had no room for a call. */
  moneyRefused: boolean;
};

export type DeepJobQueryRequest = {
  /** Publication window the engines are asked for; absent = any date. */
  window?: DeepDateWindow | null;
  /** Set for a job that holds money before every paid call. */
  ledger?: DeepLedgerJob;
  /** The price line that pays; absent = the job itself. */
  lineKey?: string;
  userId: string;
  query: string;
  meta: DeepJobQueryMeta | undefined;
  weight: number;
  engines: readonly DeepJobEngine[];
  tunables: DeepDiscoveryTunables;
  /** Row id to the time (ms since epoch) it may be asked again; rows set aside by an earlier query of this slice. */
  pausedUntil: Map<string, number>;
  now: () => number;
};

/** What one slice's reading runs with. */
export type DeepJobPagesInput = {
  tunables: DeepDiscoveryTunables;
  bounds: DeepJobBounds;
  /** True when searching is over (cap, saturation, no engines): this slice only reads what was found. */
  draining: boolean;
};

/** What one slice's searches run with. */
export type DeepJobProviderReadOptions = {
  /** The shortest provider text that counts as the page. */
  minChars: number;
  concurrency: number;
  deadlineMs: number;
  /** Would a fetch of this address be allowed (domain policy and robots.txt)? */
  mayUse: (url: string) => Promise<boolean>;
};

export type DeepJobSearchInput = {
  /** Websites the job already has, for the new-site stop rule; absent = not counted. */
  knownHosts?: Set<string>;
  /** The queries charged to this slice, in order. */
  queries: readonly string[];
  /** What the planner said about a queued query, by `queryKeyOf(query)`. */
  meta: Readonly<Record<string, DeepJobQueryMeta>>;
  knownKeys: Set<string>;
  engines: readonly DeepJobEngine[];
  tunables: DeepDiscoveryTunables;
  /** The job's time bound now (its own cap or its size's, the lower); the slice stops searching when it is used. */
  maxMinutes?: number;
  /** Money still free under the job's cap, counting what this slice has already spent; null = no cap. */
  moneyLeft: () => number | null;
  /** The price line that pays for these searches; absent = the job itself. */
  lineKey?: string;
};

/** What one slice works under, read once at its start so it never sees two values of a setting. */
export type DeepJobSliceRules = {
  tunables: DeepDiscoveryTunables;
  bounds: DeepJobBounds;
};

/** One social search for a job: the money is counted against `jobId`, which is never sent to a vendor. */
export type DeepJobSocialRequest = {
  jobId: string;
  query: string;
  languages: readonly string[];
  /** Money the job may still spend under its cap, vendor spend included; null = no cap. The port stays within it. */
  budgetMicroUsd: number | null;
};

/** What the social port returns: ordinary search results with their platform, plus what the vendors charged. */
export type DeepJobSocialOutcome = {
  results: ReadonlyArray<{
    url: string;
    title: string;
    snippet?: string | null;
    publishedAt?: string | null;
    platform: string;
  }>;
  costMicroUsd: number;
  /** Calls that failed or timed out but may still be billed by the vendor, at their estimate. Booked like measured cost. */
  estimatedMicroUsd?: number;
};

/** The paid reads of one wave: each takes its share before it starts and gives it back when it ends. */
export type BudgetShares = {
  /** Money this read may spend; null = the job has no cap. */
  take: () => number | null;
  giveBack: (share: number | null) => void;
};

/** Which pages of one wave got their turn, and whether any more may start. */
export type PageTurns = {
  started: Set<string>;
  over: () => boolean;
  /** Ends the phase now: nothing more starts, what is being read is left to finish. */
  stop: () => void;
  begin: (id: string) => void;
};
