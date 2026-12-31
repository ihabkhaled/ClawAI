import { reviewHeadingFor } from '../constants/deep-research-review-text.constants';
import type { DeepResearchEvidence, DeepResearchEvidenceSource } from '@claw/shared-types';

import {
  DEEP_RESEARCH_CONTINUED_SUFFIX,
  DEEP_RESEARCH_SOURCE_GROUPS,
  DEEP_RESEARCH_SOURCES_ONLY_NOTE_CHARS,
} from '../constants/deep-research.constants';
import { reportTextFor } from '../constants/deep-research-sources-only-text.constants';
import type { DeepResearchWrittenPart, ReportAssembly } from '../types/deep-research.types';
import { ownershipText } from './deep-research-evidence.utility';

/** `[n] Title - host (ownership; read how)`: built by code from the job's own rows, never written by a model. */
export function sourceListMarkdown(
  sources: readonly DeepResearchEvidenceSource[],
  language?: string | null,
): string {
  const text = reportTextFor(language);
  return sources
    .map((source) => {
      const title = oneLine(source.title ?? source.host);
      const label =
        text.ownership.get(source.ownershipLabel) ?? ownershipText(source.ownershipLabel);
      const how = text.readHow.get(source.readRoute) ?? text.readHow.get('SNIPPET');
      const marks = [
        ...(source.primary === true ? [text.primarySource] : []),
        ...(source.corroboratedBy === undefined
          ? []
          : [`${text.alsoStatedBy} ${source.corroboratedBy.map(String).join(', ')}`]),
      ]
        .map((mark) => `; ${mark}`)
        .join('');
      return `- [${String(source.index)}] ${title} - ${source.host} (${label}; ${how ?? ''}${marks}) ${safeUrl(source.url)}`;
    })
    .join('\n');
}

function oneLine(text: string): string {
  return text.replaceAll(/\s+/gu, ' ').replaceAll(/[[\]]/gu, '').trim().slice(0, 200);
}

/** Markdown link syntax and angle brackets would let a hostile URL break out of its line. */
function safeUrl(url: string): string {
  return `<${url.replaceAll(/[\s<>()[\]]/gu, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)}>`;
}

/** One line a reader can check against the job's own counters. */
export function coverageLine(
  coverage: DeepResearchEvidence['coverage'],
  language?: string | null,
): string {
  const text = reportTextFor(language);
  const languages =
    coverage.languages.length > 0
      ? text.coverageLanguages.replace('{languages}', coverage.languages.join(', '))
      : '';
  return (
    text.coverage
      .replace('{searches}', String(coverage.searches))
      .replace('{links}', String(coverage.linksSeen))
      .replace('{read}', String(coverage.pagesRead))
      .replace('{notOpened}', String(coverage.pagesNotOpened)) +
    languages +
    languageGaps(coverage, language)
  );
}

/** Why a planned language gave nothing: one short sentence per reason, none for a language that helped. */
function languageGaps(
  coverage: DeepResearchEvidence['coverage'],
  language?: string | null,
): string {
  const text = reportTextFor(language);
  const reasons = [
    ['NOTHING_FOUND', text.languagesNothing],
    ['SEARCH_FAILED', text.languagesFailed],
    ['NOT_SEARCHED', text.languagesSkipped],
  ] as const;
  return reasons
    .map(([outcome, sentence]) => {
      const tags = (coverage.languageOutcomes ?? [])
        .filter((entry) => entry.outcome === outcome)
        .map((entry) => entry.language);
      return tags.length === 0 ? '' : sentence.replace('{languages}', tags.join(', '));
    })
    .join('');
}

/**
 * A sub-question with many sources is written in several passes, each titled "X (continued)". The
 * reader sees one section: the passes are joined under the first one's heading.
 */
export function joinContinuedSections(
  parts: readonly DeepResearchWrittenPart[],
): DeepResearchWrittenPart[] {
  const joined: DeepResearchWrittenPart[] = [];
  for (const part of parts) {
    const last = joined.at(-1);
    if (last !== undefined && baseTitle(last.title) === baseTitle(part.title)) {
      joined[joined.length - 1] = {
        title: last.title,
        markdown: `${last.markdown.trim()}\n\n${part.markdown.trim()}`,
      };
      continue;
    }
    joined.push(part);
  }
  return joined;
}

export function baseTitle(title: string): string {
  let base = title;
  while (base.endsWith(DEEP_RESEARCH_CONTINUED_SUFFIX)) {
    base = base.slice(0, -DEEP_RESEARCH_CONTINUED_SUFFIX.length);
  }
  return base;
}

/** The final markdown: summary, sections, disagreements, what could not be verified, sources, one coverage line. */
export function assembleReport(input: ReportAssembly): string {
  const text = reportTextFor(input.evidence.language);
  const blocks: string[] = [];
  if (input.partialNote !== null) {
    blocks.push(`> ${input.partialNote}`);
  }
  if (input.summary !== null) {
    blocks.push(`## ${text.summary}\n\n${input.summary.trim()}`);
  }
  for (const section of joinContinuedSections(input.sections)) {
    blocks.push(`## ${oneLine(section.title)}\n\n${section.markdown.trim()}`);
  }
  if (input.disagreements !== null) {
    blocks.push(`## ${text.disagreements}\n\n${input.disagreements.trim()}`);
  }
  if (input.unverified !== null) {
    blocks.push(`## ${text.unverified}\n\n${input.unverified.trim()}`);
  }
  if (input.review !== undefined) {
    const { model, text: found } = input.review;
    blocks.push(`## ${reviewHeadingFor(input.evidence.language)}\n\n_${model}_\n\n${found}`);
  }
  blocks.push(
    `## ${text.sources}\n\n${sourceListMarkdown(input.evidence.sources, input.evidence.language)}`,
  );
  blocks.push(coverageLine(input.evidence.coverage, input.evidence.language));
  return blocks.join('\n\n');
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed.length === 0 ? 0 : trimmed.split(/\s+/u).length;
}

/**
 * A note comes from the open web (a model summarised a hostile page), so it is shown as plain text: no link syntax,
 * no address a reader could click, no tag, one line, short. The citation number beside it is the code's, never the note's.
 */
function plainNote(note: string, addressRemoved: string): string {
  return note
    .replaceAll(/\b(?:https?:\/\/|www\.)\S+/giu, addressRemoved)
    .replaceAll(/[<>`[\]]/gu, '')
    .replaceAll(/\s+/gu, ' ')
    .trim()
    .slice(0, DEEP_RESEARCH_SOURCES_ONLY_NOTE_CHARS);
}

/**
 * What the chat shows when no model could write the report (plan P7, last fallback): the job's own organised source
 * list, grouped by kind, each source with its label, link and short note, then the coverage line. Built by code from
 * the job's rows alone, so no model text and no citation of an unknown source can enter it.
 */
export function sourcesOnlyMarkdown(evidence: DeepResearchEvidence, language?: string): string {
  const tag = language ?? evidence.language;
  const text = reportTextFor(tag);
  const blocks = [`> ${text.notice}`];
  const known = new Set(DEEP_RESEARCH_SOURCE_GROUPS.map((group) => group.type));
  for (const { type, heading: englishHeading } of DEEP_RESEARCH_SOURCE_GROUPS) {
    const heading = text.headings.get(type) ?? englishHeading;
    const lines = evidence.sources
      .filter((source) => (known.has(source.sourceType) ? source.sourceType : 'OTHER') === type)
      .map((source) => {
        const note = source.note === null ? '' : plainNote(source.note, text.addressRemoved);
        return `${sourceListMarkdown([source], tag)}${note === '' ? '' : `\n  ${text.noteLabel}: ${note}`}`;
      });
    if (lines.length > 0) {
      blocks.push(`## ${heading}\n\n${lines.join('\n')}`);
    }
  }
  blocks.push(coverageLine(evidence.coverage, tag));
  return blocks.join('\n\n');
}
