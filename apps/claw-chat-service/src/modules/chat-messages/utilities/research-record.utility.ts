import { recordGet } from '../../../common/utilities';
import type { CrawlRetrievalContext, CrawlRetrievalPage } from '../types/crawl-retrieval.types';
import type { ResearchExecutionSummary } from '../types/execution.types';
import type { ResearchRunResponse } from '../types/research.types';
import {
  readArrayLength,
  readMetaString,
  readNestedObject,
  readStringArray,
  readUnknownArray,
} from './metadata-read.utility';
import { fetchStrategiesOf } from './research-orchestration.utility';

// What a turn researched, read from a research run or from the user message that stored it.

/**
 * Pages `runOllamaCloudRetrievalTurn` can offer as `get_crawled_page`,
 * read from the SAME `metadata.research.bundle` this method's neighbour
 * (`synthesizeTranscriptFromBundle`) already reads for the transcript —
 * no second fetch to research-service, no new field threaded across the
 * `message.routed` event. `undefined` for every workflow except
 * SITE_CRAWL: a search-only or search+fetch run's items are already
 * fully in context, so there is nothing further worth letting the model
 * ask for. See ADR-093.
 */
export function extractCrawlRetrieval(
  latestUserMetadata: Record<string, unknown> | null,
): CrawlRetrievalContext | undefined {
  if (!latestUserMetadata) {
    return undefined;
  }
  const researchRecord = readNestedObject(latestUserMetadata, 'research');
  if (researchRecord === null || readMetaString(researchRecord, 'mode') !== 'SITE_CRAWL') {
    return undefined;
  }
  const bundleRecord = readNestedObject(researchRecord, 'bundle');
  const items = bundleRecord === null ? undefined : recordGet(bundleRecord, 'items');
  if (!Array.isArray(items)) {
    return undefined;
  }
  const pages: CrawlRetrievalPage[] = items
    .filter((item): item is Record<string, unknown> => item !== null && typeof item === 'object')
    .map((item) => ({
      url: readMetaString(item, 'url') ?? '',
      title: readMetaString(item, 'title') ?? null,
      content: readMetaString(item, 'snippet') ?? '',
    }))
    .filter((page) => page.url.length > 0);
  return pages.length > 0 ? { pages } : undefined;
}

export function extractResearchSummary(
  latestUserMetadata?: Record<string, unknown> | null,
): ResearchExecutionSummary | null {
  const researchRecord = readNestedObject(latestUserMetadata ?? null, 'research');
  if (researchRecord === null) {
    return null;
  }
  const bundleRecord = readNestedObject(researchRecord, 'bundle');
  return bundleRecord === null
    ? null
    : {
        runId: readMetaString(researchRecord, 'runId') ?? 'unknown',
        workflow: readMetaString(researchRecord, 'mode') ?? 'unknown',
        toolsUsed: readStringArray(bundleRecord, 'toolsUsed'),
        helperModels: readStringArray(bundleRecord, 'helperModels'),
        itemCount: readArrayLength(bundleRecord, 'items'),
        warningCount: readArrayLength(bundleRecord, 'warnings'),
        fetchStrategies: fetchStrategiesOf(readUnknownArray(bundleRecord, 'items')),
      };
}

export function extractPersistedResearch(
  latestUserMetadata?: Record<string, unknown> | null,
): Record<string, unknown> | null {
  const research = latestUserMetadata?.['research'];
  return research === null || typeof research !== 'object'
    ? null
    : (research as Record<string, unknown>);
}

export function extractResearchBundle(run: ResearchRunResponse): ResearchExecutionSummary {
  const bundle = run.bundle as Record<string, unknown>;
  const toolsUsed = Array.isArray(bundle['toolsUsed'])
    ? bundle['toolsUsed'].filter((tool): tool is string => typeof tool === 'string')
    : [];
  const helperModels = Array.isArray(bundle['helperModels'])
    ? bundle['helperModels'].filter((model): model is string => typeof model === 'string')
    : [];

  return {
    runId: run.id,
    workflow: run.workflow,
    toolsUsed,
    helperModels,
    itemCount: Array.isArray(bundle['items']) ? bundle['items'].length : 0,
    warningCount: Array.isArray(bundle['warnings']) ? bundle['warnings'].length : 0,
    fetchStrategies: fetchStrategiesOf(Array.isArray(bundle['items']) ? bundle['items'] : []),
  };
}
