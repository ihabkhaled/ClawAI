import type { DeepResearchEvidence, DeepResearchEvidenceSource } from '@claw/shared-types';

import {
  DEEP_RESEARCH_PART_DISAGREEMENTS,
  DEEP_RESEARCH_PART_SOURCES,
  DEEP_RESEARCH_PART_SUMMARY,
  DEEP_RESEARCH_PART_UNVERIFIED,
} from '../constants/deep-research.constants';
import type { ReportAssembly } from '../types/deep-research.types';
import { ownershipText } from './deep-research-evidence.utility';

/** `[n] Title - host (ownership; read how)`: built by code from the job's own rows, never written by a model. */
export function sourceListMarkdown(sources: readonly DeepResearchEvidenceSource[]): string {
  return sources
    .map((source) => {
      const title = oneLine(source.title ?? source.host);
      const label = ownershipText(source.ownershipLabel);
      return `- [${String(source.index)}] ${title} - ${source.host} (${label}; ${readHow(source.readRoute)}) ${safeUrl(source.url)}`;
    })
    .join('\n');
}

function readHow(route: DeepResearchEvidenceSource['readRoute']): string {
  switch (route) {
    case 'LIVE':
      return 'read live';
    case 'FEED':
      return 'read from its feed';
    case 'API':
      return 'read through its API';
    case 'VENDOR':
      return 'read through a reader service';
    case 'ARCHIVE':
      return 'archived copy';
    default:
      return 'search snippet only';
  }
}

function oneLine(text: string): string {
  return text.replaceAll(/\s+/gu, ' ').replaceAll(/[[\]]/gu, '').trim().slice(0, 200);
}

/** Markdown link syntax and angle brackets would let a hostile URL break out of its line. */
function safeUrl(url: string): string {
  return `<${url.replaceAll(/[\s<>()[\]]/gu, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)}>`;
}

/** One line a reader can check against the job's own counters. */
export function coverageLine(coverage: DeepResearchEvidence['coverage']): string {
  const languages =
    coverage.languages.length > 0 ? ` Languages: ${coverage.languages.join(', ')}.` : '';
  return (
    `Coverage: ${String(coverage.searches)} searches, ${String(coverage.linksSeen)} links seen, ` +
    `${String(coverage.pagesRead)} pages read, ${String(coverage.pagesNotOpened)} not opened.${languages}`
  );
}

/** The final markdown: summary, sections, disagreements, what could not be verified, sources, one coverage line. */
export function assembleReport(input: ReportAssembly): string {
  const blocks: string[] = [];
  if (input.partialNote !== null) {
    blocks.push(`> ${input.partialNote}`);
  }
  if (input.summary !== null) {
    blocks.push(`## ${DEEP_RESEARCH_PART_SUMMARY}\n\n${input.summary.trim()}`);
  }
  for (const section of input.sections) {
    blocks.push(`## ${oneLine(section.title)}\n\n${section.markdown.trim()}`);
  }
  if (input.disagreements !== null) {
    blocks.push(`## ${DEEP_RESEARCH_PART_DISAGREEMENTS}\n\n${input.disagreements.trim()}`);
  }
  if (input.unverified !== null) {
    blocks.push(`## ${DEEP_RESEARCH_PART_UNVERIFIED}\n\n${input.unverified.trim()}`);
  }
  blocks.push(`## ${DEEP_RESEARCH_PART_SOURCES}\n\n${sourceListMarkdown(input.evidence.sources)}`);
  blocks.push(coverageLine(input.evidence.coverage));
  return blocks.join('\n\n');
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed.length === 0 ? 0 : trimmed.split(/\s+/u).length;
}
