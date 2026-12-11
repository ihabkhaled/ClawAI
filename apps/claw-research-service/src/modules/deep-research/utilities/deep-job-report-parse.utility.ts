import { jsonOf } from '../../validation/utilities/claim-model-parse.utility';
import { promptLine } from '../../validation/utilities/claim-model-prompt.utility';
import {
  DEEP_JOB_REPORT_HEADING_CHARS,
  DEEP_JOB_REPORT_LINK_PATTERN,
  DEEP_JOB_REPORT_MARKER_PATTERN,
  DEEP_JOB_REPORT_MAX_CITATIONS,
  DEEP_JOB_REPORT_MAX_PARAGRAPHS,
  DEEP_JOB_REPORT_MAX_SECTIONS,
  DEEP_JOB_REPORT_PARAGRAPH_CHARS,
} from '../constants/deep-job-report.constants';
import {
  reportReplyParagraphSchema,
  reportReplySchema,
  reportReplySectionSchema,
} from '../schemas/deep-job-report.schema';
import type {
  DeepJobReportContent,
  DeepJobReportMaterial,
  DeepJobReportParagraph,
  DeepJobReportSection,
} from '../types/deep-research.types';

/** The model's words as one plain line: no markup bracket, no address, no citation of its own. */
function cleanText(text: string, maxChars: number): string {
  return promptLine(
    promptLine(text.slice(0, maxChars * 2))
      .replaceAll(DEEP_JOB_REPORT_LINK_PATTERN, ' ')
      .replaceAll(DEEP_JOB_REPORT_MARKER_PATTERN, ' '),
  ).slice(0, maxChars);
}

/** A paragraph keeps only citations of sources that were really sent; with none it is dropped. */
function paragraphOf(raw: unknown, sent: ReadonlySet<unknown>): DeepJobReportParagraph | null {
  const parsed = reportReplyParagraphSchema.safeParse(raw);
  if (!parsed.success) {
    return null;
  }
  const text = cleanText(parsed.data.text, DEEP_JOB_REPORT_PARAGRAPH_CHARS);
  const sources = [...new Set(parsed.data.sources)]
    .filter((index): index is number => typeof index === 'number' && sent.has(index))
    .slice(0, DEEP_JOB_REPORT_MAX_CITATIONS);
  return text === '' || sources.length === 0 ? null : { text, sources };
}

function sectionOf(raw: unknown, sent: ReadonlySet<unknown>): DeepJobReportSection | null {
  const parsed = reportReplySectionSchema.safeParse(raw);
  if (!parsed.success) {
    return null;
  }
  const paragraphs = parsed.data.paragraphs
    .map((paragraph) => paragraphOf(paragraph, sent))
    .filter((paragraph): paragraph is DeepJobReportParagraph => paragraph !== null)
    .slice(0, DEEP_JOB_REPORT_MAX_PARAGRAPHS);
  const heading = cleanText(parsed.data.heading, DEEP_JOB_REPORT_HEADING_CHARS);
  return paragraphs.length === 0 ? null : { heading, paragraphs };
}

/** Numbers the cited sources 1, 2, 3 in the order the reader meets them. */
function renumbered(
  sections: readonly DeepJobReportSection[],
  material: readonly DeepJobReportMaterial[],
): DeepJobReportContent {
  const cited = [
    ...new Set(sections.flatMap((section) => section.paragraphs.flatMap((p) => p.sources))),
  ];
  const numberOf = new Map(cited.map((index, position) => [index, position + 1]));
  const byIndex = new Map(material.map((source) => [source.index, source]));
  return {
    sections: sections.map((section) => ({
      heading: section.heading,
      paragraphs: section.paragraphs.map((paragraph) => ({
        text: paragraph.text,
        sources: paragraph.sources.map((index) => numberOf.get(index) ?? 0),
      })),
    })),
    sources: cited.flatMap((index, position) => {
      const source = byIndex.get(index);
      return source === undefined
        ? []
        : [{ index: position + 1, title: source.title || source.url, url: source.url }];
    }),
  };
}

/**
 * The reply as a report whose every citation points to a collected source. Code
 * decides which sources exist; null = nothing in the reply could be kept.
 */
export function reportContentOf(
  reply: string,
  material: readonly DeepJobReportMaterial[],
): DeepJobReportContent | null {
  const parsed = reportReplySchema.safeParse(jsonOf(reply));
  if (!parsed.success) {
    return null;
  }
  const sent: ReadonlySet<unknown> = new Set(material.map((source) => source.index));
  const sections = parsed.data.sections
    .map((section) => sectionOf(section, sent))
    .filter((section): section is DeepJobReportSection => section !== null)
    .slice(0, DEEP_JOB_REPORT_MAX_SECTIONS);
  return sections.length === 0 ? null : renumbered(sections, material);
}
