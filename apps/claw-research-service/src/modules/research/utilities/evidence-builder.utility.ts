import {
  EVIDENCE_COMPRESSED_SNIPPET_LENGTH,
  EVIDENCE_DETAILED_SNIPPET_LENGTH,
  EVIDENCE_FETCH_CONTEXT_BUDGET_CHARS,
  EVIDENCE_MAX_ITEMS,
} from '../../../common/constants/evidence.constants';
import { allocateCharBudget } from './fetch-targets.utility';
import {
  filterPromptInjection,
  sanitizeForLlm,
} from '../../../common/utilities/content-safety.utility';
import type { FetchStrategyKind } from '../../../generated/prisma';
import type { FetchAttemptSummary, FetchResult } from '../../fetch/types/fetch.types';
import type { PlatformTaggedResult } from '../../platforms/types/platform.types';
import type {
  BuildEvidenceInput,
  EvidenceBundle,
  EvidenceFetchProvenance,
  EvidenceItem,
  ResearchTraceEntry,
} from '../types/evidence-bundle.types';

export function buildEvidenceBundle(input: BuildEvidenceInput): EvidenceBundle {
  const mode = input.mode ?? 'detailed';
  const limit =
    mode === 'compressed' ? EVIDENCE_COMPRESSED_SNIPPET_LENGTH : EVIDENCE_DETAILED_SNIPPET_LENGTH;

  const deduped = dedupeByUrl(input.items);
  const ranked = [...deduped].sort((a, b) => b.confidence - a.confidence);
  const maxItems = Math.max(EVIDENCE_MAX_ITEMS, input.maxItems ?? 0);
  const capped = ranked.slice(0, maxItems);

  const warnings = [...input.warnings];
  const limits = snippetLimits(capped, mode, limit);
  const trimmed = capped.map((item, position) => {
    const itemLimit = limits.at(position) ?? limit;
    const safety = sanitizeForLlm(item.snippet);
    if (safety.detected.length > 0) {
      warnings.push(
        `Prompt-injection patterns detected in ${item.url}: ${safety.detected.join(', ')}`,
      );
    }
    if (safety.redactedCount > 0) {
      warnings.push(
        `Redacted ${String(safety.redactedCount)} secret-pattern match(es) in ${item.url}`,
      );
    }
    const safeSnippet = safety.text;
    const titleInstructs = filterPromptInjection(item.title ?? '').detected.length > 0;
    // As deep research: the link stays, none of the page's text reaches a model.
    if (safety.detected.length > 0 || titleInstructs) {
      return {
        ...item,
        title: titleInstructs ? null : item.title,
        snippet: '',
        ...(item.structured === undefined ? {} : { structured: undefined }),
        instructionsWithheld: true as const,
      };
    }
    return {
      ...item,
      snippet: safeSnippet.length > itemLimit ? `${safeSnippet.slice(0, itemLimit)}…` : safeSnippet,
    };
  });

  if (ranked.length > maxItems) {
    warnings.push(`Evidence truncated to ${String(maxItems)} items (had ${String(ranked.length)})`);
  }

  return {
    intent: input.intent,
    workflow: input.workflow,
    requestedModel: input.requestedModel,
    requestedProvider: input.requestedProvider,
    providerSelection: input.providerSelection,
    helperModels: input.helperModels,
    toolsUsed: input.toolsUsed,
    items: trimmed,
    warnings,
    generatedAt: new Date().toISOString(),
    mode,
  };
}

/**
 * Per-item snippet limit. Search hits and compressed mode keep the flat
 * limit. Fetched pages (detailed mode) may use more: a shared character
 * budget is split fairly, best-ranked first, and never drops an item below the
 * flat limit (ADR-211), so a larger batch cannot blow the model's window.
 */
function snippetLimits(
  items: readonly EvidenceItem[],
  mode: 'detailed' | 'compressed',
  limit: number,
): number[] {
  const pages = items
    .map((item, position) => ({ item, position }))
    .filter(({ item }) => mode === 'detailed' && item.source !== 'search');
  const allocated = allocateCharBudget(
    pages.map(({ item }) => item.snippet.length),
    EVIDENCE_FETCH_CONTEXT_BUDGET_CHARS,
    limit,
  );
  const pageLimits = new Map<number, number>();
  for (const [index, { position }] of pages.entries()) {
    pageLimits.set(position, allocated.at(index) ?? limit);
  }
  return items.map((_, position) => pageLimits.get(position) ?? limit);
}

export function traceEntry(
  phase: string,
  status: ResearchTraceEntry['status'],
  latencyMs: number | null,
  message: string | null,
): ResearchTraceEntry {
  return {
    phase,
    status,
    latencyMs,
    message,
    timestamp: new Date().toISOString(),
  };
}

/**
 * Records which fetch happened, not just that one did. `web_fetch` alone —
 * pushed for every page whether it came back as-served or as a rendered
 * DOM — would let a page FetchService had to open a real browser for read
 * exactly like an ordinary GET in `toolsUsed`, which is the same
 * "measurement, not a guess" bar rule 41 already holds every other tool
 * marker to.
 */
export function pushFetchToolMarker(
  toolsUsed: string[],
  result: { renderedWithHeadlessBrowser?: true },
): void {
  toolsUsed.push(result.renderedWithHeadlessBrowser === true ? 'web_fetch:headless' : 'web_fetch');
}

/**
 * The `fetch` field of an evidence item, from a live fetch result. `{}` when the
 * result carries no `servedBy` (a cache hit): the strategy was not measured
 * this time, so none is claimed. Spread it into the item.
 */
export function fetchProvenanceOf(
  result: { servedBy?: FetchStrategyKind; attempts?: readonly FetchAttemptSummary[] } & Pick<
    FetchResult,
    'extraction' | 'siteAdapter' | 'thinContent'
  >,
): { fetch?: EvidenceFetchProvenance } {
  if (result.servedBy === undefined) {
    return {};
  }
  return {
    fetch: {
      strategy: result.servedBy,
      attempts: (result.attempts ?? []).map((a) => ({ kind: a.kind, outcome: a.outcome })),
      ...(result.extraction === undefined ? {} : { extraction: result.extraction }),
      ...(result.siteAdapter === undefined ? {} : { siteAdapter: result.siteAdapter }),
      ...(result.thinContent === true ? { thin: true as const } : {}),
    },
  };
}

/**
 * A search hit as an evidence item; `query` is set only when a fused (engine)
 * hit carries one, `platform`/`platformCategory` only when a platform run (B3)
 * tagged it. A platform API hit's `providerKind` is `PLATFORM:<slug>`.
 */
export function searchResultToEvidence(
  result: PlatformTaggedResult & { query?: string },
): EvidenceItem {
  return {
    id: result.id,
    title: result.title,
    url: result.url,
    snippet: result.snippet ?? '',
    source: 'search',
    providerKind: result.providerKind,
    publishedAt: result.publishedAt,
    fetchedAt: null,
    confidence: result.score,
    ...(result.query === undefined ? {} : { query: result.query }),
    ...platformFieldsOf(result),
  };
}

/** `{ platform, platformCategory }` when the source carries a platform tag; `{}` otherwise. Spread it. */
export function platformFieldsOf(
  source: Pick<EvidenceItem, 'platform' | 'platformCategory'>,
): Pick<EvidenceItem, 'platform' | 'platformCategory'> {
  return source.platform === undefined
    ? {}
    : {
        platform: source.platform,
        ...(source.platformCategory === undefined
          ? {}
          : { platformCategory: source.platformCategory }),
      };
}

function dedupeByUrl(items: EvidenceItem[]): EvidenceItem[] {
  const seen = new Map<string, EvidenceItem>();
  for (const item of items) {
    const normalized = item.url.toLowerCase();
    const existing = seen.get(normalized);
    if (existing === undefined || item.confidence > existing.confidence) {
      seen.set(normalized, item);
    }
  }
  return [...seen.values()];
}
