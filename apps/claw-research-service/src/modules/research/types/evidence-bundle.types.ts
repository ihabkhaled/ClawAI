import type { FetchStrategyKind, PlatformCategory } from '../../../generated/prisma';
import type { PageExtractionKind } from '../../fetch/enums/page-extraction-kind.enum';
import type { ProviderSelectionMode } from '../../../common/enums/provider-selection-mode.enum';
import type { ResearchWorkflowKind } from '../../../common/enums/research-workflow-kind.enum';
import type { AuditFinding } from './audit-finding.types';
import type { ResearchRunStats } from './research-engine.types';
import type { EvidenceMedia } from './media-frontier.types';
import type { CredibilityLevel } from '../../validation/enums/credibility-level.enum';
import type { SourceClass } from '../../validation/enums/source-class.enum';
import type { EvidenceValidation } from '../../validation/types/validation.types';
import type {
  EvidenceFetchReportEntry,
  EvidenceFetchSummary,
  FetchBatchStatus,
} from './fetch-batch.types';

/**
 * How a fetched page was actually read (ADR-121): the tier that served it and
 * the trail before it. Kind and outcome only: never a URL, a body or an error text.
 */
export type EvidenceFetchProvenance = {
  strategy: FetchStrategyKind;
  attempts: Array<{ kind: FetchStrategyKind; outcome: 'SUCCESS' | 'BLOCKED' | 'ERROR' }>;
  /** Which extractor produced the text (visible page, embedded state, site adapter). Additive. */
  extraction?: PageExtractionKind;
  /** The site adapter's fixed name from `SITE_ADAPTERS`, when one read the page. Additive. */
  siteAdapter?: string;
  /** True when the page stayed a thin shell on every tier: it was NOT read. Additive. */
  thin?: true;
};

/** Single citation unit that gets passed to the final answering model. */
export type EvidenceItem = {
  /** Stable id for citation rendering (e.g. [1]). */
  id: string;
  title: string | null;
  url: string;
  /** Short snippet or extracted excerpt (truncated). */
  snippet: string;
  /** Which tool produced this item. */
  source: 'search' | 'fetch' | 'scrape' | 'repo';
  /** Which provider kind produced this item (e.g. TAVILY, OLLAMA_WEB). */
  providerKind: string | null;
  publishedAt: string | null;
  fetchedAt: string | null;
  /** Confidence in usefulness for this intent (0..1). */
  confidence: number;
  /**
   * Profile-specific structured data (headings, outline, tables, …)
   * populated by the SEARCH_FETCH_EXTRACT workflow. Undefined for
   * plain search/fetch items.
   */
  structured?: Record<string, unknown>;
  /** Which fetch tier served this page. Absent for search hits and cache hits (not measured, so not claimed). */
  fetch?: EvidenceFetchProvenance;
  /**
   * How the page fetch for this item ended (ADR-211). Additive: set on the
   * search hit whose page was opened, and on the fetched page itself.
   */
  fetchStatus?: FetchBatchStatus;
  /** Research engine (B2), additive: the query that found this item (primary first). */
  query?: string;
  /** Research engine (B1), additive: the research round of the turn that produced it. */
  round?: number;
  /** Research engine (B2), additive: sha256 hex of the normalised (lower-case, whitespace-collapsed) text. */
  contentHash?: string;
  /** Research engine (B1), additive: served from this thread's earlier run, not fetched now. */
  reusedFromRunId?: string;
  /**
   * Research engine (B3), additive, platform runs only: slug of the registry
   * platform that returned it, or whose domain its host matches.
   */
  platform?: string;
  /** Research engine (B3), additive: that platform's category. */
  platformCategory?: PlatformCategory;
  /** Additive: the page instructs a model, so its text was not passed on. The link stays. */
  instructionsWithheld?: true;
  /** Research validation (B5), additive: what kind of publisher this is and how credible. */
  credibility?: { sourceClass: SourceClass; level: CredibilityLevel };
  /** B5, additive: id of the item whose text this one copies; the two count once. */
  syndicationOf?: string;
  /** Media research (B6), additive: the page's own captions, timed; also appended to `snippet`. */
  media?: EvidenceMedia;
  /** Cross-site frontier (B6), additive: the read page that linked to this one. */
  discoveredFrom?: string;
};

/** A trace entry describing a phase of the research run. */
export type ResearchTraceEntry = {
  phase: string;
  status: 'ok' | 'warning' | 'error' | 'skipped';
  latencyMs: number | null;
  message: string | null;
  timestamp: string;
};

/** Normalized bundle passed to the final model. */
export type EvidenceBundle = {
  intent: string;
  workflow: ResearchWorkflowKind;
  requestedModel: string | null;
  requestedProvider: string | null;
  providerSelection: {
    providerId: string | null;
    providerName: string | null;
    providerKind: string | null;
    selectionMode: ProviderSelectionMode;
    fallbackUsed: boolean;
    attemptedProviders: string[];
  };
  helperModels: string[];
  toolsUsed: string[];
  items: EvidenceItem[];
  /** Warnings, failed tools, truncation notes. */
  warnings: string[];
  generatedAt: string;
  /** "detailed" keeps full snippets, "compressed" trims to ~200 chars each. */
  mode: 'detailed' | 'compressed';
  /**
   * Confidence-scored observations computed from `items` — currently only
   * populated for `SITE_CRAWL` by `SiteAuditManager`. Every id in a
   * finding's `evidenceItemIds` refers to an id in this bundle's own
   * `items`, computed AFTER truncation/dedup so a finding never cites an
   * item that was trimmed out of the bundle it lives in.
   */
  auditFindings?: AuditFinding[];
  /** One row per page the parallel fetch phases opened or tried (ADR-211). */
  fetchReport?: EvidenceFetchReportEntry[];
  /** Wall time versus summed page time of the fetch phases (ADR-211). */
  fetchSummary?: EvidenceFetchSummary;
  /** Research engine B1+B2 counters; present only when the request sent an engine field. */
  stats?: ResearchRunStats;
  /**
   * Research validation (B5, additive): source scores, copy groups, the claim
   * graph with evidence statuses and verbatim quotes, disagreements and a
   * timeline. Search runs with at least one item; never on a site crawl.
   */
  validation?: EvidenceValidation;
};

export type BuildEvidenceInput = {
  intent: string;
  workflow: ResearchWorkflowKind;
  requestedModel: string | null;
  requestedProvider: string | null;
  providerSelection: EvidenceBundle['providerSelection'];
  helperModels: string[];
  toolsUsed: string[];
  items: EvidenceItem[];
  warnings: string[];
  mode?: 'detailed' | 'compressed';
  /** Items kept; defaults to EVIDENCE_MAX_ITEMS. A crawl sized above it raises it, or pages that were fetched and billed would be thrown away. */
  maxItems?: number;
};
