import {
  type DeepResearchEvidence,
  type DeepResearchEvidenceSource,
  type DeepResearchJobSize,
  type DeepResearchOwnershipLabel,
  DeepResearchPriceLineKey,
  type DeepResearchReadRoute,
  type DeepResearchSourceType,
} from '@claw/shared-types';

import { DEEP_AGREEMENT_MAX_MARKS } from '../constants/deep-evidence.constants';
import { agreementsOf } from './deep-source-agreement.utility';
import { DEEP_REUSE_PROVIDER_KIND } from '../constants/deep-reuse.constants';
import { originFinder } from './deep-copy-text.utility';
import { verifiedSourceTypeOf } from './deep-job-sources.utility';
import { optionCapsOf } from './deep-job-money.utility';
import { languageOutcomesOf, searchedLanguagesOf } from './deep-language-outcomes.utility';
import { planStateOf } from './deep-job-plan-state.utility';
import { pageAddressesAModel, plainWebText } from './deep-notes.utility';
import type { ResearchJob, ResearchJobSource } from '../../../generated/prisma';
import type { DeepPlannerLimits, DeepResearchPlanDocument } from '../types/deep-planner.types';

/** Records of those who did or measured the thing, decided from the address (never from what a page claims). */
const PRIMARY_SOURCE_TYPES: ReadonlySet<string | null> = new Set(['OFFICIAL', 'ACADEMIC']);

const hasNote = (source: Pick<ResearchJobSource, 'note'>): boolean =>
  source.note !== null && source.note !== '';

/**
 * Which sources get a citation number, and which number. Decided here, in code, once: sources with a note first,
 * then the other pages read, then the best search hits; each group in score order. The numbers are 1..n and are
 * what the report may cite; a number that is not here does not exist. The identical text at another address gets no
 * number of its own: one text is one source, never two that agree with each other. A page that addresses a model
 * comes after every other page and never stands for one; identical ones are still counted once among themselves.
 */
export function citationNumbersOf(
  sources: readonly ResearchJobSource[],
  maxSources: number,
): Map<string, number> {
  const rank = (source: ResearchJobSource): number => {
    if (hasNote(source)) {
      return 0;
    }
    return source.fetched ? 1 : 2;
  };
  // An address another job found is not a source until this job opened it.
  const citable = sources.filter(
    (source) => source.fetched || source.providerKind !== DEEP_REUSE_PROVIDER_KIND,
  );
  const flagged = new Set(citable.filter(pageAddressesAModel));
  const ordered = citable.sort(
    (a, b) =>
      Number(flagged.has(a)) - Number(flagged.has(b)) ||
      rank(a) - rank(b) ||
      b.score - a.score ||
      a.id.localeCompare(b.id),
  );
  return new Map(
    withoutCopies(ordered, flagged)
      .slice(0, Math.max(0, maxSources))
      .map((source, position) => [source.id, position + 1]),
  );
}

/**
 * The first of each identical text, in the order given. A source without a text hash (a search snippet, never
 * opened) is always kept: too little text to call it a copy.
 */
function withoutCopies(
  ordered: readonly ResearchJobSource[],
  flagged: ReadonlySet<ResearchJobSource>,
): ResearchJobSource[] {
  const seen = new Set<string>();
  return ordered.filter((source) => {
    if (typeof source.contentHash !== 'string') {
      return true;
    }
    const key = `${String(flagged.has(source))}:${source.contentHash}`;
    const fresh = !seen.has(key);
    seen.add(key);
    return fresh;
  });
}

/**
 * Sources that are mostly the same text as a lower-numbered one. Both stay citable: a search score cannot tell the
 * original from a copy, so the writer is told they are one origin instead.
 */
function originsOf(
  numbered: ReadonlyArray<{ source: ResearchJobSource; index: number }>,
  copyOverlapPercent: number,
): Map<number, number> {
  const originOf = originFinder(copyOverlapPercent);
  const origins = new Map<number, number>();
  for (const { source, index } of numbered) {
    const origin = pageAddressesAModel(source) ? null : originOf(source.snippet, index);
    if (origin !== null) {
      origins.set(index, origin);
    }
  }
  return origins;
}

// The wording of the lines chat-service writes from the marks code computes; web text may not imitate it.
const ORIGIN_LOOKALIKE =
  /same\s{1,8}origin\s{1,8}as|also\s{1,8}stated\s{1,8}by\s{1,8}other\s{1,8}sites|gives\s{1,8}different\s{1,8}figures\s{1,8}than|primary\s{1,8}source\s{0,8}:/giu;

/** Cleaned first and replaced by a token, not by nothing, so what is left cannot join into the phrase again. */
const webText = (text: string): string =>
  plainWebText(text).replaceAll(ORIGIN_LOOKALIKE, ' [removed] ').replaceAll(/ {2,}/gu, ' ').trim();

/** One numbered source as the writer receives it. Note and excerpt are untrusted web text: one plain line each. */
export function evidenceSourceOf(
  source: ResearchJobSource,
  index: number,
  limits: Pick<DeepPlannerLimits, 'evidenceExcerptChars'>,
): DeepResearchEvidenceSource {
  const title = source.title === null ? null : webText(source.title).slice(0, 300);
  const excerpt = webText(source.snippet.slice(0, limits.evidenceExcerptChars * 2)).slice(
    0,
    limits.evidenceExcerptChars,
  );
  const note = hasNote(source) ? webText(source.note ?? '') : '';
  // A source that talks to a model keeps its link but sends no text.
  const talksToAModel = pageAddressesAModel(source);
  return {
    index,
    url: source.url,
    host: source.host,
    title: title !== null && pageAddressesAModel({ title, snippet: '' }) ? null : title,
    note: talksToAModel || note === '' ? null : note,
    excerpt: talksToAModel || excerpt === '' ? null : excerpt,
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
  limits: Pick<DeepPlannerLimits, 'evidenceExcerptChars' | 'copyOverlapPercent'>,
): DeepResearchEvidence {
  const state = planStateOf(job.planState);
  const searched = state.languages ?? {};
  // The languages an added option searched are part of what was done, not of the job's own plan.
  const added = Object.values(state.optionWork ?? {}).flatMap(({ languages }) => languages);
  const planned = [...(plan?.languages ?? job.languages), ...added];
  const language = plan?.language ?? job.language ?? 'en';
  const numbered = sources
    .flatMap((source) =>
      source.citationIndex === null ? [] : [{ source, index: source.citationIndex }],
    )
    .sort((a, b) => a.index - b.index);
  const origins = originsOf(numbered, limits.copyOverlapPercent);
  const agreement = agreementsOf(
    numbered.map(({ source, index }) => ({
      id: index,
      host: source.host,
      text: hasNote(source) && !pageAddressesAModel(source) ? (source.note ?? '') : '',
      originId: origins.get(index),
    })),
  );
  const marks = (map: ReadonlyMap<number, number[]>, index: number): number[] | undefined =>
    map.get(index)?.slice(0, DEEP_AGREEMENT_MAX_MARKS);
  return {
    jobId: job.id,
    topic: job.topic,
    focus: job.focus,
    language,
    size: job.size as DeepResearchJobSize,
    subQuestions: plan?.subQuestions ?? [...job.questions],
    sources: numbered.map(({ source, index }) => {
      const entry = evidenceSourceOf(source, index, limits);
      const origin = origins.get(index);
      const corroboratedBy = marks(agreement.corroboratedBy, index);
      const differsFrom = marks(agreement.differsFrom, index);
      return {
        ...entry,
        ...(origin === undefined ? {} : { sameOriginAs: origin }),
        ...(PRIMARY_SOURCE_TYPES.has(verifiedSourceTypeOf(source.host)) ? { primary: true } : {}),
        ...(corroboratedBy === undefined ? {} : { corroboratedBy }),
        ...(differsFrom === undefined ? {} : { differsFrom }),
      };
    }),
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
        : { languageOutcomes: languageOutcomesOf(planned, searched, language) }),
    },
    model:
      job.reportProvider !== null && job.reportModel !== null
        ? { provider: job.reportProvider, model: job.reportModel }
        : null,
    threadId: job.threadId,
    assistantMessageId: job.chatAssistantMessageId,
    ...(job.pricePolicyVersion === null ? {} : { pricePolicyVersion: job.pricePolicyVersion }),
    ...(optionCapsOf(job.optionCaps).has(DeepResearchPriceLineKey.SECOND_REVIEW)
      ? { secondReview: true }
      : {}),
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
