import {
  type ResearchJob,
  type ResearchJobSource,
  ResearchJobStatus,
} from '../../../generated/prisma';
import {
  DEEP_FALLBACK_NOTE_CHARS,
  DEEP_FALLBACK_REPORT_LANGUAGE,
  DEEP_FALLBACK_REPORT_TEXT,
  DEEP_FALLBACK_TITLE_CHARS,
  type DeepFallbackReportText,
} from '../constants/deep-fallback-report.constants';
import type { DeepResearchEvidenceSource } from '@claw/shared-types';

import { citationNumbersOf, evidenceSourceOf } from './deep-evidence.utility';
import { hasWrittenReport } from './deep-job-view.utility';

const textFor = (language: string): DeepFallbackReportText => {
  const base = language.toLowerCase().split('-')[0] ?? DEEP_FALLBACK_REPORT_LANGUAGE;
  return (
    DEEP_FALLBACK_REPORT_TEXT.get(base) ??
    (DEEP_FALLBACK_REPORT_TEXT.get(DEEP_FALLBACK_REPORT_LANGUAGE) as DeepFallbackReportText)
  );
};

const oneLine = (text: string, max: number): string =>
  text
    .replaceAll(/\s+/gu, ' ')
    .replaceAll(/[<>`[\]]/gu, '')
    .trim()
    .slice(0, max);

/** A note is model text about a hostile page: no address a reader could click. */
const plainNote = (note: string): string =>
  oneLine(note.replaceAll(/\b(?:https?:\/\/|www\.)\S+/giu, ''), DEEP_FALLBACK_NOTE_CHARS);

const safeUrl = (url: string): string =>
  `<${url.replaceAll(/[\s<>()[\]]/gu, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`)}>`;

function entryOf(source: DeepResearchEvidenceSource): string {
  const title = oneLine(source.title ?? source.host, DEEP_FALLBACK_TITLE_CHARS);
  const line = `- [${String(source.index)}] ${title} - ${oneLine(source.host, DEEP_FALLBACK_TITLE_CHARS)} ${safeUrl(source.url)}`;
  const note = source.note === null ? '' : plainNote(source.note);
  return note === '' ? line : `${line}\n  ${note}`;
}

/** An ended job that gathered sources and holds no written report, so code builds one from its rows. */
export function needsFallbackReport(job: ResearchJob): boolean {
  const ended =
    job.status === ResearchJobStatus.COMPLETED ||
    job.status === ResearchJobStatus.COMPLETED_PARTIAL;
  return ended && !job.reportMarkdown && !hasWrittenReport({ ...job, reportMarkdown: null });
}

/**
 * The source list with its notes, numbered as the writer would cite it. Built when the job is read and never stored:
 * the row still says no report was written, so nothing is charged for it and a real report that arrives later
 * replaces it. Null when the job does not need one or gathered nothing.
 */
export function fallbackReportOf(
  job: ResearchJob,
  sources: readonly ResearchJobSource[],
  maxSources: number,
): string | null {
  if (!needsFallbackReport(job) || sources.length === 0) {
    return null;
  }
  const numbered = sources.some((source) => source.citationIndex !== null);
  const numbers = numbered
    ? new Map(
        sources.flatMap((source) =>
          source.citationIndex === null ? [] : [[source.id, source.citationIndex] as const],
        ),
      )
    : citationNumbersOf(sources, maxSources);
  const entries = sources
    .flatMap((source) => {
      const index = numbers.get(source.id);
      return index === undefined
        ? []
        : [evidenceSourceOf(source, index, { evidenceExcerptChars: 0 })];
    })
    .sort((a, b) => a.index - b.index)
    .map((source) => entryOf(source));
  const text = textFor(job.language ?? DEEP_FALLBACK_REPORT_LANGUAGE);
  return `> ${text.notice}\n\n## ${text.heading}\n\n${entries.join('\n')}`;
}
