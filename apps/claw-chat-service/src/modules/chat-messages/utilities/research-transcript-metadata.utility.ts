import { ResearchMode } from '../../../common/enums/research-mode.enum';
import { recordGet } from '../../../common/utilities';
import type {
  ResearchTranscript,
  ResearchTranscriptSource,
} from '../types/research-transcript.types';
import {
  readMetaNumber,
  readMetaString,
  readNestedObject,
  readStringArray,
} from './metadata-read.utility';

// Persists the lightweight ResearchEnricherManager transcript so the FE can
// render an expandable "Used N web sources" badge under the assistant
// message after a page refresh. Empty when research was NONE / undefined or
// when the enricher failed without producing a transcript. Distinct from
// the heavy `metadata.research` bundle (full EvidenceBundle from
// /research/runs) — this is the flat source list with per-run latency and
// warnings, mirroring the buildToolTranscriptMetaPart pattern. When the
// USER message carries the heavy bundle but no explicit transcript
// (normal-chat path that ran the workflow runner instead of the enricher),
// we synthesize a transcript from the bundle so every flow that touched
// research surfaces the same shape on the assistant message.
export function buildResearchTranscriptMetaPart(
  latestUserMetadata: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  if (!latestUserMetadata) {
    return {};
  }
  const transcript = latestUserMetadata['researchTranscript'];
  if (transcript !== undefined && transcript !== null && typeof transcript === 'object') {
    return { researchTranscript: transcript };
  }
  const synthesized = synthesizeTranscriptFromBundle(latestUserMetadata);
  return synthesized !== null ? { researchTranscript: synthesized } : {};
}

// Builds a transcript-shaped record from the heavy `metadata.research.bundle`
// payload persisted by the workflow runner. Lets the normal-chat path
// expose the same `researchTranscript` shape on the assistant message
// without invoking the lightweight enricher twice.
function synthesizeTranscriptFromBundle(
  latestUserMetadata: Record<string, unknown>,
): ResearchTranscript | null {
  const researchRecord = readNestedObject(latestUserMetadata, 'research');
  if (researchRecord === null) {
    return null;
  }
  const mode = readMetaString(researchRecord, 'mode');
  if (mode === undefined) {
    return null;
  }
  const bundleRecord = readNestedObject(researchRecord, 'bundle');
  return bundleRecord === null
    ? emptyTranscript(
        coerceResearchMode(mode),
        readMetaString(latestUserMetadata, 'modelDisplayName') ?? '',
      )
    : transcriptOfBundle(mode, bundleRecord);
}

function transcriptOfBundle(
  mode: string,
  bundleRecord: Record<string, unknown>,
): ResearchTranscript {
  const items = recordGet(bundleRecord, 'items');
  const sources: ResearchTranscriptSource[] = Array.isArray(items)
    ? items
        .filter(
          (item): item is Record<string, unknown> => item !== null && typeof item === 'object',
        )
        .map((item) => toTranscriptSource(item))
    : [];
  const warnings = readStringArray(bundleRecord, 'warnings');
  // Counted from what the run actually did, never assumed. These two were
  // hardcoded zeros, so the panel rendered "0 searches / 0 fetches" directly
  // underneath "Used 4 sources" — three numbers, none of them measured.
  const toolsUsed = readStringArray(bundleRecord, 'toolsUsed');
  return {
    mode: coerceResearchMode(mode),
    query: readMetaString(bundleRecord, 'intent') ?? '',
    sources,
    latencyMs: 0,
    warnings,
    searchRequestCount: toolsUsed.filter((tool) => tool === 'web_search').length,
    fetchRequestCount: toolsUsed.filter((tool) => tool === 'web_fetch').length,
    // Pages whose CONTENT reached the model, not links that were listed.
    pagesRead: sources.filter((source) => source.source === 'fetch' || source.source === 'scrape')
      .length,
    linksFound: sources.filter((source) => source.source === 'search').length,
  };
}

function emptyTranscript(mode: ResearchMode, query: string): ResearchTranscript {
  return {
    mode,
    query,
    sources: [],
    latencyMs: 0,
    warnings: [],
    searchRequestCount: 0,
    fetchRequestCount: 0,
    pagesRead: 0,
    linksFound: 0,
  };
}

function toTranscriptSource(item: Record<string, unknown>): ResearchTranscriptSource {
  const title = readMetaString(item, 'title') ?? readMetaString(item, 'url') ?? '';
  const url = readMetaString(item, 'url') ?? '';
  const snippet = readMetaString(item, 'snippet');
  const score = readMetaNumber(item, 'confidence');
  const source = readMetaString(item, 'source');
  // `extracted` was dropped here, so the "Show sources" expander could never
  // display extracted text on the normal chat path however well extraction
  // had worked.
  const extracted = readMetaString(item, 'extracted');
  return {
    title,
    url,
    ...(snippet !== undefined ? { snippet } : {}),
    ...(extracted !== undefined ? { extracted } : {}),
    ...(score !== undefined ? { score } : {}),
    ...(source !== undefined ? { source } : {}),
  };
}

// Maps the workflow-runner's `mode` string (which may be one of the
// ResearchWorkflow enum values like SEARCH_ONLY) onto the lightweight
// ResearchMode enum used by the enricher. Unrecognized values default to
// SEARCH so the FE always sees a valid mode.
function coerceResearchMode(raw: string): ResearchMode {
  if (raw === ResearchMode.NONE || raw === ResearchMode.SEARCH) {
    return raw;
  }
  return raw === ResearchMode.SEARCH_FETCH || raw === ResearchMode.SEARCH_EXTRACT
    ? raw
    : ResearchMode.SEARCH;
}
