// Types for the compare-mode research enricher. Extracted per the
// no-inline-declarations rule so the manager file stays small.

import { type ResearchMode } from '../../../common/enums/research-mode.enum';
import { type ResearchTranscript } from './research-transcript.types';

export type ResearchEnrichInput = {
  mode: ResearchMode;
  query: string;
  /**
   * The search provider the USER chose.
   *
   * Absent from this type until 2026-09-11, which is why the composer's
   * provider dropdown was decorative on every compare and orchestration flow:
   * the enricher's outbound body was literally `{ query, maxResults }`, so
   * research-service took its AUTO branch and picked the top of a score map —
   * while the transcript went on recording the provider the user had picked.
   * The UI reported a provider that did not run.
   */
  providerId?: string;
  /** Bearer header in the form `Bearer <token>` (forwarded to research-service). */
  userAuthHeader: string;
  /**
   * Set only when `query` is what the user typed: a direct audio or video link in it is then transcribed (ADR-251).
   * A model-written follow-up search never sets it.
   */
  userId?: string;
  /** Number of search hits to request from research-service. */
  topResults?: number;
  /** Number of URLs to fetch/extract after the search step. */
  topFetch?: number;
  /**
   * Thread id for the live SSE stream. When provided, the enricher emits
   * RESEARCH_PROGRESS lifecycle frames (started / sources_found / fetching /
   * completed / failed) on the chat-service SSE bus so the FE rich-progress
   * panel can show live web-research activity. Omit it for callers that
   * don't have a thread (tests, background batch jobs).
   */
  threadId?: string;
  /** The answering model's context window when known; else the conservative default sizes the evidence. */
  contextWindowTokens?: number;
  /**
   * For a search whose evidence joins sources the model already has (a promised or requested follow-up, ADR-244):
   * given the sources that will be shown, answers the number the first one gets. Absent: they start at 1.
   */
  numberSources?: (sources: readonly ResearchSource[]) => number;
};

// ─── Orchestration-shared input/output ─────────────────────────────────────
// Used by EVERY orchestration manager (consensus, escalation, repair,
// decompose, best-of-n, cost-ensemble, verify, pipeline, role-pack) to share
// the SAME web-research enrichment pipeline that parallel/compare already
// runs. The manager calls `enrichForOrchestration` ONCE at the top of its
// background execution method, prepends `systemPrompt` to whatever system
// prompt it would otherwise pass, and persists `transcript` on every
// assistant ChatMessage it writes (via `metadata.researchTranscript`).

export type ResearchOrchestrationInput = {
  /** Stream thread id for live SSE rich-progress frames. */
  threadId: string;
  /** Selected research mode (NONE / SEARCH / SEARCH_FETCH / SEARCH_EXTRACT). */
  mode: ResearchMode | undefined;
  /** User-typed query (almost always the user message content). */
  query: string;
  /** Set when `query` is a model's own text (a repair of its answer): links in it are nobody's typed links. */
  modelWrittenQuery?: boolean;
  /**
   * Raw bearer token (no `Bearer ` prefix). Empty string is allowed — the
   * helper returns an empty-transcript + warning when no token is available.
   */
  userToken: string;
  /** Optional provider id requested by the user, persisted on the transcript. */
  providerId?: string;
  /** The answering model's context window when the caller knows it (sizes the evidence budget). */
  contextWindowTokens?: number;
};

export type ResearchOrchestrationResult = {
  /**
   * Null when mode=NONE/undefined OR enrichment was skipped (no token).
   * Non-null on success AND on transparent failure (warnings populated).
   */
  transcript: ResearchTranscript | null;
  /**
   * Evidence block ready to PREPEND to the manager's system prompt. Empty
   * string when there was nothing to enrich with — caller can safely
   * concatenate without further guards.
   */
  systemPrompt: string;
};

export type ResearchSource = {
  title: string;
  url: string;
  /** The number the model was shown, only when it is not the source's place in the list. */
  number?: number;
  snippet?: string;
  extracted?: string;
  /** Provenance: the search providers that returned this page, when research-service said. */
  foundBy?: string[];
};

export type ResearchEnrichResult = {
  /** Pre-formatted evidence block ready to prepend to a system prompt. */
  evidence: string;
  sources: ResearchSource[];
  mode: ResearchMode;
  searchRequestCount: number;
  fetchRequestCount: number;
  /**
   * The provider that ACTUALLY ran, as reported by research-service.
   *
   * Not the one that was requested. They differ whenever selection falls back,
   * and a transcript that records the request rather than the outcome is how
   * the UI came to name a provider that never executed.
   */
  providerId?: string;
  providerName?: string;
  /** True when the requested provider failed and another one answered. */
  fallbackUsed?: boolean;
  /** Names of the providers that searched, when research-service reported them (ADR-212). */
  providers?: string[];
  /** Notices for the user: a search that timed out or failed, sources left out to fit (ADR-212). */
  warnings?: string[];
};

/**
 * The provider fields carried out of a search, extracted rather than written as
 * a `Pick<..., 'a' | 'b'>` because the eslint config bans string-literal unions
 * in logic files — and a named type is what the next reader wants anyway.
 */
export type ResearchProviderOutcome = {
  providerId?: string;
  providerName?: string;
  fallbackUsed?: boolean;
  providers?: string[];
};

// ─── Wire shapes for research-service HTTP responses ───────────────────────

export type ResearchSearchEntry = {
  id?: string;
  title?: string | null;
  url: string;
  snippet?: string | null;
  publishedAt?: string | null;
  providerKind?: string | null;
  /** Every provider (by name) that returned this page after the merge (ADR-210). */
  providers?: string[];
};

export type ResearchSearchWireResponse = {
  runId?: string;
  providerId?: string;
  providerName?: string;
  providerKind?: string;
  selectionMode?: string;
  fallbackUsed?: boolean;
  results?: ResearchSearchEntry[];
  warnings?: string[];
  searchRequestCount?: number;
  /** Additive (ADR-210): one entry per provider considered. Absent on the old shape. */
  providers?: unknown;
  /** Additive (ADR-210): AUTO_ALL or EXPLICIT. Absent on the old shape. */
  mode?: string;
};

export type ResearchFetchWireResponse = {
  url: string;
  finalUrl?: string;
  httpStatus?: number;
  mimeType?: string | null;
  title?: string | null;
  content?: string;
  links?: string[];
  byteSize?: number;
  cacheHit?: boolean;
  latencyMs?: number;
  rawHtml?: string;
};
