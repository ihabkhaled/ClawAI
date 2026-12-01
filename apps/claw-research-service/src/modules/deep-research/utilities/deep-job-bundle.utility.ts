import { ProviderSelectionMode } from '../../../common/enums/provider-selection-mode.enum';
import { ResearchWorkflowKind } from '../../../common/enums/research-workflow-kind.enum';
import { sha1Short } from '../../../common/utilities/hash.utility';
import { buildEvidenceBundle } from '../../research/utilities/evidence-builder.utility';
import { withValidation } from '../../validation/utilities/bundle-validation.utility';
import {
  DEEP_JOB_BUNDLE_ITEMS,
  DEEP_JOB_BUNDLE_QUERIES_SHOWN,
  DEEP_JOB_STOP_TEXT,
  DEEP_JOB_TOOL_MARKER,
} from '../constants/deep-research.constants';
import { planStateOf } from './deep-job-plan-state.utility';
import type { ResearchJob, ResearchJobSource } from '../../../generated/prisma';
import type { EvidenceBundle, EvidenceItem } from '../../research/types/evidence-bundle.types';
import type { DeepJobStopReason } from '../enums/deep-job-stop-reason.enum';
import type { DeepJobPlanState } from '../types/deep-research.types';

/** Pages that were read first, then search hits; a copy of a read page is dropped. */
export function chooseBundleSources(sources: readonly ResearchJobSource[]): {
  chosen: ResearchJobSource[];
  duplicates: number;
} {
  const ranked = [...sources].sort(
    (a, b) => Number(b.fetched) - Number(a.fetched) || b.score - a.score,
  );
  const seen = new Set<string>();
  const unique = ranked.filter((source) => {
    if (source.contentHash === null) {
      return true;
    }
    const fresh = !seen.has(source.contentHash);
    seen.add(source.contentHash);
    return fresh;
  });
  return {
    chosen: unique.slice(0, DEEP_JOB_BUNDLE_ITEMS),
    duplicates: ranked.length - unique.length,
  };
}

/** Confidence keeps the chosen order: the bundle builder sorts by it. */
function toEvidenceItem(source: ResearchJobSource, position: number, count: number): EvidenceItem {
  return {
    id: sha1Short(`deep:${source.url}`),
    title: source.title,
    url: source.url,
    snippet: source.snippet,
    source: source.fetched ? 'fetch' : 'search',
    providerKind: source.providerKind,
    publishedAt: source.publishedAt?.toISOString() ?? null,
    fetchedAt: source.fetched ? source.createdAt.toISOString() : null,
    confidence: (count - position) / (count + 1),
    query: source.query,
    ...(source.fetched ? { fetchStatus: 'OK' as const } : {}),
  };
}

/** The fixed sentence for why a job ended. */
export const stopTextOf = (reason: DeepJobStopReason): string =>
  new Map(Object.entries(DEEP_JOB_STOP_TEXT)).get(reason) ?? 'it ended';

/** The note the answering model and the reader get. Fixed text and numbers only. */
export function jobSummaryNote(job: ResearchJob, reason: DeepJobStopReason): string {
  return (
    `Background research ran ${String(job.queriesUsed)} searches and read ${String(job.pagesRead)} pages; ` +
    `it ended because ${stopTextOf(reason)}. At most ${String(DEEP_JOB_BUNDLE_ITEMS)} sources are kept here.`
  );
}

/** Validation never fails a job: on an error the bundle goes out unvalidated. */
function validated(bundle: EvidenceBundle): EvidenceBundle {
  try {
    return withValidation(bundle, bundle.stats?.queries ?? []);
  } catch {
    return bundle;
  }
}

/** The queries that found the kept sources, as they were sent. */
const queriesBehind = (sources: readonly ResearchJobSource[]): string[] =>
  [...new Set(sources.map((source) => source.query))].slice(0, DEEP_JOB_BUNDLE_QUERIES_SHOWN);

function withStats(
  bundle: EvidenceBundle,
  job: ResearchJob,
  state: DeepJobPlanState,
  kept: { queries: string[]; duplicates: number },
): EvidenceBundle {
  return {
    ...bundle,
    stats: {
      round: 1,
      queriesRun: Math.max(0, job.queriesUsed - job.failedQueries),
      queries: kept.queries,
      languages: [],
      providersUsed: state.providersUsed,
      resultsFound: job.sourcesFound,
      pagesRead: job.pagesRead,
      duplicatesRemoved: kept.duplicates,
      reusedFromThread: 0,
      cachedSearches: state.cachedSearches,
    },
  };
}

/**
 * The job's result in the SAME shape every research run returns: sanitised, cut
 * to the shared snippet budget and validated. Null when nothing was found.
 */
export function buildJobBundle(
  job: ResearchJob,
  sources: readonly ResearchJobSource[],
  reason: DeepJobStopReason,
): EvidenceBundle | null {
  const { chosen, duplicates } = chooseBundleSources(sources);
  if (chosen.length === 0) {
    return null;
  }
  const state = planStateOf(job.planState);
  const bundle = buildEvidenceBundle({
    intent: job.topic,
    workflow: ResearchWorkflowKind.SEARCH_THEN_FETCH,
    requestedModel: null,
    requestedProvider: null,
    providerSelection: {
      providerId: null,
      providerName: null,
      providerKind: null,
      selectionMode: ProviderSelectionMode.AUTO,
      fallbackUsed: false,
      attemptedProviders: state.providersUsed,
    },
    helperModels: [],
    toolsUsed: [DEEP_JOB_TOOL_MARKER, 'web_search', ...(job.pagesRead > 0 ? ['web_fetch'] : [])],
    items: chosen.map((source, position) => toEvidenceItem(source, position, chosen.length)),
    warnings: [jobSummaryNote(job, reason)],
    mode: 'detailed',
    maxItems: DEEP_JOB_BUNDLE_ITEMS,
  });
  return validated(withStats(bundle, job, state, { queries: queriesBehind(chosen), duplicates }));
}
