/* oxlint-disable security/detect-object-injection -- indexes are the engine's own positions; keys are read from the object itself */
import { csvSafeCell } from '@claw/shared-types';

import { COMPARE_TRANSLATIONS } from './compare-translations';
import { PLACE_SIGNS, RTL_LOCALES } from './compare.constants';
import { ChangeKind } from './compare.enum';
import type { CompareReport, CompareTexts, Place } from './compare.types';

export function languageOf(locale: string): string {
  const language = locale.toLowerCase().split('-')[0] ?? 'en';
  return COMPARE_TRANSLATIONS.has(language) ? language : 'en';
}

export function textsFor(locale: string): CompareTexts {
  return COMPARE_TRANSLATIONS.get(languageOf(locale)) as CompareTexts;
}

/** The arrow points the way the language is read, or `3 → 1` says the opposite in Arabic. */
export function placeText(place: Place, locale: string): string {
  const { words } = textsFor(locale);
  const { arrow, comma } = PLACE_SIGNS[RTL_LOCALES.has(languageOf(locale)) ? 'rtl' : 'ltr'];
  const moved = (from?: number, to?: number): string | undefined => {
    if (from !== undefined && to !== undefined && from !== to) {
      return `${String(from)} ${arrow} ${String(to)}`;
    }
    const known = from ?? to;
    return known === undefined ? undefined : String(known);
  };
  const named = (word: string, value: string | number | undefined): string[] =>
    value === undefined ? [] : [`${word} ${String(value)}`];
  return [
    ...named(words.table, place.table),
    ...named(words.page, place.page),
    ...named(words.line, moved(place.line, place.secondLine)),
    ...named(words.row, moved(place.row, place.secondRow)),
    ...named(words.key, place.key),
    ...named(words.column, place.column),
    ...(place.path === undefined ? [] : [place.path]),
  ].join(comma);
}

function summaryLine(report: CompareReport, texts: CompareTexts): string {
  if (report.differences.length === 0) {
    return texts.words.noDifferences;
  }
  return [ChangeKind.ADDED, ChangeKind.REMOVED, ChangeKind.CHANGED]
    .map((kind) => {
      const count = report.differences.filter((item) => item.kind === kind).length;
      return `${texts.words[kind]}: ${String(count)}`;
    })
    .join(' · ');
}

export function headLines(report: CompareReport, texts: CompareTexts): string[] {
  return [
    `${texts.words.firstFile}: ${report.firstFormat.toUpperCase()}`,
    `${texts.words.secondFile}: ${report.secondFormat.toUpperCase()}`,
    summaryLine(report, texts),
    ...report.notes.map((note) => texts.notes[note]),
  ];
}

/** Change, where, before, after: the four columns of every tabular form of the report. */
export function reportRows(report: CompareReport, texts: CompareTexts): string[][] {
  return report.differences.map((item) => [
    texts.words[item.kind],
    placeText(item.place, report.locale),
    item.before ?? '',
    item.after ?? '',
  ]);
}

export function headerRow(texts: CompareTexts): string[] {
  const { words } = texts;
  return [words.change, words.where, words.before, words.after];
}

/** The rows of a spreadsheet form: it says "no differences" rather than showing a bare header. */
export function sheetRows(report: CompareReport, texts: CompareTexts): string[][] {
  const rows =
    report.differences.length === 0
      ? [['', texts.words.noDifferences, '', '']]
      : reportRows(report, texts);
  return [headerRow(texts), ...rows];
}

export function renderTxt(report: CompareReport): string {
  const texts = textsFor(report.locale);
  const entries = report.differences.map((item) =>
    [
      `[${texts.words[item.kind]}] ${placeText(item.place, report.locale)}`,
      ...(item.before === undefined ? [] : [`  - ${item.before}`]),
      ...(item.after === undefined ? [] : [`  + ${item.after}`]),
    ].join('\n'),
  );
  return `${[texts.words.title, '', ...headLines(report, texts), '', ...entries].join('\n')}\n`;
}

function markdownCell(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll(/[\\`*_[\]|#~]/g, '\\$&')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll(/\r?\n|\r/g, ' ⏎ ');
}

export function renderMarkdown(report: CompareReport): string {
  const texts = textsFor(report.locale);
  const row = (cells: readonly string[]): string => `| ${cells.map(markdownCell).join(' | ')} |`;
  const table =
    report.differences.length === 0
      ? []
      : ['', row(headerRow(texts)), '|---|---|---|---|', ...reportRows(report, texts).map(row)];
  const head = headLines(report, texts).map((line) => `- ${markdownCell(line)}`);
  return `${[`# ${markdownCell(texts.words.title)}`, '', ...head, ...table].join('\n')}\n`;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

export function renderHtml(report: CompareReport): string {
  const texts = textsFor(report.locale);
  const language = languageOf(report.locale);
  const row = (cells: readonly string[], tag: string): string =>
    `<tr>${cells.map((cell) => `<${tag} dir="auto">${escapeHtml(cell)}</${tag}>`).join('')}</tr>`;
  const table =
    report.differences.length === 0
      ? ''
      : `<table>${row(headerRow(texts), 'th')}${reportRows(report, texts)
          .map((cells) => row(cells, 'td'))
          .join('\n')}</table>`;
  const title = escapeHtml(texts.words.title);
  return [
    '<!DOCTYPE html>',
    `<html lang="${language}" dir="${RTL_LOCALES.has(language) ? 'rtl' : 'ltr'}">`,
    '<head><meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">`,
    `<title>${title}</title>`,
    '<style>body{font-family:sans-serif}table{border-collapse:collapse}td,th{border:1px solid #999;padding:4px 8px;vertical-align:top;white-space:pre-wrap}</style>',
    `</head><body><h1>${title}</h1>`,
    ...headLines(report, texts).map((line) => `<p>${escapeHtml(line)}</p>`),
    table,
    '</body></html>',
    '',
  ].join('\n');
}

function csvCell(value: string): string {
  return `"${csvSafeCell(value).replaceAll('"', '""')}"`;
}

export function renderCsv(report: CompareReport): string {
  const rows = sheetRows(report, textsFor(report.locale));
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

export function renderJson(report: CompareReport): string {
  const body = {
    identical: report.differences.length === 0,
    first: report.firstFormat,
    second: report.secondFormat,
    notes: report.notes,
    differences: report.differences,
  };
  return `${JSON.stringify(body, null, 2)}\n`;
}
