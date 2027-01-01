import type { CatalogProtocol } from '../enums/catalog-protocol.enum';
import type {
  ResearchOwnershipLabel,
  ResearchProbeVerdict,
  ResearchReadRoute,
  ResearchSourceType,
} from '../../../generated/prisma';

/** One line of the seed after parsing, one domain per row. */
export type CatalogSeedRow = {
  domain: string;
  sourceType: ResearchSourceType;
  countries: string[];
  languages: string[];
};

/** A link found by a reader. Title and summary are page text: hostile, short, never an instruction. */
export type CatalogFeedItem = {
  url: string;
  title: string | null;
  publishedAt: string | null;
  summary: string | null;
};

export type CatalogReadResult = {
  protocol: CatalogProtocol;
  route: ResearchReadRoute;
  /** The address the items came from; saved as the source's feed when it worked. */
  feedUrl: string;
  items: CatalogFeedItem[];
};

export type CatalogReadAttempt = {
  protocol: CatalogProtocol;
  url: string;
  ok: boolean;
  reason: string | null;
};

export type CatalogProbeOutcome = {
  domain: string;
  verdict: ResearchProbeVerdict;
  route: ResearchReadRoute | null;
  protocol: CatalogProtocol | null;
  feedUrl: string | null;
  itemCount: number;
  attempts: CatalogReadAttempt[];
  latencyMs: number;
};

export type CatalogSourceView = {
  id: string;
  domain: string;
  name: string;
  homeUrl: string;
  sourceType: ResearchSourceType;
  countries: readonly string[];
  languages: readonly string[];
  ownershipLabel: ResearchOwnershipLabel;
  ownershipSource: string | null;
  feedUrl: string | null;
  readRoute: ResearchReadRoute | null;
  lastVerdict: ResearchProbeVerdict | null;
  lastProbedAt: Date | null;
  successCount: number;
  failureCount: number;
  enabled: boolean;
  isSystem: boolean;
};

/** What other slices get: a source and the facts needed to pick it, with its feed when it has one. */
export type CatalogSourceBrief = {
  id: string;
  domain: string;
  name: string;
  homeUrl: string;
  sourceType: ResearchSourceType;
  countries: readonly string[];
  languages: readonly string[];
  ownershipLabel: ResearchOwnershipLabel;
  ownershipSource: string | null;
  feedUrl: string | null;
  readRoute: ResearchReadRoute | null;
  lastVerdict: ResearchProbeVerdict | null;
};

/** A feed item of a catalogue source, in the shape discovery takes a search hit. */
export type CatalogDiscoveryCandidate = {
  url: string;
  title: string | null;
  publishedAt: string | null;
  snippet: string | null;
  sourceId: string;
  domain: string;
  countries: readonly string[];
  languages: readonly string[];
  sourceType: ResearchSourceType;
  ownershipLabel: ResearchOwnershipLabel;
  discoveredVia: 'CATALOG_FEED';
};

export type CatalogSourceFilter = {
  countries?: string[];
  languages?: string[];
  types?: ResearchSourceType[];
  verdicts?: ResearchProbeVerdict[];
  search?: string;
  enabled?: boolean;
  withFeedOnly?: boolean;
  unprobed?: boolean;
};

export type CatalogImportSummary = {
  received: number;
  updated: number;
  unknownDomains: string[];
  rejected: number;
  /** Present and true for a preview: nothing was written. */
  dryRun?: boolean;
};

/** What one probe saves on the source row. */
export type CatalogProbeSave = {
  verdict: ResearchProbeVerdict;
  route: ResearchReadRoute | null;
  feedUrl: string | null;
};

/** The limits of one catalogue-wide probe, from the registry (rule 76). */
export type CatalogProbeRunLimits = {
  concurrency: number;
  pauseMs: number;
  maxSources: number;
  sourceTimeoutMs: number;
};

/** The nightly probe's switch, size and hour, from the registry. */
export type CatalogNightlyProbeSettings = {
  enabled: boolean;
  sources: number;
  hourUtc: number;
};

/** A probe run as the admin screen sees it (progress included). */
export type CatalogProbeRunView = {
  id: string;
  kind: 'MANUAL' | 'NIGHTLY';
  status: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'CANCELLED' | 'FAILED';
  scopeCountry: string | null;
  scopeType: string | null;
  total: number;
  done: number;
  readable: number;
  failed: number;
  cancelRequested: boolean;
  lastError: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  createdAt: Date;
};

export type CatalogBlockView = {
  id: string;
  domain: string;
  reason: string;
  reference: string | null;
  createdBy: string;
  createdAt: Date;
};
