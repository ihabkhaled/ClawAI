import { contentHashOf } from '../../../common/utilities/content-hash.utility';
import { ResearchReadRoute } from '../../../generated/prisma';
import { PlatformContentProvenance } from '../../platform-content/enums/platform-content-provenance.enum';
import { DEEP_JOB_SNIPPET_MAX_CHARS } from '../constants/deep-research.constants';
import type { PlatformContentRecord } from '../../platform-content/types/platform-content.types';
import type { DeepJobReadPageResult } from '../types/deep-discovery.types';

// invariant(wire): comments and transcript lines a job reads from one platform record; the service already caps them, this keeps one hostile record small.
const LINES_MAX = 40;
// invariant(security): one line of platform text, so a single hostile field cannot fill the excerpt.
const LINE_MAX_CHARS = 600;
// The zero-width joiners (U+200C, U+200D) stay: Persian words and emoji need them.
const CONTROL_AND_HIDDEN = /(?!\s)\p{Cc}|[​‎‏‪-‮⁠⁦-⁩﻿]/gu;

const ROUTES: Readonly<Record<PlatformContentProvenance, ResearchReadRoute>> = {
  [PlatformContentProvenance.LIVE]: ResearchReadRoute.LIVE,
  [PlatformContentProvenance.ARCHIVED]: ResearchReadRoute.ARCHIVE,
  [PlatformContentProvenance.SNIPPET]: ResearchReadRoute.SNIPPET,
  [PlatformContentProvenance.VENDOR]: ResearchReadRoute.VENDOR,
};

function lineOf(value: unknown): string {
  return typeof value === 'string'
    ? value
        .replaceAll(CONTROL_AND_HIDDEN, '')
        .replaceAll(/\s+/gu, ' ')
        .trim()
        .slice(0, LINE_MAX_CHARS)
    : '';
}

function labelled(label: string, value: unknown): string {
  const line = lineOf(value);
  return line === '' ? '' : `${label}: ${line}`.slice(0, LINE_MAX_CHARS);
}

/**
 * True when the record holds the page's own words: a caption, a transcript or a comment. A title or an author
 * name alone is not a page that was read.
 */
export function hasPageText(record: PlatformContentRecord): boolean {
  const rows = [record.transcript, record.comments].flatMap((list) =>
    Array.isArray(list) ? list : [],
  );
  return [record.caption, ...rows.map((row) => row?.text)].some((value) => lineOf(value) !== '');
}

/**
 * A platform record as the job keeps a page: plain text lines, cut and cleaned, then an excerpt and its hash. The
 * text is untrusted data: only strings are taken, control and direction characters are dropped, and nothing here is
 * ever read as an instruction. Null when the record holds no text at all.
 */
export function platformRecordPage(record: PlatformContentRecord): DeepJobReadPageResult | null {
  // Every line says what it is, so a comment is never read as the video's own words. A line has no line break,
  // so a hostile comment cannot start a second line with another label.
  const rowsOf = (
    rows: PlatformContentRecord['transcript' | 'comments'],
    label: string,
  ): string[] =>
    (Array.isArray(rows) ? rows.slice(0, LINES_MAX) : []).map((row) => labelled(label, row?.text));
  const lines = [
    labelled('Title', record.title),
    labelled('Author', record.author),
    labelled('Caption', record.caption),
    ...rowsOf(record.transcript, 'Transcript'),
    ...rowsOf(record.comments, 'Comment (opinion)'),
  ].filter((line) => line.length > 0);
  const text = lines.join('\n');
  if (text.length === 0) {
    return null;
  }
  return {
    title: lineOf(record.title) || null,
    excerpt: text.slice(0, DEEP_JOB_SNIPPET_MAX_CHARS),
    contentHash: contentHashOf(text),
    route: ROUTES[record.provenance] ?? ResearchReadRoute.LIVE,
  };
}
