import { baseLanguage } from '../../../common/utilities/language.utility';
import { LiveFeedEventKind } from '../../../generated/prisma';
import { MS_PER_SECOND } from '../../processing/constants/processing.constants';
import { formatVideoClock } from '../../processing/utilities/video-report.utility';
import { EXPORT_DEFAULT_LABELS, EXPORT_LABELS } from '../constants/export-labels.constants';
import type {
  ExportDocument,
  ExportEntry,
  ExportLabels,
  ExportSection,
  HistoryEventView,
} from '../types/history.types';

/** A time in the video for a summary (as the page shows it), else the UTC clock time. */
function clock(ms: number, videoStartMs: number | null): string {
  return videoStartMs === null
    ? new Date(ms).toISOString().slice(11, 19)
    : formatVideoClock((ms - videoStartMs) / MS_PER_SECOND);
}

function range(event: HistoryEventView, videoStartMs: number | null): string {
  const start = clock(event.startAt, videoStartMs);
  return event.endAt !== null && event.endAt > event.startAt
    ? `${start}-${clock(event.endAt, videoStartMs)}`
    : start;
}

function timeSpan(doc: ExportDocument, times: readonly number[]): string {
  const [first, last] = [Math.min(...times), Math.max(...times)];
  return doc.videoStartMs === null
    ? `${new Date(first).toISOString()} - ${new Date(last).toISOString()}`
    : `${clock(first, doc.videoStartMs)} - ${clock(last, doc.videoStartMs)}`;
}

export function exportLabels(language: string): ExportLabels {
  return (
    new Map(Object.entries(EXPORT_LABELS)).get(baseLanguage(language) ?? '') ??
    EXPORT_DEFAULT_LABELS
  );
}

function header(doc: ExportDocument, labels: ExportLabels): string[] {
  const times = doc.events.flatMap((event) => [event.startAt, event.endAt ?? event.startAt]);
  const span = times.length > 0 ? timeSpan(doc, times) : labels.noCards;
  const url = doc.sourceUrl ? ` (${doc.sourceUrl})` : '';
  return [
    `${labels.source}: ${doc.sourceKind}${url}`,
    `${labels.started}: ${doc.startedAt.toISOString()}`,
    `${labels.language}: ${doc.language}`,
    `${labels.timeRange}: ${span}`,
  ];
}

function ofKind(doc: ExportDocument, ...kinds: LiveFeedEventKind[]): HistoryEventView[] {
  return doc.events.filter((event) => kinds.includes(event.kind));
}

function titled(event: HistoryEventView): ExportEntry {
  return { kind: 'card', time: null, title: event.title, body: event.body };
}

function timed(
  event: HistoryEventView,
  labels: ExportLabels,
  videoStartMs: number | null,
): ExportEntry {
  return event.kind === LiveFeedEventKind.GAP
    ? { kind: 'note', text: `${clock(event.startAt, videoStartMs)} - ${labels.gap}` }
    : { kind: 'card', time: range(event, videoStartMs), title: event.title, body: event.body };
}

function timedEntries(
  doc: ExportDocument,
  labels: ExportLabels,
  ...kinds: LiveFeedEventKind[]
): ExportEntry[] {
  return ofKind(doc, ...kinds).map((event) => timed(event, labels, doc.videoStartMs));
}

function captionEntries(doc: ExportDocument, labels: ExportLabels): ExportEntry[] {
  const lines: ExportEntry[] = doc.captions.map((caption) => ({
    kind: 'line',
    time: clock(caption.startAt, doc.videoStartMs),
    text: caption.text,
  }));
  return doc.captionsTruncated ? [...lines, { kind: 'note', text: labels.captionsCut }] : lines;
}

/**
 * Summary (the final card and video report when there are any, else the summary cards), context and
 * research, highlights, the rest of the timeline, then the captions. Empty sections are left out.
 */
function sections(doc: ExportDocument, labels: ExportLabels): ExportSection[] {
  const closing = ofKind(doc, LiveFeedEventKind.FINAL, LiveFeedEventKind.REPORT);
  const summaries = timedEntries(doc, labels, LiveFeedEventKind.SUMMARY);
  const timelineKinds: LiveFeedEventKind[] = [LiveFeedEventKind.VISUAL, LiveFeedEventKind.GAP];
  if (closing.length > 0) timelineKinds.push(LiveFeedEventKind.SUMMARY);
  const all: ExportSection[] = [
    { title: labels.summary, entries: closing.length > 0 ? closing.map(titled) : summaries },
    { title: labels.context, entries: ofKind(doc, LiveFeedEventKind.CONTEXT).map(titled) },
    { title: labels.highlights, entries: timedEntries(doc, labels, LiveFeedEventKind.HIGHLIGHT) },
    { title: labels.timeline, entries: timedEntries(doc, labels, ...timelineKinds) },
    { title: labels.captions, entries: captionEntries(doc, labels) },
  ];
  return all.filter((section) => section.entries.length > 0);
}

function markdownEntry(entry: ExportEntry): string[] {
  if (entry.kind === 'line') return [`- ${entry.time} ${entry.text}`];
  if (entry.kind === 'note') return ['', `> ${entry.text}`, ''];
  const heading = entry.time === null ? entry.title : `${entry.time} ${entry.title}`;
  return [`### ${heading}`, '', entry.body, ''];
}

export function buildMarkdownExport(doc: ExportDocument): string {
  const labels = exportLabels(doc.language);
  const lines = [
    `# ${doc.title ?? labels.liveSession}`,
    '',
    ...header(doc, labels).map((line) => `- ${line}`),
    '',
  ];
  for (const section of sections(doc, labels)) {
    lines.push(`## ${section.title}`, '', ...section.entries.flatMap(markdownEntry), '');
  }
  if (doc.truncated) lines.push(`_${labels.truncated}_`, '');
  return lines.join('\n');
}

function textEntry(entry: ExportEntry): string[] {
  if (entry.kind === 'line') return [`[${entry.time}] ${entry.text}`];
  if (entry.kind === 'note') return [entry.text, ''];
  const heading = entry.time === null ? entry.title : `[${entry.time}] ${entry.title}`;
  return [heading, entry.body, ''];
}

export function buildTextExport(doc: ExportDocument): string {
  const labels = exportLabels(doc.language);
  const lines = [doc.title ?? labels.liveSession, '', ...header(doc, labels), ''];
  for (const section of sections(doc, labels)) {
    lines.push(section.title.toUpperCase(), '');
    lines.push(...section.entries.flatMap(textEntry), '');
  }
  if (doc.truncated) lines.push(labels.truncated);
  return lines.join('\n');
}

/** The text within `limit`, ending with `note` when it had to be cut. */
export function cutToLength(text: string, limit: number, note: string): string {
  return text.length <= limit ? text : `${text.slice(0, limit - note.length)}${note}`;
}

/** A filename safe in a header: ascii letters, digits and dashes only. */
export function exportFileName(sessionId: string, extension: string): string {
  return `live-${sessionId.replaceAll(/[^a-zA-Z0-9-]/g, '')}.${extension}`;
}
