import type { FreeSourceId } from '../enums/free-source-id.enum';

/** One address a free source named, already cleaned: untrusted text, never trusted structure. */
export type FreeSourceHit = {
  url: string;
  title: string;
  snippet: string;
  /** ISO date when the source said when it was published; null otherwise (a crawl date is not a publish date). */
  publishedAt: string | null;
  language: string | null;
};

/** What one adapter call is asked. */
export type FreeSourceRequest = {
  query: string;
  /** ISO 639-1 code and ISO 3166 country from the planner, or null. */
  language: string | null;
  country: string | null;
  /** Hosts the job already found results on; the address-index sources look for more pages there. */
  seedHosts: readonly string[];
  maxResults: number;
  maxBytes: number;
  timeoutMs: number;
  /** How many days back a news search looks. */
  lookbackDays: number;
  /** Waits for this source's turn (its published rate limit); called right before every network request. */
  beforeCall: () => Promise<void>;
};

export interface FreeSourceAdapter {
  readonly id: FreeSourceId;
  /** False when the source needs something that is not set (a key); the service then skips it quietly. */
  isReady(): boolean;
  /** Raw hits, not yet vetted. Throws on failure; the service catches. */
  search(request: FreeSourceRequest): Promise<FreeSourceHit[]>;
}

/** Every number free discovery uses, read once per slice from the registry (`research.deepFree.*`). */
export type FreeDiscoveryTunables = {
  enabled: Readonly<Record<FreeSourceId, boolean>>;
  minIntervalMs: Readonly<Record<FreeSourceId, number>>;
  queriesPerSlice: number;
  resultsPerCall: number;
  seedHosts: number;
  maxReplyBytes: number;
  callTimeoutMs: number;
  gdeltLookbackDays: number;
  rateLimitBackoffMs: number;
};

/** One query a slice asks, with what the planner knew about it. */
export type FreeDiscoveryQuery = {
  query: string;
  language: string | null;
  country: string | null;
};

export type FreeDiscoveryRequest = {
  queries: readonly FreeDiscoveryQuery[];
  seedHosts: readonly string[];
};

export type FreeDiscoveryHit = FreeSourceHit & {
  source: FreeSourceId;
  /** The query that produced it. */
  query: string;
  country: string | null;
};

export type FreeDiscoveryOutcome = {
  hits: FreeDiscoveryHit[];
  /** Sources that returned at least one hit. */
  used: FreeSourceId[];
  /** Sources that were asked and failed or were limited (never an error text). */
  failed: FreeSourceId[];
};

export type FreeSourceGetOptions = {
  /** Upper-case source name for error messages. */
  label: string;
  /** The exact hosts this source may be called on. */
  hosts: ReadonlySet<string>;
  maxBytes: number;
  timeoutMs: number;
  headers?: Record<string, string>;
  /** Waits for the source's turn; runs after the address was checked and right before the request is sent. */
  beforeCall: () => Promise<void>;
};
