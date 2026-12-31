import type { DeepResearchQuoteLine } from '@claw/shared-types';

import type { ResearchMode } from '@/enums/research-mode.enum';
import type { ResearchProviderSelectionMode } from '@/enums/research-provider-selection-mode.enum';
import type { ResearchProviderStatus } from '@/enums/research-provider-status.enum';
import type { DeepResearchDisclosureDecision } from '@/types/deep-research-disclosure.types';
import type { DeepResearchScopeDraft, DeepResearchScopeWire } from '@/types/deep-research.types';
import type { ResearchProviderKind } from '@/types/research-provider-kind.types';

export type ResearchOptions = {
  mode: ResearchMode;
  providerId?: string;
  /** Deep research only: the user saw this job's price and agreed. Never kept between sends. */
  confirmedPaid?: boolean;
  /** The price (micro-USD) the user saw; sent only together with confirmedPaid. */
  confirmedPriceMicroUsd?: number;
  /** Deep research only: the budget bought for this one job (micro-USD); equal to the price agreed to. */
  budgetMicroUsd?: number;
  /** The options added to that budget, at the quoted prices. */
  deepResearchOptions?: DeepResearchQuoteLine[];
  /** One id per press of Send, kept for its retries and for the consent retry. */
  clientRequestId?: string;
  /** Deep research only: what the report should look at most closely (optional, capped). */
  focus?: string;
  /** Deep research only: the user chose the smaller report because the allowance does not cover the full one. */
  smallerReport?: boolean;
  /** The answer to the Deep research privacy warning. */
  disclosureConsent?: DeepResearchDisclosureDecision;
  /** Deep research only: the languages and source dates picked; absent = automatic. */
  scope?: DeepResearchScopeDraft;
};

/** What a Deep research send adds to a surface request body (next to `researchMode`). */
export type DeepResearchSurfaceFields = {
  /** The user saw this job's price and agreed. */
  confirmedPaid?: boolean;
  /** The price (micro-USD) the user saw; the server refuses the send if it changed. */
  confirmedPriceMicroUsd?: number;
  /** The budget bought for this job (micro-USD); the server holds it from credit. */
  budgetMicroUsd?: number;
  /** The options added to that budget, at the quoted prices. */
  deepResearchOptions?: DeepResearchQuoteLine[];
  /** One id per press of Send, so a repeat can never start a second job. */
  clientRequestId?: string;
  /** What the report should look at most closely; sent as the job's `focus`. */
  focus?: string;
  /** The user chose the smaller report; sent only when the server offered it. */
  smallerReport?: boolean;
  /** The answer to the Deep research privacy warning. */
  disclosureConsent?: DeepResearchDisclosureDecision;
} & DeepResearchScopeWire;

/**
 * The wire fields every chat and orchestration request carries when the
 * user asked for web research.
 *
 * Every lab DTO in chat-service already spreads `researchFields`, and every
 * lab manager already calls `enrichForOrchestration` — the whole path was
 * dead only because no lab frontend ever put these two keys on a payload.
 *
 * Both are optional on purpose: the object is spread into a request and is
 * EMPTY when the mode is NONE, so "no research" reaches the backend as an
 * absent field rather than as an explicit NONE, exactly like `fileIds`.
 */
export type OrchestrationResearchPayload = DeepResearchSurfaceFields & {
  researchMode?: ResearchMode;
  researchProviderId?: string;
};

/**
 * What the chat research picker may know about a provider: no URL, no config, no key state. The full row is
 * `SanitizedResearchProvider`, read by administrators only (the list route is admin only).
 */
export type ResearchProviderChoice = {
  id: string;
  kind: ResearchProviderKind;
  name: string;
  enabled: boolean;
};

export type SanitizedResearchProvider = {
  id: string;
  kind: ResearchProviderKind;
  name: string;
  description: string | null;
  baseUrl: string;
  hasSecret: boolean;
  secretVersion: number;
  enabled: boolean;
  priority: number;
  status: ResearchProviderStatus;
  publicConfig: Record<string, unknown>;
  allowlistDomains: string[];
  blocklistDomains: string[];
  timeoutMs: number;
  lastValidatedAt: string | null;
  validationError: string | null;
  createdAt: string;
  updatedAt: string;
  /** Admin list only: what the template era added. Rows made before templates have none of these. */
  templateId?: string | null;
  vendor?: string | null;
  needsKey?: boolean;
  deepResearchOnly?: boolean;
  /** Millionths of a dollar one call costs; null means the platform-wide price. */
  costMicroUsdPerCall?: number | null;
  creditExhaustedAt?: string | null;
};

/** One page-reading tier as the admin API reports it (`GET /research/fetch-strategies`). */
export type FetchStrategyStatus = {
  kind: string;
  enabled: boolean;
  tier: number;
};

/** How a page was read: the fetch tier that served it and the trail before it (kind + outcome only). */
export type ResearchFetchProvenance = {
  strategy: string;
  attempts: Array<{ kind: string; outcome: string }>;
};

export type ResearchEvidenceItem = {
  id: string;
  title: string | null;
  url: string;
  snippet: string;
  source: string;
  providerKind: string | null;
  publishedAt: string | null;
  fetchedAt: string | null;
  confidence: number;
  /** True when the runs list sent a cut snippet; GET /research/runs/:id has the whole text. Absent otherwise. */
  snippetTruncated?: boolean;
  /** Absent for search hits and cached pages. */
  fetch?: ResearchFetchProvenance;
};

export type ResearchEvidenceBundle = {
  intent: string;
  workflow: string;
  requestedModel: string | null;
  requestedProvider: string | null;
  providerSelection: {
    providerId: string | null;
    providerName: string | null;
    providerKind: string | null;
    selectionMode: ResearchProviderSelectionMode;
    fallbackUsed: boolean;
    attemptedProviders: string[];
  };
  helperModels: string[];
  toolsUsed: string[];
  items: ResearchEvidenceItem[];
  warnings: string[];
  generatedAt: string;
  mode: string;
};

export type ResearchTraceEntry = {
  phase: string;
  status: string;
  latencyMs: number | null;
  message: string | null;
  timestamp: string;
};

export type ResearchRun = {
  id: string;
  userId: string;
  requestedModel: string | null;
  requestedProvider: string | null;
  workflow: string;
  intent: string;
  status: string;
  bundle: ResearchEvidenceBundle | Record<string, never>;
  trace: ResearchTraceEntry[];
  errorMessage: string | null;
  /** Why the run failed, as a stable code; absent from an older research-service. */
  errorCode?: string | null;
  /** The translation key of the failure (`research.runError.<CODE>`); absent from an older service. */
  errorMessageKey?: string | null;
  startedAt: string;
  completedAt: string | null;
};

export type CreateResearchProviderRequest = {
  kind: ResearchProviderKind;
  name: string;
  description?: string;
  baseUrl: string;
  secretConfig?: Record<string, string>;
  publicConfig?: Record<string, unknown>;
  enabled?: boolean;
  priority?: number;
  allowlistDomains?: string[];
  blocklistDomains?: string[];
  timeoutMs?: number;
};

export type ProviderHealthResult = {
  healthy: boolean;
  latencyMs: number;
  errorMessage?: string;
};
