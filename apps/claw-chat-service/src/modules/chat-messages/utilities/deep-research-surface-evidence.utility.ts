import type { DeepResearchEvidence, DeepResearchEvidenceSource } from '@claw/shared-types';

import { ResearchMode } from '../../../common/enums/research-mode.enum';
import {
  RESEARCH_CITATION_RULE,
  RESEARCH_GROUNDING_NO_INVENT_INSTRUCTION,
  RESEARCH_TEXT_MATCH_INSTRUCTION,
  WEB_SOURCE_UNTRUSTED_INSTRUCTION,
} from '../constants/research-grounding.constants';
import { DEEP_RESEARCH_SURFACE_NO_SOURCES_WARNING } from '../constants/deep-research-surface.constants';
import {
  DEEP_RESEARCH_SURFACE_PROVIDER_NAME,
  DEEP_RESEARCH_SURFACE_TRANSCRIPT_NOTE_CHARS,
} from '../constants/deep-research-surface-spec.constants';
import type { PackedSection } from '../types/deep-research.types';
import type { DeepResearchSurfaceBudget } from '../types/deep-research-surface.types';
import type { ResearchEnrichResult, ResearchSource } from '../types/research-enricher.types';
import { packSection } from './deep-research-evidence.utility';

/** One packed source as the surface's stored transcript shows it: a title, a link and a short line. */
function transcriptSource(source: DeepResearchEvidenceSource): ResearchSource {
  const line = (source.note ?? source.excerpt ?? '').slice(
    0,
    DEEP_RESEARCH_SURFACE_TRANSCRIPT_NOTE_CHARS,
  );
  const read = source.readRoute !== 'SNIPPET';
  return {
    title: source.title ?? source.host,
    url: source.url,
    number: source.index,
    ...(read || line.length === 0 ? {} : { snippet: line }),
    // A source counts as READ in the panel only once it has text; the line stands for it.
    ...(read && line.length > 0 ? { extracted: line } : {}),
    foundBy: [DEEP_RESEARCH_SURFACE_PROVIDER_NAME],
  };
}

/** The grounding rules, then the fenced sources, numbered by the job's own citation numbers. */
export function surfaceEvidenceBlock(
  evidence: DeepResearchEvidence,
  packed: PackedSection,
  sourcesPacked: number,
): string {
  const header = [
    '## Deep research evidence (gathered for this question before you were asked)',
    '',
    `A long background research job already searched and read the web for you: ${String(evidence.coverage.searches)} searches, ${String(evidence.coverage.pagesRead)} pages read.`,
    `${String(sourcesPacked)} of its ${String(evidence.sources.length)} sources are below; every model of this run is given the same ones.`,
    'Ground your answer strictly in the evidence below and cite sources as [n], using the number shown on each source.',
    "Do not say that you can't browse the web or access the internet.",
    'If the evidence is incomplete, state the uncertainty briefly and give the best supported answer.',
    RESEARCH_GROUNDING_NO_INVENT_INSTRUCTION,
    RESEARCH_TEXT_MATCH_INSTRUCTION,
    WEB_SOURCE_UNTRUSTED_INSTRUCTION,
    RESEARCH_CITATION_RULE,
  ].join('\n');
  const leftOut =
    packed.leftOut.length > 0
      ? [
          '',
          `(${String(packed.leftOut.length)} further sources were left out to fit the context window; say so if the answer might be on them.)`,
        ]
      : [];
  return [header, '', packed.fenced, ...leftOut].join('\n').trimEnd();
}

/**
 * The job's sources packed ONCE for the run (one budget, from the smallest window among the models), in the shape the
 * research enricher answers with. Never calls anything: the job is finished and its evidence is already read.
 */
export function deepResearchEnrichResult(
  evidence: DeepResearchEvidence,
  budget: DeepResearchSurfaceBudget,
): ResearchEnrichResult {
  const room = Math.max(
    0,
    Math.min(
      Math.floor((budget.contextWindowTokens * budget.windowPercent) / 100),
      budget.contextWindowTokens - budget.outputTokens,
    ),
  );
  const packed = packSection(evidence.sources, room, budget.maxSources, budget.excerptChars);
  const included = new Set(packed.included);
  const used = evidence.sources.filter((source) => included.has(source.index));
  return {
    evidence: used.length === 0 ? '' : surfaceEvidenceBlock(evidence, packed, used.length),
    sources: used.map((source) => transcriptSource(source)),
    mode: ResearchMode.DEEP_RESEARCH,
    searchRequestCount: evidence.coverage.searches,
    fetchRequestCount: evidence.coverage.pagesRead,
    providerName: DEEP_RESEARCH_SURFACE_PROVIDER_NAME,
    providers: [DEEP_RESEARCH_SURFACE_PROVIDER_NAME],
    ...(used.length === 0 ? { warnings: [DEEP_RESEARCH_SURFACE_NO_SOURCES_WARNING] } : {}),
  };
}

/** What a request for Deep research that is not the run of a job's sources gets: nothing, and a warning. */
export function emptyDeepResearchResult(warning: string): ResearchEnrichResult {
  return {
    evidence: '',
    sources: [],
    mode: ResearchMode.NONE,
    searchRequestCount: 0,
    fetchRequestCount: 0,
    warnings: [warning],
  };
}
