import type { ExplorerEventItem, FacetCount, ReportData } from './explorer.types';

/**
 * A cell starting with one of these is read as a formula by spreadsheet programs, also in its
 * full-width, small or raised form, and also behind characters nobody sees (zero-width, direction
 * marks, control characters).
 */
const FORMULA_START =
  /^[\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cc}]*[=+\-@\t\r\n\uFF1D\uFF0B\uFF0D\uFF20\uFE66\uFE62\uFE63\uFE6B\u207C\u207A\u208C\u208A\uFB29]/u;

function cellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

/** RFC 4180 quoting (every cell quoted, quotes doubled) plus the formula-injection guard. */
export function toCsvCell(value: unknown): string {
  const text = cellText(value);
  const guarded = FORMULA_START.test(text) ? `'${text}` : text;
  return `"${guarded.replaceAll('"', '""')}"`;
}

export function toCsv(
  columns: readonly string[],
  rows: readonly Record<string, unknown>[],
): string {
  const lines = [
    columns.map(toCsvCell).join(','),
    ...rows.map((row) => {
      const values = new Map(Object.entries(row));
      return columns.map((column) => toCsvCell(values.get(column))).join(',');
    }),
  ];
  return `${lines.join('\r\n')}\r\n`;
}

/** Control and bidirectional-override characters, which could break or visually spoof a line. */
const UNSAFE_CHARACTERS =
  // eslint-disable-next-line no-control-regex -- stripping control characters is the point.
  /[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g;

/**
 * Attacker-controlled text as a Markdown code span: nothing inside one is a link, an image or HTML.
 * The delimiter is longer than any backtick run in the text, so the text cannot close it.
 */
export function mdCode(value: unknown): string {
  const text = cellText(value).replace(UNSAFE_CHARACTERS, ' ').trim();
  if (text === '') return '(none)';
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

function countSection(title: string, counts: readonly FacetCount[]): string[] {
  return [
    `## ${title}`,
    '',
    ...(counts.length === 0
      ? ['None.']
      : counts.map((entry) => `- ${mdCode(entry.value)}: ${Number(entry.count)}`)),
    '',
  ];
}

function eventSection(
  title: string,
  rows: readonly ExplorerEventItem[],
  withEvidence: boolean,
): string[] {
  return [
    `## ${title} (${rows.length})`,
    '',
    ...(rows.length === 0 ? ['None.', ''] : []),
    ...rows.flatMap((row, index) => [
      `### Entry ${index + 1}`,
      '',
      `- Summary: ${mdCode(row.summary)}`,
      `- When: ${mdCode(row.detectedAt)}`,
      `- Severity: ${mdCode(row.severity)}`,
      ...(row.outcome ? [`- Outcome: ${mdCode(row.outcome)}`] : []),
      `- Domain: ${mdCode(row.domain)}`,
      `- Kind: ${mdCode(row.kind)}`,
      `- Source: ${mdCode(row.source)}`,
      ...(withEvidence ? [`- Evidence: ${mdCode(row.evidence)}`] : []),
      '',
    ]),
  ];
}

export interface ReportDocument extends ReportData {
  generatedAt: string;
  from: string;
  to: string;
  truncated: boolean;
}

export function toMarkdownReport(report: ReportDocument): string {
  const { totals } = report;
  return [
    '# Security watchdog report',
    '',
    `- From: ${mdCode(report.from)}`,
    `- To: ${mdCode(report.to)}`,
    `- Generated: ${mdCode(report.generatedAt)}`,
    `- Events: ${Number(totals.events)}`,
    `- Open alerts (all time): ${Number(report.openAlerts)}`,
    ...(report.truncated ? ['- The incident list is truncated.'] : []),
    '',
    ...countSection('By verdict', totals.byVerdict),
    ...countSection('Requests by outcome', totals.byOutcome),
    ...countSection('By severity', totals.bySeverity),
    ...countSection('By domain', totals.byDomain),
    ...countSection('By kind', totals.byKind),
    ...countSection('Top sources', report.topSources),
    ...eventSection('Incidents', report.incidents, true),
    ...eventSection('Top attacks', report.topAttacks, false),
  ].join('\n');
}
