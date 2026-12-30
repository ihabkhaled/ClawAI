import {
  type DeepResearchEvidence,
  type DeepResearchEvidenceSource,
  type DeepResearchJobSize,
  type DeepResearchOwnershipLabel,
  type DeepResearchReadRoute,
  type DeepResearchSourceType,
} from '@claw/shared-types';

import { promptLine } from '../../validation/utilities/claim-model-prompt.utility';
import { copyDetector } from './deep-copy-text.utility';
import { languageOutcomesOf, searchedLanguagesOf } from './deep-language-outcomes.utility';
import { planStateOf } from './deep-job-plan-state.utility';
import { pageAddressesAModel } from './deep-notes.utility';
import type { ResearchJob, ResearchJobSource } from '../../../generated/prisma';
import type { DeepPlannerLimits, DeepResearchPlanDocument } from '../types/deep-planner.types';

const hasNote = (source: Pick<ResearchJobSource, 'note'>): boolean =>
  source.note !== null && source.note !== '';

/**
 * Which sources get a citation number, and which number. Decided here, in code, once: sources with a note first,
 * then the other pages read, then the best search hits; each group in score order. The numbers are 1..n and are
 * what the report may cite; a number that is not here does not exist. A mirrored or syndicated copy (the same text
 * at another address) gets no number of its own: one text is one source, never two that agree with each other.
 * A page that is mostly the text of a better one (`copyOverlapPercent`) counts as that one too.
 */
export function citationNumbersOf(
  sources: readonly ResearchJobSource[],
  maxSources: number,
  copyOverlapPercent = 100,
): Map<string, number> {
  const rank = (source: ResearchJobSource): number => {
    if (hasNote(source)) {
      return 0;
    }
    return source.fetched ? 1 : 2;
  };
  const ordered = [...sources].sort(
    (a, b) => rank(a) - rank(b) || b.score - a.score || a.id.localeCompare(b.id),
  );
  return new Map(
    withoutCopies(ordered, copyOverlapPercent)
      .slice(0, Math.max(0, maxSources))
      .map((source, position) => [source.id, position + 1]),
  );
}

/**
 * The first of each text, in the order given. A source without a text hash (a search snippet, never opened) is
 * always kept: too little text to call it a copy.
 */
function withoutCopies(
  ordered: readonly ResearchJobSource[],
  copyOverlapPercent: number,
): ResearchJobSource[] {
  const seen = new Set<string>();
  const isCopy = copyDetector(copyOverlapPercent);
  return ordered.filter((source) => {
    if (typeof source.contentHash !== 'string') {
      return true;
    }
    const fresh = !seen.has(source.contentHash);
    seen.add(source.contentHash);
    return fresh && !isCopy(source.snippet);
  });
}

/** One numbered source as the writer receives it. Note and excerpt are untrusted web text: one plain line each. */
export function evidenceSourceOf(
  source: ResearchJobSource,
  index: number,
  limits: Pick<DeepPlannerLimits, 'evidenceExcerptChars'>,
): DeepResearchEvidenceSource {
  // A source that talks to a model keeps its link and title but sends no text at all.
  const talksToAModel = pageAddressesAModel(source);
  const excerpt = talksToAModel
    ? ''
    : promptLine(source.snippet.slice(0, limits.evidenceExcerptChars * 2)).slice(
        0,
        limits.evidenceExcerptChars,
      );
  return {
    index,
    url: source.url,
    host: source.host,
    title: source.title === null ? null : promptLine(source.title).slice(0, 300),
    note: talksToAModel || !hasNote(source) ? null : source.note,
    excerpt: excerpt === '' ? null : excerpt,
    sourceType: source.sourceType as DeepResearchSourceType,
    language: source.language,
    country: source.country,
    readRoute: source.readRoute as DeepResearchReadRoute,
    ownershipLabel: source.ownershipLabel as DeepResearchOwnershipLabel,
    publishedAt: source.publishedAt?.toISOString() ?? null,
  };
}

/** Everything chat-service needs to write the report, from rows that were numbered at hand-over. */
export function evidenceOf(
  job: ResearchJob,
  sources: readonly ResearchJobSource[],
  plan: DeepResearchPlanDocument | null,
  limits: Pick<DeepPlannerLimits, 'evidenceExcerptChars'>,
): DeepResearchEvidence {
  const searched = planStateOf(job.planState).languages ?? {};
  const planned = plan?.languages ?? job.languages;
  const language = plan?.language ?? job.language ?? 'en';
  const numbered = sources
    .flatMap((source) =>
      source.citationIndex === null ? [] : [{ source, index: source.citationIndex }],
    )
    .sort((a, b) => a.index - b.index);
  return {
    jobId: job.id,
    topic: job.topic,
    focus: job.focus,
    language,
    size: job.size as DeepResearchJobSize,
    subQuestions: plan?.subQuestions ?? job.questions,
    sources: numbered.map(({ source, index }) => evidenceSourceOf(source, index, limits)),
    coverage: {
      searches:
        job.searchesAnswered > 0
          ? job.searchesAnswered
          : Math.max(0, job.queriesUsed - job.failedQueries),
      linksSeen: job.linksSeen > 0 ? job.linksSeen : job.sourcesFound,
      pagesRead: job.pagesRead,
      // Pages that were tried and gave no text. A found link nobody tried was not refused to us.
      pagesNotOpened: Math.max(0, job.pagesAttempted - job.pagesRead),
      languages: searchedLanguagesOf(planned, searched, language),
      ...(Object.keys(searched).length === 0
        ? {}
        : { languageOutcomes: languageOutcomesOf(planned, searched) }),
    },
    model:
      job.reportProvider !== null && job.reportModel !== null
        ? { provider: job.reportProvider, model: job.reportModel }
        : null,
    threadId: job.threadId,
    assistantMessageId: job.chatAssistantMessageId,
    ...(job.pricePolicyVersion === null ? {} : { pricePolicyVersion: job.pricePolicyVersion }),
  };
}

/** A bracketed group of citation numbers: [3], [1, 2], [4; 7], [2-5]. Bounded, so the scan is linear. */
const CITATION_GROUP = /( ?)\[([\d\s,;–-]{1,260})\](?!\()/gu;
// invariant(security): a range wider than this is not a citation; the cap bounds the work hostile text can ask for
const MAX_RANGE = 40;

/**
 * The report with every citation of a source that does not exist removed. A group keeps only its valid numbers; a
 * group with none is deleted. Text the writer produced with a bracketed number code never handed out cannot reach the reader.
 */
export function withoutUnknownCitations(markdown: string, valid: ReadonlySet<number>): string {
  return markdown.replaceAll(CITATION_GROUP, (group, space: string, body: string) => {
    const numbers = numbersOf(body);
    if (numbers === null) {
      return group;
    }
    const kept = numbers.filter((number) => valid.has(number));
    return kept.length === 0 ? '' : `${space}[${[...new Set(kept)].join(', ')}]`;
  });
}

const CITATION_NUMBER = /^\d{1,4}$/u;
const CITATION_RANGE = /^(\d{1,4})\s{0,3}[–-]\s{0,3}(\d{1,4})$/u;

/** The numbers a bracket group names, or null when the group is not a citation (it is then left as it is). */
function numbersOf(body: string): number[] | null {
  const parts = body.split(/[,;]/u).map((part) => part.trim());
  const found: number[] = [];
  for (const part of parts) {
    const range = CITATION_RANGE.exec(part);
    if (range !== null) {
      const from = Number(range[1]);
      const to = Number(range[2]);
      if (to >= from && to - from <= MAX_RANGE) {
        found.push(...Array.from({ length: to - from + 1 }, (_v, step) => from + step));
      }
    } else if (CITATION_NUMBER.test(part)) {
      found.push(Number(part));
    } else {
      return null;
    }
  }
  return found;
}

/** Words in the text, for the word count of a report. */
export const wordCountOf = (markdown: string): number =>
  markdown.split(/\s+/u).filter((word) => word !== '').length;
